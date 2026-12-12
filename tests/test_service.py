"""FastAPI без внешней сети. Тест PostgreSQL включается явным параметром."""
import os
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock

import httpx
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app import analyst, database, main, price, sources
from app.analytics import analyze, find_analogs


@pytest.fixture(scope="module")
def overview():
    return analyze(sources.load_seed())


def test_independent_windows():
    week = pd.DataFrame({"btc": [100, 95, 50, 80, 110, 125, 100, 100, 110]},
                        index=pd.date_range("2020-01-03", periods=9, freq="W-FRI"))
    result = find_analogs(week, week.btc.notna())
    assert result[0]["count"] == 2
    assert result[0]["positive_share"] == 50
    assert result[0]["worst_drawdown"] == -50
    assert result[1]["count"] == 0


def test_factor_matches_require_all_inputs():
    frame = sources.load_seed()
    frame["dxy"] = float("nan")
    result = analyze(frame)
    assert all(x["count"] == 0 for x in result["factor_analogs"])


def test_no_external_call_without_opt_in(monkeypatch, overview):
    monkeypatch.setenv("OPENAI_API_KEY", "dummy")
    monkeypatch.delenv("ENABLE_OPENAI", raising=False)
    post = Mock()
    monkeypatch.setattr(httpx, "post", post)
    text, mode = analyst.generate(overview, "Как менялась ликвидность?")
    assert "GLI" in text and mode == "local"
    post.assert_not_called()


def test_api_failure_returns_local_report(monkeypatch, overview):
    monkeypatch.setenv("OPENAI_API_KEY", "dummy")
    monkeypatch.setenv("ENABLE_OPENAI", "1")
    monkeypatch.setattr(httpx, "post", Mock(side_effect=httpx.ConnectError("offline")))
    text, mode = analyst.generate(overview, "")
    assert "недоступен" in text and mode == "local"


def test_openai_response_format(monkeypatch, overview):
    monkeypatch.setenv("OPENAI_API_KEY", "dummy")
    monkeypatch.setenv("ENABLE_OPENAI", "1")
    response = httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
        json={"output": [{"content": [{"type": "output_text", "text": "Сводка"}]}]})
    monkeypatch.setattr(httpx, "post", Mock(return_value=response))
    assert analyst.generate(overview, "") == ("Сводка", "openai")


def test_stale_price(monkeypatch):
    monkeypatch.setattr(price, "quote", None)
    now = datetime.now(timezone.utc)
    event = {"type": "ticker", "product_id": "BTC-USD", "price": "123"}
    price.accept(dict(event, time=(now - timedelta(minutes=2)).isoformat()))
    assert not price.current()["live"]
    price.accept(dict(event, time=now.isoformat()))
    assert price.current()["live"]


def test_http(monkeypatch):
    for flag in ("ENABLE_OPENAI", "LIVE_PRICE", "AUTO_REFRESH", "DAILY_REPORT"):
        monkeypatch.setenv(flag, "0")
    frame = sources.load_seed()
    monkeypatch.setattr(database, "initialize", lambda: (frame, (None, {})))
    monkeypatch.setattr(database, "save_report", lambda q, a, m, d: {"answer": a, "mode": m})
    monkeypatch.setattr(database, "save_refresh", lambda c, s: None)
    monkeypatch.setattr(sources, "refresh", lambda f: (f.iloc[:0], {"test": "ok"}))
    with TestClient(main.app) as client:
        assert client.get("/").status_code == 200
        assert len(client.get("/api/overview").json()["signals"]) == 8
        assert client.post("/api/reports", json={"question": "x"*1201}).status_code == 422
        assert client.post("/api/reports", json={}).json()["mode"] == "local"
        assert client.post("/api/refresh", headers={"Origin": "https://example.org"}).status_code == 403
        with main.refresh_lock:
            assert client.post("/api/refresh").status_code == 409
        assert client.post("/api/refresh").status_code == 202
        assert client.get("/api/status").json()["sources"]["test"] == "ok"


@pytest.mark.skipif(os.getenv("TEST_PG") != "1", reason="requires PostgreSQL")
def test_postgres_isolated(monkeypatch):
    # Все объекты видны только в этом соединении и исчезают при его закрытии.
    with database.connect() as conn:
        conn.execute("CREATE TEMP TABLE observations (day date PRIMARY KEY, " +
                     ", ".join(f"{c} double precision" for c in sources.COLUMNS) + ")")
        row = sources.load_seed().tail(1).copy()
        row["btc"] = 200
        database.write_rows(conn, row)
        conn.commit()
        row["btc"], row["dxy"] = None, 100
        database.write_rows(conn, row)
        assert conn.execute("SELECT btc, dxy FROM observations").fetchall() == [(200, 100)]
