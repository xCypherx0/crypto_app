"""Котировки в USD и закрытия завершённых UTC-дней."""
import json
import logging
import math
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock

import httpx


ASSETS = {
    "BTC": "Bitcoin",
    "ETH": "Ethereum",
    "SOL": "Solana",
    "XRP": "XRP",
    "DOGE": "Dogecoin",
    "ADA": "Cardano",
    "LTC": "Litecoin",
    "LINK": "Chainlink",
}
COINGECKO_IDS = {
    "BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "ripple",
    "DOGE": "dogecoin", "ADA": "cardano", "LTC": "litecoin", "LINK": "chainlink",
}
KRAKEN_PAIRS = {symbol: f"{symbol}USD" for symbol in ASSETS if symbol != "BTC"}
KRAKEN_PAIRS["DOGE"] = "XDGUSD"

CACHE_DIR = Path(__file__).resolve().parents[1] / ".local" / "markets"
QUOTE_TTL = 60
HISTORY_TTL = 60 * 60
RETRY_AFTER = 60
LIVE_SECONDS = 300

logger = logging.getLogger("uvicorn.error")
_locks = {key: Lock() for key in ("quotes", *KRAKEN_PAIRS)}
_entries = {}
_retry_until = {}


def _read(url, params):
    response = httpx.get(url, params=params, timeout=4.0, headers={"User-Agent": "MacroBTC/1.0"})
    response.raise_for_status()
    return response.json()


def _fetch_quotes(previous):
    payload = _read("https://api.coingecko.com/api/v3/simple/price", {
        "ids": ",".join(COINGECKO_IDS.values()),
        "vs_currencies": "usd",
        "include_24hr_change": "true",
        "include_last_updated_at": "true",
    })
    quotes = dict(previous)
    received = False
    for symbol, coin_id in COINGECKO_IDS.items():
        try:
            row = payload[coin_id]
            price = float(row["usd"])
            at = datetime.fromtimestamp(row["last_updated_at"], timezone.utc).isoformat()
            change = row.get("usd_24h_change")
            change = float(change) if change is not None else None
            if not math.isfinite(price) or price <= 0:
                continue
        except (KeyError, TypeError, ValueError, OverflowError, OSError):
            continue
        received = True
        if symbol not in previous or at >= previous[symbol]["at"]:
            quotes[symbol] = {"price": price, "at": at, "change24h": (
                change if change is not None and math.isfinite(change) else None
            )}
    if not received:
        raise ValueError("пустой ответ CoinGecko")
    return quotes


def _fetch_history(symbol):
    payload = _read("https://api.kraken.com/0/public/OHLC", {
        "pair": KRAKEN_PAIRS[symbol],
        "interval": 1440,
    })
    if payload["error"]:
        raise ValueError("ошибка Kraken")
    candles, = (v for k, v in payload["result"].items() if k != "last")
    today = datetime.now(timezone.utc).date().isoformat()
    prices = {}
    # Kraken всегда включает последнюю, ещё незакрытую свечу.
    for candle in candles[:-1]:
        day = datetime.fromtimestamp(candle[0], timezone.utc).date().isoformat()
        price = float(candle[4])
        if day < today and price > 0 and math.isfinite(price):
            prices[day] = price
    if len(prices) < 365:
        raise ValueError("менее года дневных закрытий Kraken")
    return [{"date": day, "price": prices[day]} for day in sorted(prices)]


def _load(key, default):
    try:
        payload = json.loads((CACHE_DIR / f"{key}.json").read_text(encoding="utf-8"))
        fetched_at = float(payload["fetched_at"])
        if isinstance(payload["data"], type(default)) and math.isfinite(fetched_at):
            return fetched_at, payload["data"]
    except (OSError, KeyError, TypeError, ValueError):
        pass
    return 0, default


def _save(key, entry):
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    fetched_at, data = entry
    temporary = None
    try:
        with NamedTemporaryFile("w", dir=CACHE_DIR, suffix=".tmp", encoding="utf-8", delete=False) as file:
            temporary = Path(file.name)
            json.dump({"fetched_at": fetched_at, "data": data}, file)
        temporary.replace(CACHE_DIR / f"{key}.json")
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def _entry(key, default):
    if key not in _entries:
        return _entries.setdefault(key, _load(key, default))
    return _entries[key]


def _updated(key, default, fetch, ttl):
    entry = _entry(key, default)
    now = time.time()
    if 0 <= now - entry[0] < ttl or time.monotonic() < _retry_until.get(key, 0):
        return entry[1]
    lock = _locks[key]
    if not lock.acquire(blocking=False):
        return entry[1]
    try:
        entry = _entries[key]
        if 0 <= time.time() - entry[0] < ttl or time.monotonic() < _retry_until.get(key, 0):
            return entry[1]
        try:
            data = fetch(entry[1])
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError, OverflowError, OSError) as exc:
            _retry_until[key] = time.monotonic() + RETRY_AFTER
            logger.warning("Нет обновления рынка %s (%s)", key, type(exc).__name__)
            return entry[1]
        entry = time.time(), data
        _entries[key] = entry
        try:
            _save(key, entry)
        except OSError as exc:
            logger.warning("Не удалось записать кэш рынка %s (%s)", key, type(exc).__name__)
        return data
    finally:
        lock.release()


def _quote(symbol, quotes):
    row = quotes.get(symbol, {})
    at = row.get("at")
    live = False
    if at:
        age = (datetime.now(timezone.utc) - datetime.fromisoformat(at)).total_seconds()
        live = -30 <= age <= LIVE_SECONDS
    return {"symbol": symbol, "name": ASSETS[symbol], "price": row.get("price"), "at": at,
            "change24h": row.get("change24h"), "live": live, "source": "CoinGecko" if at else None}


def current(symbol):
    """Вернуть последнюю сохранённую котировку без запроса к сети."""
    return _quote(symbol, _entry("quotes", {})[1])


def quotes():
    saved = _updated("quotes", {}, _fetch_quotes, QUOTE_TTL)
    return [_quote(symbol, saved) for symbol in ASSETS]


def history(symbol):
    daily = _updated(symbol, [], lambda _: _fetch_history(symbol), HISTORY_TTL)
    yesterday = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
    return {"symbol": symbol, "name": ASSETS[symbol], "daily": daily,
            "source": "Kraken" if daily else None, "stale": not daily or daily[-1]["date"] < yesterday}
