"""Локальный сервер MacroBTC. Запускать одним процессом uvicorn."""
from uuid import UUID, uuid4
import logging
import os
import subprocess
import sys
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from threading import Event, Lock, Thread
from urllib.parse import urlsplit

from apscheduler.schedulers.background import BackgroundScheduler
from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import analyst, database, markets, price, sources
from .analytics import analyze

STATIC = Path(__file__).parent / "static"
load_dotenv(STATIC.parents[1] / ".env")
refresh_lock = Lock()
logger = logging.getLogger("uvicorn.error")


def publish(frame, updated_at, statuses, overview):
    app.state.frame = frame
    app.state.overview = overview
    app.state.cached = JSONResponse(overview)
    app.state.sources = statuses
    app.state.updated_at = updated_at


def update():
    try:
        frame = app.state.frame
        changes, statuses = sources.refresh(frame)
        combined = changes.combine_first(frame).sort_index() if not changes.empty else frame
        overview = analyze(combined) if not changes.empty else app.state.overview
        updated_at = database.save_refresh(changes, statuses)
        publish(combined, updated_at, statuses, overview)
    except Exception:
        logger.exception("Ошибка обновления. Предыдущий срез сохранен")
        app.state.sources = {"refresh": "error: обновление не завершено"}
    finally:
        refresh_lock.release()


def scheduled_update():
    if refresh_lock.acquire(blocking=False):
        update()


def rebuild_gli():
    """Внешняя методика v6 изолирована от сервера и исходного проекта."""
    script = STATIC.parents[1] / "scripts" / "gli_update.py"
    try:
        subprocess.run([sys.executable, str(script)], check=True, timeout=1200)
        scheduled_update()
    except (subprocess.SubprocessError, OSError):
        logger.exception("Не удалось пересчитать GLI, предыдущие месяцы сохранены")
        app.state.sources = {**app.state.sources, "gli": "error: пересчет не завершен"}


def make_report(question, local_only=False, thread_id=None, symbol=None):
    history = database.conversation(thread_id) if thread_id else []
    if thread_id and not history:
        raise HTTPException(404, "Диалог не найден. Начните новый чат.")
    data = app.state.overview
    if question and not local_only:
        selected = symbol or "BTC"
        if selected not in markets.ASSETS:
            raise HTTPException(422, "Неизвестная монета")
        asset = markets.current(selected)
        if selected == "BTC":
            tick = price.current()
            if tick["live"]:
                asset.update(tick, at=tick["at"].isoformat(), source="Coinbase", change24h_source="CoinGecko")
        data = {**data, "asset": asset}
        # Сохраняем выбранную монету вместе с вопросом для последующих уточнений.
        if selected != "BTC":
            question = f"[{selected}] {question}"
    if local_only:
        answer, mode = analyst.local_report(data, question), "local"
    else:
        answer, mode = analyst.generate(data, question, history)
        if question and mode == "local" and analyst.enabled():
            raise HTTPException(503, "Модель временно недоступна. Повторите отправку.")
    return database.save_report(question, answer, mode, data["summary"]["as_of"], thread_id or uuid4())


@asynccontextmanager
async def lifespan(application):
    frame, (updated_at, statuses) = database.initialize()
    publish(frame, updated_at, statuses, analyze(frame))
    stop = Event()
    scheduler = BackgroundScheduler(timezone="Europe/Moscow")
    if os.getenv("LIVE_PRICE", "1") == "1":
        Thread(target=price.listen, args=(stop,), daemon=True).start()
    if os.getenv("AUTO_REFRESH", "1") == "1":
        scheduler.add_job(scheduled_update, "interval", hours=1, next_run_time=datetime.now().astimezone())
        if os.getenv("GLI_MODEL_DIR"):
            scheduler.add_job(rebuild_gli, "cron", day="5,15,21,28", hour=5, minute=20)
    if os.getenv("DAILY_REPORT", "1") == "1":
        scheduler.add_job(make_report, "cron", hour=9, minute=15, args=["", True])
    scheduler.start()
    try:
        yield
    finally:
        stop.set()
        scheduler.shutdown(wait=False)


app = FastAPI(title="MacroBTC", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.middleware("http")
async def same_origin(request: Request, call_next):
    origin = request.headers.get("origin")
    if request.method == "POST" and origin and urlsplit(origin).netloc != request.headers.get("host"):
        return JSONResponse({"detail": "Недопустимый источник запроса"}, status_code=403)
    return await call_next(request)


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(STATIC / "index.html")


@app.get("/api/overview")
def overview():
    return app.state.cached


@app.get("/api/status")
def status():
    return {"updated_at": app.state.updated_at, "sources": app.state.sources,
            "refreshing": refresh_lock.locked(), "auto": os.getenv("AUTO_REFRESH", "1") == "1", "ai_enabled": analyst.enabled(), "ai_provider": analyst.provider()}


@app.get("/api/price")
def ticker():
    return price.current()


@app.get("/api/markets")
def market_quotes():
    return markets.quotes()


@app.get("/api/markets/{symbol}")
def market_history(symbol: str):
    symbol = symbol.upper()
    if symbol not in markets.KRAKEN_PAIRS:
        raise HTTPException(404, "История для этой монеты недоступна")
    return markets.history(symbol)


@app.post("/api/refresh", status_code=202)
def refresh(tasks: BackgroundTasks):
    if not refresh_lock.acquire(blocking=False):
        raise HTTPException(409, "Обновление уже выполняется")
    tasks.add_task(update)
    return {"refreshing": True}


class ReportRequest(BaseModel):
    symbol: str | None = Field(None, max_length=8)
    thread_id: UUID | None = None
    question: str = Field("", max_length=1200)


@app.post("/api/reports")
def report(payload: ReportRequest):
    return make_report(payload.question.strip(), thread_id=payload.thread_id, symbol=payload.symbol)


@app.get("/api/reports")
def history():
    return database.reports()
