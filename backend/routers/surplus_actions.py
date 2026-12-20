from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException
from backend.db import get_conn, rows_to_dicts, row_to_dict
from backend.schemas import ApproveDistribution, DisposeRequest, StatusUpdate
from ai_module.geo import haversine_km
from ai_module.matching import match_food_to_recipient

router = APIRouter(prefix="/surplus", tags=["surplus-actions"])


def _now_iso():
    return datetime.now(timezone.utc).isoformat()


def _get_food(conn, food_id: int):
    row = conn.execute(
        """
        SELECT f.*, d.name AS donor_name, d.address AS donor_address, d.lat AS donor_lat, d.lon AS donor_lon
        FROM food_surplus f
        JOIN mbg_donors d ON d.id = f.donor_id
        WHERE f.id = ?
        """,
        (food_id,),
    ).fetchone()
    return row_to_dict(row) if row else None


def _resolve_food_location(food, donor):
    lat = food.get("lat") if food.get("lat") is not None else donor["donor_lat"]
    lon = food.get("lon") if food.get("lon") is not None else donor["donor_lon"]
    return float(lat), float(lon)


@router.get("/{food_id}/match")
def match_surplus(food_id: int, top_n: int = 3):
    conn = get_conn()
    food = _get_food(conn, food_id)
    if not food:
        conn.close()
        raise HTTPException(status_code=404, detail="Data surplus tidak ditemukan")
    if food["eligibility"] == "TIDAK_LAYAK":
        conn.close()
        raise HTTPException(status_code=400, detail="Makanan tidak layak: gunakan alur TPS, bukan matching panti")

    lat, lon = _resolve_food_location(food, food)
    recipients = rows_to_dicts(conn.execute("SELECT * FROM recipients").fetchall())
    if not recipients:
        conn.close()
        raise HTTPException(status_code=400, detail="Belum ada data panti penerima")

    food_data = {
        "id": food["id"],
        "portions": food["portions"],
        "expiry_time": food["expiry_time"],
        "lat": lat,
        "lon": lon,
    }
    ranked = match_food_to_recipient(food_data, recipients, now=datetime.now(timezone.utc), top_n=top_n)
    conn.close()
    return {
        "food_id": food_id,
        "food_name": food["food_name"],
        "portions": food["portions"],
        "expiry_time": food["expiry_time"],
        "donor_name": food["donor_name"],
        "origin": {"lat": lat, "lon": lon},
        "recommendations": ranked,
    }


