import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.analytics.ledger import COLUMNS, read_csv, report
from app.db.session import Base, get_db
from app.main import app


def ledger(*lines):
    return ("\n".join([",".join(COLUMNS), *lines])).encode()


def test_portable_ledger_prices_and_conservation():
    data = ledger("2026-01-08T01:00:00Z,A,trade,12,B,Iron,2,",
                  "2026-01-01T01:00:00Z,A,earn,45,,Victory,,",
                  "2026-01-01T02:00:00Z,A,trade,10,B,Iron,2,",
                  "2026-01-01T03:00:00Z,B,transfer,6,A,,,",
                  "2026-01-04T01:00:00Z,B,spend,2.75,,Repair,,")
    result = report(read_csv(data))
    assert result["net"] == 42.25
    assert sum(row["net_gold"] for row in result["accounts"]) == 42.25
    assert result["inflation_7d"] == pytest.approx(.2)
    assert result["evaluation"]["accuracy"] is None
    assert all(row["anomaly_score"] is None for row in result["accounts"])


def test_calendar_hours_are_not_pooled():
    rows = [f"2026-01-{1+i%12:02}T{i:02}:00:00Z,A,earn,12,,,,0" for i in range(24)]
    result = report(read_csv(ledger(*rows)))
    assert result["accounts"][0]["flags"] == []
    assert result["inflation_7d"] is None


def test_repeated_transfers_and_reference_labels():
    rows = []
    for p in ["A", "B", "C"]:
        for day in range(1, 5):
            for hour in range(20):
                rows.append(f"2026-01-0{day}T{hour:02}:00:00Z,{p},earn,10,,,,1")
            rows.append(f"2026-01-0{day}T23:00:00Z,{p},transfer,180,Hub,,,1")
    rows.append("2026-01-04T23:59:00Z,Hub,spend,1,,,,0")
    result = report(read_csv(ledger(*rows)))
    assert result["evaluation"]["true_positives"] == 3
    assert result["evaluation"]["false_positives"] == 1
    assert result["evaluation"]["precision"] == .75


def test_api_import_preserves_demonstration_db():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)

    def session():
        with Session(engine) as db:
            yield db
    previous = app.dependency_overrides.copy()
    app.dependency_overrides[get_db] = session
    try:
        client = TestClient(app)
        assert client.get("/monitor/").status_code == 200
        assert client.post("/seed", json={"players": 60, "days": 15, "bot_share": 0}).is_success
        assert client.get("/players/suspicious").json() == []
        base = client.get("/metrics/economy").json()
        assert base["inflation_7d"] is not None
        headers = {"content-type": "text/csv"}
        good = ledger("2026-01-01T01:00:00Z,Arena-01,earn,45,,Victory,,",
                      "2026-01-01T02:00:00Z,Arena-01,spend,30,,Focus tonic,,")
        response = client.post("/analyze", content=good, headers=headers)
        assert response.json()["net"] == 15
        assert response.json()["inflation_7d"] is None
        for invalid in ("A,transfer,20,A,,,", "A,trade,15,B,Iron,0,", "A,earn,-8,,,,"):
            result = client.post("/analyze", content=ledger("2026-01-01T01:00:00Z,"+invalid), headers=headers)
            assert result.status_code == 422
        assert client.get("/metrics/economy").json() == base
        assert client.post("/seed", json={"players": 60, "days": 15, "bot_share": .2}).is_success
        assert client.get("/players/suspicious").json()
        assert client.get("/players/1").status_code == 200
        assert client.get("/metrics/economy").json()["net_money_supply"] > base["net_money_supply"]
        assert client.get("/metrics/resources").is_success
        assert client.get("/market/alerts").is_success
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)
        engine.dispose()

