from datetime import datetime, timezone, timedelta

from ai_module.eligibility import check_food_eligibility


def test_layak_when_not_expired_and_portions_valid():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {
        "portions": 50,
        "expiry_time": (now + timedelta(hours=2)).isoformat(),
    }
    result = check_food_eligibility(food, now=now)
    assert result["status"] == "LAYAK"
    assert result["minutes_to_expiry"] == 120.0


def test_tidak_layak_when_expired():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {
        "portions": 50,
        "expiry_time": (now - timedelta(minutes=1)).isoformat(),
    }
    result = check_food_eligibility(food, now=now)
    assert result["status"] == "TIDAK_LAYAK"
    assert "kedaluwarsa" in result["reason"].lower()


def test_tidak_layak_when_expiry_missing():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {"portions": 20, "expiry_time": None}
    result = check_food_eligibility(food, now=now)
    assert result["status"] == "TIDAK_LAYAK"


def test_tidak_layak_when_portions_invalid():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {"portions": 0, "expiry_time": (now + timedelta(hours=1)).isoformat()}
    result = check_food_eligibility(food, now=now)
    assert result["status"] == "TIDAK_LAYAK"
    assert "porsi" in result["reason"].lower()


def test_tidak_layak_when_expiry_equal_now_boundary():
    now = datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc)
    food = {"portions": 10, "expiry_time": now.isoformat()}
    result = check_food_eligibility(food, now=now)
    assert result["status"] == "TIDAK_LAYAK"