@router.post("/{food_id}/approve")
def approve_distribution(food_id: int, payload: ApproveDistribution):
    if payload.food_id != food_id:
        raise HTTPException(status_code=400, detail="food_id di body tidak cocok dengan path")
    conn = get_conn()
    food = _get_food(conn, food_id)
    if not food:
        conn.close()
        raise HTTPException(status_code=404, detail="Data surplus tidak ditemukan")
    if food["eligibility"] != "LAYAK":
        conn.close()
        raise HTTPException(status_code=400, detail="Surplus belum LAYAK / belum diproses. Jalankan /process dulu.")
    if food["status"] in ("DELIVERED", "DISPOSED_TO_TPS"):
        conn.close()
        raise HTTPException(status_code=400, detail=f"Surplus sudah selesai ({food['status']})")

    recipient = conn.execute("SELECT * FROM recipients WHERE id = ?", (payload.recipient_id,)).fetchone()
    if not recipient:
        conn.close()
        raise HTTPException(status_code=404, detail="Panti penerima tidak ditemukan")
    recipient = row_to_dict(recipient)

    lat, lon = _resolve_food_location(food, food)
    distance = round(haversine_km(lat, lon, recipient["lat"], recipient["lon"]), 4)
    now = _now_iso()
    scheduled = payload.scheduled_at.isoformat() if payload.scheduled_at else now

    # mark pending matched
    conn.execute("UPDATE pending_matching SET status='MATCHED' WHERE food_id = ?", (food_id,))
    conn.execute("UPDATE food_surplus SET status='IN_TRANSIT' WHERE id = ?", (food_id,))

    # update recipient need/capacity conservatively
    new_need = max(0, int(recipient["need"]) - int(food["portions"]))
    new_capacity = max(0, int(recipient["capacity"]) - int(food["portions"]))
    conn.execute("UPDATE recipients SET need = ?, capacity = ? WHERE id = ?", (new_need, new_capacity, recipient["id"]))

    cur = conn.execute(
        """
        INSERT INTO distribution_logs
        (food_id, donor_id, destination_type, destination_id, destination_name, distance_km, portions, status, reason, scheduled_at, delivered_at, created_at)
        VALUES (?, ?, 'RECIPIENT', ?, ?, ?, ?, 'IN_TRANSIT', NULL, ?, NULL, ?)
        """,
        (
            food_id,
            food["donor_id"],
            recipient["id"],
            recipient["name"],
            distance,
            food["portions"],
            scheduled,
            now,
        ),
    )
    conn.commit()
    log = conn.execute("SELECT * FROM distribution_logs WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.close()
    return {"message": "Distribusi disetujui, kurir menuju panti", "log": row_to_dict(log)}


@router.post("/{food_id}/dispose")
def dispose_to_tps(food_id: int, payload: DisposeRequest):
    if payload.food_id != food_id:
        raise HTTPException(status_code=400, detail="food_id di body tidak cocok dengan path")
    conn = get_conn()
    food = _get_food(conn, food_id)
    if not food:
        conn.close()
        raise HTTPException(status_code=404, detail="Data surplus tidak ditemukan")
    if food["eligibility"] == "LAYAK":
        conn.close()
        raise HTTPException(status_code=400, detail="Makanan layak: gunakan alur matching panti, bukan TPS")

    lat, lon = _resolve_food_location(food, food)
    tps = None
    if payload.tps_id is not None:
        row = conn.execute("SELECT * FROM tps_locations WHERE id = ?", (payload.tps_id,)).fetchone()
        if not row:
            conn.close()
            raise HTTPException(status_code=404, detail="TPS tidak ditemukan")
        tps = row_to_dict(row)
        tps["distance_km"] = round(haversine_km(lat, lon, tps["lat"], tps["lon"]), 4)
    else:
        rows = rows_to_dicts(conn.execute("SELECT * FROM tps_locations").fetchall())
        if not rows:
            conn.close()
            raise HTTPException(status_code=400, detail="Belum ada data TPS")
        for t in rows:
            t["distance_km"] = round(haversine_km(lat, lon, t["lat"], t["lon"]), 4)
        tps = min(rows, key=lambda x: x["distance_km"])

    now = _now_iso()
    scheduled = payload.scheduled_at.isoformat() if payload.scheduled_at else now
    reason = payload.reason or "Tidak layak makan - dibuang ke TPS terdekat"

    conn.execute("UPDATE food_surplus SET eligibility='TIDAK_LAYAK', status='DISPOSED_TO_TPS' WHERE id = ?", (food_id,))
    conn.execute("DELETE FROM pending_matching WHERE food_id = ?", (food_id,))

    existing = conn.execute(
        "SELECT id FROM distribution_logs WHERE food_id = ? AND destination_type='TPS' ORDER BY id DESC LIMIT 1",
        (food_id,),
    ).fetchone()
    if existing:
        conn.execute(
            """
            UPDATE distribution_logs SET destination_id=?, destination_name=?, distance_km=?, status='DISPOSED_TO_TPS',
                   reason=?, scheduled_at=?, delivered_at=?, created_at=? WHERE id=?
            """,
            (tps["id"], tps["name"], tps["distance_km"], reason, scheduled, now, now, existing["id"]),
        )
        log_id = existing["id"]
    else:
        cur = conn.execute(
            """
            INSERT INTO distribution_logs
            (food_id, donor_id, destination_type, destination_id, destination_name, distance_km, portions, status, reason, scheduled_at, delivered_at, created_at)
            VALUES (?, ?, 'TPS', ?, ?, ?, ?, 'DISPOSED_TO_TPS', ?, ?, ?, ?)
            """,
            (food_id, food["donor_id"], tps["id"], tps["name"], tps["distance_km"], food["portions"], reason, scheduled, now, now),
        )
        log_id = cur.lastrowid

    conn.commit()
    log = conn.execute("SELECT * FROM distribution_logs WHERE id = ?", (log_id,)).fetchone()
    conn.close()
    return {"message": "Makanan tidak layak dikirim/dibuang ke TPS", "log": row_to_dict(log)}


@router.patch("/logs/{log_id}/status")
def update_log_status(log_id: int, payload: StatusUpdate):
    conn = get_conn()
    log = conn.execute("SELECT * FROM distribution_logs WHERE id = ?", (log_id,)).fetchone()
    if not log:
        conn.close()
        raise HTTPException(status_code=404, detail="Log distribusi tidak ditemukan")
    log = row_to_dict(log)
    now = _now_iso()
    delivered_at = now if payload.status in ("DELIVERED", "DISPOSED_TO_TPS") else log["delivered_at"]
    conn.execute("UPDATE distribution_logs SET status=?, delivered_at=? WHERE id=?", (payload.status, delivered_at, log_id))

    # sync food status
    food_status = payload.status
    if payload.status == "DELIVERED":
        food_status = "DELIVERED"
    elif payload.status == "DISPOSED_TO_TPS":
        food_status = "DISPOSED_TO_TPS"
    elif payload.status == "IN_TRANSIT":
        food_status = "IN_TRANSIT"
    elif payload.status == "CANCELLED":
        food_status = "CANCELLED"
    conn.execute("UPDATE food_surplus SET status=? WHERE id=?", (food_status, log["food_id"]))
    conn.commit()
    updated = conn.execute("SELECT * FROM distribution_logs WHERE id = ?", (log_id,)).fetchone()
    conn.close()
    return row_to_dict(updated)
