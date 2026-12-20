from fastapi import APIRouter, HTTPException
from backend.db import get_conn, rows_to_dicts, row_to_dict
from backend.schemas import MBGCreate

router = APIRouter(prefix="/donors", tags=["donors"])


@router.get("")
def list_donors():
    conn = get_conn()
    rows = conn.execute("SELECT * FROM mbg_donors ORDER BY id").fetchall()
    conn.close()
    return rows_to_dicts(rows)


@router.post("", status_code=201)
def create_donor(payload: MBGCreate):
    conn = get_conn()
    cur = conn.execute(
        "INSERT INTO mbg_donors (name, address, lat, lon, contact) VALUES (?, ?, ?, ?, ?)",
        (payload.name, payload.address, payload.lat, payload.lon, payload.contact),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM mbg_donors WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.close()
    return row_to_dict(row)


@router.get("/{donor_id}")
def get_donor(donor_id: int):
    conn = get_conn()
    row = conn.execute("SELECT * FROM mbg_donors WHERE id = ?", (donor_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Donor MBG tidak ditemukan")
    return row_to_dict(row)
