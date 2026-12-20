from fastapi import APIRouter, HTTPException, Query
from backend.db import get_conn, rows_to_dicts, row_to_dict
from backend.schemas import TPSCreate, TPSUpdate
from ai_module.geo import haversine_km

router = APIRouter(prefix="/tps", tags=["tps"])


@router.get("")
def list_tps():
    conn = get_conn()
    rows = conn.execute("SELECT * FROM tps_locations ORDER BY id").fetchall()
    conn.close()
    return rows_to_dicts(rows)


@router.post("", status_code=201)
def create_tps(payload: TPSCreate):
    conn = get_conn()
    cur = conn.execute(
        "INSERT INTO tps_locations (name, address, lat, lon) VALUES (?, ?, ?, ?)",
        (payload.name, payload.address, payload.lat, payload.lon),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM tps_locations WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.close()
    return row_to_dict(row)


@router.get("/nearest")
def nearest_tps(lat: float = Query(...), lon: float = Query(...)):
    conn = get_conn()
    rows = conn.execute("SELECT * FROM tps_locations").fetchall()
    conn.close()
    items = rows_to_dicts(rows)
    if not items:
        raise HTTPException(status_code=404, detail="Belum ada data TPS")
    best = None
    for t in items:
        d = haversine_km(lat, lon, t["lat"], t["lon"])
        t["distance_km"] = round(d, 4)
        if best is None or d < best["distance_km"]:
            best = t
    return best


@router.get("/{tps_id}")
def get_tps(tps_id: int):
    conn = get_conn()
    row = conn.execute("SELECT * FROM tps_locations WHERE id = ?", (tps_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="TPS tidak ditemukan")
    return row_to_dict(row)


@router.patch("/{tps_id}")
def update_tps(tps_id: int, payload: TPSUpdate):
    conn = get_conn()
    row = conn.execute("SELECT * FROM tps_locations WHERE id = ?", (tps_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="TPS tidak ditemukan")
    data = payload.model_dump(exclude_unset=True)
    if not data:
        conn.close()
        return row_to_dict(row)
    sets = ", ".join([f"{k} = ?" for k in data.keys()])
    vals = list(data.values()) + [tps_id]
    conn.execute(f"UPDATE tps_locations SET {sets} WHERE id = ?", vals)
    conn.commit()
    updated = conn.execute("SELECT * FROM tps_locations WHERE id = ?", (tps_id,)).fetchone()
    conn.close()
    return row_to_dict(updated)


@router.delete("/{tps_id}")
def delete_tps(tps_id: int):
    conn = get_conn()
    row = conn.execute("SELECT * FROM tps_locations WHERE id = ?", (tps_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="TPS tidak ditemukan")
    conn.execute("DELETE FROM tps_locations WHERE id = ?", (tps_id,))
    conn.commit()
    conn.close()
    return {"deleted": True, "id": tps_id}
