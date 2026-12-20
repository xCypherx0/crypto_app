import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from app import main, markets


@pytest.fixture(autouse=True)
def isolate_cache(monkeypatch, tmp_path):
    monkeypatch.setattr(markets, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(markets, "_entries", {})
    monkeypatch.setattr(markets, "_retry_until", {})


def test_quotes_use_provider_timestamp_and_preserve_saved_data_offline(monkeypatch):
    now = datetime.now(timezone.utc).replace(microsecond=0)
    timestamp = int(now.timestamp())
    calls = []

    def read(url, params):
        calls.append(url)
        assert "bitcoin" in params["ids"]
        return {"ethereum": {"usd": 2400, "usd_24h_change": -1.5, "last_updated_at": timestamp}}

    monkeypatch.setattr(markets, "_read", read)
    # Market routes have no dependency on the application's database startup.
    client = TestClient(main.app)
    result = client.get("/api/markets").json()
    assert [row["symbol"] for row in result] == list(markets.ASSETS)
    assert result[1] == {
        "symbol": "ETH", "name": "Ethereum", "price": 2400, "change24h": -1.5,
        "at": now.isoformat(), "live": True, "source": "CoinGecko",
    }
    assert result[0]["price"] is None and result[0]["at"] is None
    assert client.get("/api/markets").json() == result
    assert len(calls) == 1

    old = now - timedelta(minutes=10)
    stored = {"ETH": {"price": 2300, "at": old.isoformat(), "change24h": 3.2}}
    markets._save("quotes", (time.time() - markets.QUOTE_TTL - 1, stored))
    markets._entries.clear()

    def offline(*args):
        calls.append("offline")
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(markets, "_read", offline)
    saved = client.get("/api/markets").json()[1]
    assert saved["price"] == 2300 and saved["at"] == old.isoformat()
    assert saved["change24h"] == 3.2 and saved["live"] is False
    assert client.get("/api/markets").json()[1] == saved
    assert markets.current("ETH") == saved and len(calls) == 2


def test_history_contains_only_utc_closes_validates_symbol_and_survives_offline(monkeypatch):
    today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    candles = [[int((today - timedelta(days=offset)).timestamp()), 0, 0, 0, "0.12"]
               for offset in range(365, -1, -1)]
    calls = []

    def read(url, params):
        calls.append(url)
        assert params == {"pair": "XDGUSD", "interval": 1440}
        return {"error": [], "result": {"XDGUSD": candles, "last": int(today.timestamp())}}

    monkeypatch.setattr(markets, "_read", read)
    client = TestClient(main.app)
    assert client.get("/api/markets/unknown").status_code == 404
    assert client.get("/api/markets/BTC").status_code == 404
    response = client.get("/api/markets/doge")
    assert response.status_code == 200
    result = response.json()
    assert result["symbol"] == "DOGE" and result["source"] == "Kraken"
    assert len(result["daily"]) == 365 and not result["stale"]
    assert result["daily"][-1] == {"date": (today.date() - timedelta(days=1)).isoformat(), "price": 0.12}
    assert len(calls) == 1

    def offline(*args):
        raise httpx.ConnectError("offline")

    markets._save("DOGE", (0, result["daily"]))
    markets._entries.clear()
    monkeypatch.setattr(markets, "_read", offline)
    assert client.get("/api/markets/DOGE").json() == result
    assert client.get("/api/markets/ETH").json() == {
        "symbol": "ETH", "name": "Ethereum", "daily": [], "source": None, "stale": True,
    }


def test_selected_asset_is_scoped_to_one_question(monkeypatch):
    from app import analyst, database

    quote = {"symbol": "ETH", "name": "Ethereum", "price": 2150, "change24h": -1.5,
             "live": True, "at": "2026-01-03T10:00:00+00:00"}
    overview = {"summary": {"as_of": "2026-01-02", "regime": "Смешанный", "score": 50,
                            "risk": "Обычный", "available_signals": 6, "btc": 95000}}
    monkeypatch.setattr(main.app.state, "overview", overview, raising=False)
    monkeypatch.setattr(markets, "current", lambda symbol: quote)
    monkeypatch.setattr(analyst, "provider", lambda: "local")
    monkeypatch.setattr(database, "save_report", lambda q, a, *args: {"question": q, "answer": a})
    client = TestClient(main.app)
    payload = {"question": "Какая у неё цена?", "symbol": "ETH"}
    data = client.post("/api/reports", json=payload).json()
    assert data["question"] == "[ETH] Какая у неё цена?"
    assert "2150 USD" in data["answer"] and "-1.50%" in data["answer"]
    assert "asset" not in overview
    payload["symbol"] = "UNKNOWN"
    assert client.post("/api/reports", json=payload).status_code == 422
