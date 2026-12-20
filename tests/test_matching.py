from datetime import datetime, timezone, timedelta

from ai_module.matching import match_food_to_recipient


RECIPIENTS = [
    {"id": 1, "name": "Dekat-ButuhPas", "lat": -7.6300, "lon": 111.5240, "capacity": 60, "need": 50, "address": "A"},
    {"id": 2, "name": "Jauh-ButuhBesar", "lat": -7.7000, "lon": 111.6000, "capacity": 200, "need": 150, "address": "B"},
    {"id": 3, "name": "Dekat-KapasitasKecil", "lat": -7.6310, "lon": 111.5250, "capacity": 10, "need": 10, "address": "C"},
    {"id": 4, "name": "Sedang-Cocok", "lat": -7.6400, "lon": 111.5300, "capacity": 80, "need": 60, "address": "D"},
    {"id": 5, "name": "Dekat-NeedNol", "lat": -7.6295, "lon": 111.5235, "capacity": 100, "need": 0, "address": "E"},
]


def test_returns_top_3_sorted_by_score():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {
        "id": 1,
        "portions": 50,
        "expiry_time": (now + timedelta(minutes=45)).isoformat(),  # urgent
        "lat": -7.6298,
        "lon": 111.5239,
    }
    ranked = match_food_to_recipient(food, RECIPIENTS, now=now, top_n=3)
    assert len(ranked) == 3
    scores = [r["total_score"] for r in ranked]
    assert scores == sorted(scores, reverse=True)
    # best should be a close recipient that can fit need/capacity well
    assert ranked[0]["recipient_id"] in (1, 4)
    assert ranked[0]["rank"] == 1


def test_expired_food_returns_empty():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {
        "id": 2,
        "portions": 50,
        "expiry_time": (now - timedelta(minutes=10)).isoformat(),
        "lat": -7.6298,
        "lon": 111.5239,
    }
    ranked = match_food_to_recipient(food, RECIPIENTS, now=now, top_n=3)
    assert ranked == []


def test_distance_affects_ranking_when_other_factors_equal():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    recipients = [
        {"id": 10, "name": "Jauh", "lat": -7.9000, "lon": 111.9000, "capacity": 100, "need": 50, "address": "X"},
        {"id": 11, "name": "Dekat", "lat": -7.6305, "lon": 111.5245, "capacity": 100, "need": 50, "address": "Y"},
    ]
    food = {
        "id": 3,
        "portions": 50,
        "expiry_time": (now + timedelta(hours=2)).isoformat(),
        "lat": -7.6298,
        "lon": 111.5239,
    }
    ranked = match_food_to_recipient(food, recipients, now=now, top_n=2)
    assert ranked[0]["recipient_id"] == 11
    assert ranked[0]["distance_km"] < ranked[1]["distance_km"]


def test_capacity_penalized_when_too_small():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    recipients = [
        {"id": 20, "name": "KapasitasKecil", "lat": -7.6300, "lon": 111.5240, "capacity": 10, "need": 100, "address": "K"},
        {"id": 21, "name": "KapasitasCukup", "lat": -7.6300, "lon": 111.5240, "capacity": 100, "need": 100, "address": "C"},
    ]
    food = {
        "id": 4,
        "portions": 80,
        "expiry_time": (now + timedelta(hours=2)).isoformat(),
        "lat": -7.6298,
        "lon": 111.5239,
    }
    ranked = match_food_to_recipient(food, recipients, now=now, top_n=2)
    assert ranked[0]["recipient_id"] == 21
    assert ranked[0]["total_score"] > ranked[1]["total_score"]


def test_result_contains_breakdown():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {"id": 5, "portions": 40, "expiry_time": (now + timedelta(hours=1)).isoformat(), "lat": -7.63, "lon": 111.52}
    ranked = match_food_to_recipient(food, RECIPIENTS[:1], now=now, top_n=1)
    r = ranked[0]
    assert "scores" in r and "weights" in r and "total_score" in r
    assert set(r["scores"].keys()) == {"expiry_urgency", "distance", "need_match", "capacity"}
