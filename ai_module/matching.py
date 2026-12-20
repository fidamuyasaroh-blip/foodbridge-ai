from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from .eligibility import _parse_dt
from .geo import haversine_km

# Weights (sum = 1.0)
W_EXPIRY = 0.35
W_DISTANCE = 0.25
W_NEED = 0.25
W_CAPACITY = 0.15


def _clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def _expiry_urgency_score(expiry_time: Any, now: datetime) -> float:
    """Higher score = more urgent (closer to expiry). Expired -> 0 (should not be matched)."""
    expiry = _parse_dt(expiry_time)
    if expiry is None:
        return 0.0
    minutes = (expiry - now).total_seconds() / 60.0
    if minutes <= 0:
        return 0.0
    # <=30 min => 1.0, >= 360 min (6h) => 0.1, linear in between
    if minutes <= 30:
        return 1.0
    if minutes >= 360:
        return 0.1
    return 1.0 - 0.9 * ((minutes - 30) / (360 - 30))


def _distance_score(distance_km: float) -> float:
    """Higher score = closer. 0 km => 1.0, >= 20 km => 0.05."""
    if distance_km <= 0:
        return 1.0
    if distance_km >= 20:
        return 0.05
    return 1.0 - 0.95 * (distance_km / 20.0)


def _need_match_score(portions: int, need: int) -> float:
    """How well portions fit recipient need. Perfect cover = 1.0."""
    if need <= 0:
        return 0.2
    ratio = portions / float(need)
    if ratio >= 1.0:
        # can fully satisfy (or more); slight penalty if massively oversupplying a small need
        oversupply = ratio - 1.0
        return _clamp(1.0 - oversupply * 0.1, 0.6, 1.0)
    # partial cover: proportional
    return _clamp(ratio, 0.0, 1.0)


def _capacity_score(portions: int, capacity: int) -> float:
    """Recipient must be able to accept the portions."""
    if capacity <= 0:
        return 0.0
    if portions > capacity:
        # cannot take full load; score based on fraction they can take (penalized)
        return _clamp((capacity / float(portions)) * 0.5, 0.0, 0.5)
    # fits: higher when not wasting capacity badly; full-ish fit is good
    utilization = portions / float(capacity)
    # 0.2..1.0 utilization maps to 0.7..1.0
    return 0.7 + 0.3 * _clamp(utilization, 0.0, 1.0)


def match_food_to_recipient(
    food_data: Dict[str, Any],
    recipients: List[Dict[str, Any]],
    now: Optional[datetime] = None,
    top_n: int = 3,
) -> List[Dict[str, Any]]:
    """Rank recipients for a (LAYAK) food surplus. Returns top_n with scores.

    Each result contains: recipient_id, name, distance_km, expiry_urgency_score,
    need_score, capacity_score, total_score, portions, need, capacity, breakdown.
    """
    if now is None:
        now = datetime.now(timezone.utc)
    elif now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    else:
        now = now.astimezone(timezone.utc)

    portions = int(food_data.get("portions", 0))
    food_lat = food_data.get("lat")
    food_lon = food_data.get("lon")
    if food_lat is None or food_lon is None:
        raise ValueError("food_data requires lat and lon for GIS matching")

    expiry_score = _expiry_urgency_score(food_data.get("expiry_time"), now)
    # if expired, do not match
    if expiry_score == 0.0 and _parse_dt(food_data.get("expiry_time")) is not None:
        exp = _parse_dt(food_data.get("expiry_time"))
        if exp is not None and exp <= now:
            return []

    results = []
    for r in recipients:
        distance_km = haversine_km(food_lat, food_lon, r["lat"], r["lon"])
        d_score = _distance_score(distance_km)
        n_score = _need_match_score(portions, int(r.get("need", 0)))
        c_score = _capacity_score(portions, int(r.get("capacity", 0)))
        total = (W_EXPIRY * expiry_score) + (W_DISTANCE * d_score) + (W_NEED * n_score) + (W_CAPACITY * c_score)
        results.append(
            {
                "recipient_id": r["id"],
                "name": r["name"],
                "address": r.get("address"),
                "lat": r.get("lat"),
                "lon": r.get("lon"),
                "distance_km": round(distance_km, 4),
                "portions": portions,
                "need": int(r.get("need", 0)),
                "capacity": int(r.get("capacity", 0)),
                "scores": {
                    "expiry_urgency": round(expiry_score, 4),
                    "distance": round(d_score, 4),
                    "need_match": round(n_score, 4),
                    "capacity": round(c_score, 4),
                },
                "weights": {
                    "expiry_urgency": W_EXPIRY,
                    "distance": W_DISTANCE,
                    "need_match": W_NEED,
                    "capacity": W_CAPACITY,
                },
                "total_score": round(total, 4),
            }
        )

    results.sort(key=lambda x: (-x["total_score"], x["distance_km"], -x["need"]))
    for i, item in enumerate(results, start=1):
        item["rank"] = i
    return results[: max(0, int(top_n))]
