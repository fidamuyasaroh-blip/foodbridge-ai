from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException
from backend.db import get_conn, rows_to_dicts, row_to_dict
from backend.schemas import FoodSurplusCreate, ApproveDistribution, DisposeRequest, StatusUpdate
from ai_module.eligibility import check_food_eligibility
from ai_module.geo import haversine_km
from ai_module.matching import match_food_to_recipient

router = APIRouter(prefix="/surplus", tags=["surplus"])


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
    lat = food.get("lat") if food.get("lat") is not None else donor["lat"]
    lon = food.get("lon") if food.get("lon") is not None else donor["lon"]
    return float(lat), float(lon)


@router.post("", status_code=201)
def create_surplus(payload: FoodSurplusCreate):
    conn = get_conn()
    donor = conn.execute("SELECT * FROM mbg_donors WHERE id = ?", (payload.donor_id,)).fetchone()
    if not donor:
        conn.close()
        raise HTTPException(status_code=404, detail="Donor MBG tidak ditemukan")
    lat = payload.lat if payload.lat is not None else donor["lat"]
    lon = payload.lon if payload.lon is not None else donor["lon"]
    now = _now_iso()
    cur = conn.execute(
        """
        INSERT INTO food_surplus (donor_id, food_name, portions, production_time, expiry_time, lat, lon, eligibility, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'PENDING', ?)
        """,
        (
            payload.donor_id,
            payload.food_name,
            payload.portions,
            payload.production_time.isoformat(),
            payload.expiry_time.isoformat(),
            lat,
            lon,
            now,
        ),
    )
    conn.commit()
    row = _get_food(conn, cur.lastrowid)
    conn.close()
    return row


@router.get("")
def list_surplus(status: str | None = None):
    conn = get_conn()
    if status:
        rows = conn.execute(
            """
            SELECT f.*, d.name AS donor_name, d.lat AS donor_lat, d.lon AS donor_lon
            FROM food_surplus f JOIN mbg_donors d ON d.id = f.donor_id
            WHERE f.status = ? ORDER BY f.id DESC
            """,
            (status,),
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT f.*, d.name AS donor_name, d.lat AS donor_lat, d.lon AS donor_lon
            FROM food_surplus f JOIN mbg_donors d ON d.id = f.donor_id
            ORDER BY f.id DESC
            """
        ).fetchall()
    conn.close()
    return rows_to_dicts(rows)


@router.get("/pending")
def list_pending():
    conn = get_conn()
    rows = conn.execute(
        """
        SELECT p.id AS pending_id, p.status AS pending_status, p.created_at AS pending_at,
               f.*, d.name AS donor_name, d.address AS donor_address
        FROM pending_matching p
        JOIN food_surplus f ON f.id = p.food_id
        JOIN mbg_donors d ON d.id = f.donor_id
        WHERE p.status = 'READY_TO_MATCH'
        ORDER BY f.expiry_time ASC
        """
    ).fetchall()
    conn.close()
    return rows_to_dicts(rows)


@router.get("/{food_id}")
def get_surplus(food_id: int):
    conn = get_conn()
    row = _get_food(conn, food_id)
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Data surplus tidak ditemukan")
    return row


@router.post("/{food_id}/process")
def process_surplus(food_id: int):
    """Orchestrator step 1: cek kelayakan -> LAYAK: pending_matching, TIDAK_LAYAK: cari TPS + log."""
    conn = get_conn()
    food = _get_food(conn, food_id)
    if not food:
        conn.close()
        raise HTTPException(status_code=404, detail="Data surplus tidak ditemukan")
    if food["status"] not in ("PENDING", "READY_TO_MATCH"):
        conn.close()
        raise HTTPException(status_code=400, detail=f"Surplus sudah diproses (status: {food['status']})")

    donor = conn.execute("SELECT * FROM mbg_donors WHERE id = ?", (food["donor_id"],)).fetchone()
    donor = row_to_dict(donor)
    lat, lon = _resolve_food_location(food, donor)

    result = check_food_eligibility(
        {"portions": food["portions"], "expiry_time": food["expiry_time"]},
        now=datetime.now(timezone.utc),
    )
    now = _now_iso()

    if result["status"] == "LAYAK":
        conn.execute("UPDATE food_surplus SET eligibility='LAYAK', status='READY_TO_MATCH' WHERE id = ?", (food_id,))
        # upsert pending
        existing = conn.execute("SELECT id FROM pending_matching WHERE food_id = ?", (food_id,)).fetchone()
        if not existing:
            conn.execute(
                "INSERT INTO pending_matching (food_id, status, created_at) VALUES (?, 'READY_TO_MATCH', ?)",
                (food_id, now),
            )
        else:
            conn.execute("UPDATE pending_matching SET status='READY_TO_MATCH' WHERE food_id = ?", (food_id,))
        conn.commit()
        conn.close()
        return {
            "food_id": food_id,
            "eligibility": "LAYAK",
            "reason": result["reason"],
            "minutes_to_expiry": result["minutes_to_expiry"],
            "next_action": "READY_TO_MATCH: pilih panti via AI matching (GET /surplus/{id}/match) lalu approve.",
        }

    # TIDAK_LAYAK -> auto assign nearest TPS + log disposal
    tps_rows = conn.execute("SELECT * FROM tps_locations").fetchall()
    tps_list = rows_to_dicts(tps_rows)
    if not tps_list:
        conn.close()
        raise HTTPException(status_code=400, detail="Tidak ada TPS terdaftar untuk pembuangan")

    nearest = None
    for t in tps_list:
        d = haversine_km(lat, lon, t["lat"], t["lon"])
        t["distance_km"] = round(d, 4)
        if nearest is None or d < nearest["distance_km"]:
            nearest = t

    conn.execute("UPDATE food_surplus SET eligibility='TIDAK_LAYAK', status='AWAITING_DISPOSAL' WHERE id = ?", (food_id,))
    conn.execute("DELETE FROM pending_matching WHERE food_id = ?", (food_id,))
    conn.execute(
        """
        INSERT INTO distribution_logs
        (food_id, donor_id, destination_type, destination_id, destination_name, distance_km, portions, status, reason, scheduled_at, delivered_at, created_at)
        VALUES (?, ?, 'TPS', ?, ?, ?, ?, 'AWAITING_DISPOSAL', ?, NULL, NULL, ?)
        """,
        (
            food_id,
            food["donor_id"],
            nearest["id"],
            nearest["name"],
            nearest["distance_km"],
            food["portions"],
            result["reason"],
            now,
        ),
    )
    conn.commit()
    conn.close()
    return {
        "food_id": food_id,
        "eligibility": "TIDAK_LAYAK",
        "reason": result["reason"],
        "minutes_to_expiry": result["minutes_to_expiry"],
        "nearest_tps": nearest,
        "next_action": "AWAITING_DISPOSAL: konfirmasi kirim ke TPS (POST /surplus/{id}/dispose).",
    }
