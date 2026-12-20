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


@pytest.fixture(autouse=True)
def isolate_provider_credentials(monkeypatch):
    for key in ("OPENROUTER_API_KEY", "OPENAI_API_KEY", "ENABLE_OPENROUTER", "ENABLE_OPENAI"):
        monkeypatch.delenv(key, raising=False)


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


def test_openrouter_request_is_free_only(monkeypatch, overview):
    monkeypatch.setenv("ENABLE_OPENROUTER", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "dummy")
    response = httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
        json={"choices": [{"message": {"content": "Сводка"}}]})
    post = Mock(return_value=response)
    monkeypatch.setattr(httpx, "post", post)
    assert analyst.generate(overview, "") == ("Сводка", "openrouter")
    payload = post.call_args.kwargs["json"]
    assert payload["model"].endswith(":free")
    assert payload["provider"]["max_price"] == {"prompt": 0, "completion": 0}


def test_paid_model_is_rejected_without_fallback(monkeypatch, overview):
    monkeypatch.setenv("ENABLE_OPENROUTER", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "dummy")
    monkeypatch.setenv("OPENROUTER_MODEL", "provider/paid")
    monkeypatch.setenv("ENABLE_OPENAI", "1")
    monkeypatch.setenv("OPENAI_API_KEY", "dummy")
    post = Mock()
    monkeypatch.setattr(httpx, "post", post)
    assert analyst.generate(overview, "")[1] == "local"
    post.assert_not_called()


def test_openrouter_failure_does_not_switch_to_openai(monkeypatch, overview):
    monkeypatch.setenv("ENABLE_OPENROUTER", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "dummy")
    monkeypatch.setenv("ENABLE_OPENAI", "1")
    monkeypatch.setenv("OPENAI_API_KEY", "dummy")
    post = Mock(side_effect=httpx.ConnectError("offline"))
    monkeypatch.setattr(httpx, "post", post)
    assert analyst.generate(overview, "")[1] == "local"
    assert post.call_count == 1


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
    monkeypatch.setattr(database, "save_report", lambda q, a, m, d, thread_id: {"answer": a, "mode": m})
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
        assert client.get("/api/status").json()["ai_provider"] == "local"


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


@pytest.mark.skipif(os.getenv("TEST_PG") != "1", reason="requires PostgreSQL")
def test_reports_mode_migration_preserves_existing_rows():
    from pathlib import Path
    migration = Path(database.__file__).with_name("schema.sql").read_text(encoding="utf-8").split("ALTER TABLE reports DROP CONSTRAINT", 1)[1]
    with database.connect() as conn:
        conn.execute("CREATE TEMP TABLE reports (mode text NOT NULL CHECK (mode IN ('local', 'openai'))) ON COMMIT DROP")
        conn.execute("INSERT INTO reports VALUES ('local'), ('openai')")
        conn.execute("ALTER TABLE reports DROP CONSTRAINT" + migration)
        conn.execute("INSERT INTO reports VALUES ('openrouter')")
        assert conn.execute("SELECT mode FROM reports ORDER BY mode").fetchall() == [("local",), ("openai",), ("openrouter",)]

def test_chat_context(monkeypatch, overview):
    monkeypatch.setenv("ENABLE_OPENROUTER", "1")
    monkeypatch.setenv("OPENROUTER_API_KEY", "dummy")
    post = Mock(return_value=httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
        json={"choices":[{"message":{"content":"Ответ"}}]}))
    monkeypatch.setattr(httpx, "post", post)
    history = [{"question":str(i), "answer":"DXY"} for i in range(14)]
    analyst.generate(overview, "А он?", history)
    msgs = post.call_args.kwargs["json"]["messages"]
    assert len(msgs) == 26 and msgs[1]["content"] == "2"
    assert msgs[-2] == {"role":"assistant", "content":"DXY"}
    assert msgs[-1] == {"role":"user", "content":"А он?"}
    analyst.generate(overview, "Новый вопрос")
    assert len(post.call_args.kwargs["json"]["messages"]) == 2
