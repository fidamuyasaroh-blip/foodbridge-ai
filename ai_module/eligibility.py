from datetime import datetime, timezone
from typing import Any, Dict, Optional


def _parse_dt(value: Any) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        s = str(value).strip()
        if not s:
            return None
        # support trailing Z
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(s)
        except ValueError:
            # fallback: try common format
            try:
                dt = datetime.strptime(s, "%Y-%m-%d %H:%M:%S")
            except ValueError:
                return None
    if dt.tzinfo is None:
        # treat naive as UTC to be deterministic
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def check_food_eligibility(food_data: Dict[str, Any], now: Optional[datetime] = None) -> Dict[str, Any]:
    """Return eligibility status for a surplus food record.

    Rules (demo-safe, deterministic):
    - LAYAK MAKAN: portions > 0 AND expiry_time is valid AND expiry_time > now.
    - TIDAK LAYAK MAKAN: expired (expiry_time <= now) OR invalid/missing expiry OR portions <= 0.

    Returns dict: {status: 'LAYAK'|'TIDAK_LAYAK', reason: str, minutes_to_expiry: float|None}
    """
    if now is None:
        now = datetime.now(timezone.utc)
    elif now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    else:
        now = now.astimezone(timezone.utc)

    portions = food_data.get("portions", 0)
    try:
        portions = int(portions)
    except (TypeError, ValueError):
        portions = 0

    if portions <= 0:
        return {"status": "TIDAK_LAYAK", "reason": "Jumlah porsi tidak valid (<= 0)", "minutes_to_expiry": None}

    expiry = _parse_dt(food_data.get("expiry_time"))
    if expiry is None:
        return {"status": "TIDAK_LAYAK", "reason": "Waktu kedaluwarsa (expiry_time) tidak valid/kosong", "minutes_to_expiry": None}

    delta_minutes = (expiry - now).total_seconds() / 60.0
    if delta_minutes <= 0:
        return {
            "status": "TIDAK_LAYAK",
            "reason": "Makanan sudah kedaluwarsa atau melewati batas waktu aman konsumsi",
            "minutes_to_expiry": round(delta_minutes, 2),
        }

    return {
        "status": "LAYAK",
        "reason": "Makanan layak konsumsi (belum kedaluwarsa, porsi valid)",
        "minutes_to_expiry": round(delta_minutes, 2),
    }
