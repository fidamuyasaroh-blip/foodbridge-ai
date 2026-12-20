import math
from typing import Dict, Optional


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance between two lat/lon points in kilometers (Haversine)."""
    r = 6371.0
    phi1, phi2 = math.radians(float(lat1)), math.radians(float(lat2))
    dphi = math.radians(float(lat2) - float(lat1))
    dlambda = math.radians(float(lon2) - float(lon1))
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def find_nearest(origin_lat: float, origin_lon: float, candidates: list, id_key: str = "id") -> Optional[Dict]:
    """Return candidate dict augmented with distance_km for the nearest location."""
    best = None
    for c in candidates:
        d = haversine_km(origin_lat, origin_lon, c["lat"], c["lon"])
        item = dict(c)
        item["distance_km"] = round(d, 4)
        if best is None or d < best["distance_km"]:
            best = item
    return best
