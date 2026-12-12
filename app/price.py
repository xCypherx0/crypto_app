"""Текущая цена не меняет исторические дневные закрытия."""
import json
import logging
import math
from datetime import datetime, timezone

from websockets.sync.client import connect

quote = None


def accept(message):
    global quote
    if message.get("product_id") != "BTC-USD" or message.get("type") != "ticker":
        return
    price = float(message["price"])
    at = datetime.fromisoformat(message["time"].replace("Z", "+00:00"))
    if price > 0 and math.isfinite(price) and at.tzinfo and (quote is None or quote[1] < at):
        quote = price, at


def current():
    latest = quote
    if not latest:
        return {"price": None, "at": None, "live": False}
    price, at = latest
    seconds = (datetime.now(timezone.utc) - at).total_seconds()
    return {"price": price, "at": at, "live": -2 <= seconds <= 30}


def listen(stop):
    while not stop.is_set():
        try:
            with connect("wss://ws-feed.exchange.coinbase.com", open_timeout=10, close_timeout=2) as ws:
                ws.send(json.dumps({"type": "subscribe", "product_ids": ["BTC-USD"], "channels": ["ticker"]}))
                while not stop.is_set():
                    accept(json.loads(ws.recv(timeout=30)))
        except Exception as exc:
            logging.warning("Поток BTC прерван (%s). Повтор через 15 секунд", type(exc).__name__)
            stop.wait(15)
