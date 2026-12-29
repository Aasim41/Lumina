import datetime
from app.services import forecaster


class MockTransaction:
    def __init__(self, date, amount, category):
        self.date = date
        self.amount = amount
        self.category = category


class _FrozenDateTime20250228(datetime.datetime):
    @classmethod
    def today(cls):
        return cls(2025, 2, 28)


class _FrozenDateTime20250430(datetime.datetime):
    @classmethod
    def today(cls):
        return cls(2025, 4, 30)


def test_forecast_less_than_3_months(monkeypatch):
    monkeypatch.setattr(forecaster, "datetime", _FrozenDateTime20250228)
    txns = [
        MockTransaction(datetime.date(2025, 1, 15), 1000, "Food & Dining"),
        MockTransaction(datetime.date(2025, 2, 10), 2000, "Food & Dining"),
    ]

    res = forecaster.forecast_spending(txns)
    assert res["predicted_next_month"] == 1500.0
    assert len(res["historical"]) == 2
    assert len(res["projected"]) == 1
    assert res["projected"][0]["month"] == "2025-03"


def test_forecast_more_than_3_months(monkeypatch):
    monkeypatch.setattr(forecaster, "datetime", _FrozenDateTime20250430)
    txns = [
        MockTransaction(datetime.date(2025, 1, 15), 1000, "Food & Dining"),
        MockTransaction(datetime.date(2025, 2, 10), 2000, "Food & Dining"),
        MockTransaction(datetime.date(2025, 3, 5), 3000, "Food & Dining"),
        MockTransaction(datetime.date(2025, 4, 1), 4000, "Food & Dining"),
    ]

    res = forecaster.forecast_spending(txns)
    assert res["predicted_next_month"] == 5000.0
    assert len(res["historical"]) == 4
    assert len(res["projected"]) == 1
    assert res["projected"][0]["month"] == "2025-05"
