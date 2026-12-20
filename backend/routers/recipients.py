from fastapi import APIRouter, HTTPException
from backend.db import get_conn, rows_to_dicts, row_to_dict
from backend.schemas import RecipientCreate, RecipientUpdate

router = APIRouter(prefix="/recipients", tags=["recipients"])


@router.get("")
def list_recipients():
    conn = get_conn()
    rows = conn.execute("SELECT * FROM recipients ORDER BY id").fetchall()
    conn.close()
    return rows_to_dicts(rows)


@router.post("", status_code=201)
def create_recipient(payload: RecipientCreate):
    conn = get_conn()
    cur = conn.execute(
        "INSERT INTO recipients (name, address, lat, lon, capacity, need, contact) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (payload.name, payload.address, payload.lat, payload.lon, payload.capacity, payload.need, payload.contact),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM recipients WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.close()
    return row_to_dict(row)


@router.get("/{recipient_id}")
def get_recipient(recipient_id: int):
    conn = get_conn()
    row = conn.execute("SELECT * FROM recipients WHERE id = ?", (recipient_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Penerima/panti tidak ditemukan")
    return row_to_dict(row)


@router.patch("/{recipient_id}")
def update_recipient(recipient_id: int, payload: RecipientUpdate):
    conn = get_conn()
    row = conn.execute("SELECT * FROM recipients WHERE id = ?", (recipient_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Penerima/panti tidak ditemukan")
    data = payload.model_dump(exclude_unset=True)
    if not data:
        conn.close()
        return row_to_dict(row)
    sets = ", ".join([f"{k} = ?" for k in data.keys()])
    vals = list(data.values()) + [recipient_id]
    conn.execute(f"UPDATE recipients SET {sets} WHERE id = ?", vals)
    conn.commit()
    updated = conn.execute("SELECT * FROM recipients WHERE id = ?", (recipient_id,)).fetchone()
    conn.close()
    return row_to_dict(updated)


@router.delete("/{recipient_id}")
def delete_recipient(recipient_id: int):
    conn = get_conn()
    row = conn.execute("SELECT * FROM recipients WHERE id = ?", (recipient_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Penerima/panti tidak ditemukan")
    conn.execute("DELETE FROM recipients WHERE id = ?", (recipient_id,))
    conn.commit()
    conn.close()
    return {"deleted": True, "id": recipient_id}
