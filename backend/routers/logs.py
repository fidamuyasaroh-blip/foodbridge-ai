from fastapi import APIRouter
from backend.db import get_conn, rows_to_dicts

router = APIRouter(prefix="/logs", tags=["logs"])


@router.get("")
def list_logs(limit: int = 200):
    conn = get_conn()
    rows = conn.execute(
        """
        SELECT l.*, f.food_name, f.expiry_time, d.name AS donor_name
        FROM distribution_logs l
        JOIN food_surplus f ON f.id = l.food_id
        JOIN mbg_donors d ON d.id = l.donor_id
        ORDER BY l.id DESC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    conn.close()
    return rows_to_dicts(rows)


@router.get("/dashboard")
def dashboard():
    conn = get_conn()
    totals = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN destination_type='RECIPIENT' AND status IN ('IN_TRANSIT','DELIVERED') THEN portions ELSE 0 END), 0) AS portions_to_recipients,
            COALESCE(SUM(CASE WHEN destination_type='RECIPIENT' AND status='DELIVERED' THEN portions ELSE 0 END), 0) AS portions_delivered,
            COALESCE(SUM(CASE WHEN destination_type='TPS' THEN portions ELSE 0 END), 0) AS portions_to_tps,
            COUNT(CASE WHEN destination_type='RECIPIENT' THEN 1 END) AS recipient_distributions,
            COUNT(CASE WHEN destination_type='TPS' THEN 1 END) AS tps_disposals
        FROM distribution_logs
        """
    ).fetchone()

    by_status = conn.execute(
        """
        SELECT status, COUNT(*) AS count, COALESCE(SUM(portions),0) AS portions
        FROM distribution_logs GROUP BY status ORDER BY status
        """
    ).fetchall()

    recent = conn.execute(
        """
        SELECT l.*, f.food_name, d.name AS donor_name
        FROM distribution_logs l
        JOIN food_surplus f ON f.id = l.food_id
        JOIN mbg_donors d ON d.id = l.donor_id
        ORDER BY l.id DESC LIMIT 10
        """
    ).fetchall()

    # points for map: donors, recipients, tps
    donors = conn.execute("SELECT id, name, lat, lon, 'MBG' AS type FROM mbg_donors").fetchall()
    recipients = conn.execute("SELECT id, name, lat, lon, 'PANTI' AS type, need, capacity FROM recipients").fetchall()
    tps = conn.execute("SELECT id, name, lat, lon, 'TPS' AS type FROM tps_locations").fetchall()

    conn.close()
    return {
        "totals": dict(totals),
        "by_status": rows_to_dicts(by_status),
        "recent": rows_to_dicts(recent),
        "map_points": {
            "donors": rows_to_dicts(donors),
            "recipients": rows_to_dicts(recipients),
            "tps": rows_to_dicts(tps),
        },
    }
