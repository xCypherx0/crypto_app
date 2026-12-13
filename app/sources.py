"""Sparse historical observations and independent public-source updates."""
from __future__ import annotations

import io
import json
import os
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
SEED = ROOT / "data" / "history.csv.gz"
DEFAULT_GLI = Path(r"D:\macro\01 - Books\Capital Wars\Tools\gli_v6\out\gli_v6.json")
COLUMNS = ["btc", "dxy", "dgs2", "nfci", "baa10y", "vix", "move", "ovx", "audjpy", "hyg", "gli", "dg", "cb", "psl", "xb", "spr", "phase"]
FRED = {"dgs2": "DGS2", "nfci": "NFCI", "baa10y": "BAA10Y"}
YAHOO = {"btc": "BTC-USD", "dxy": "DX-Y.NYB", "vix": "^VIX", "move": "^MOVE", "ovx": "^OVX", "audjpy": "AUDJPY=X", "hyg": "HYG"}
POSITIVE = {"btc", "dxy", "vix", "move", "ovx", "audjpy", "hyg"}


def load_seed() -> pd.DataFrame:
    frame = pd.read_csv(SEED, parse_dates=["date"]).set_index("date")
    frame.index = pd.DatetimeIndex(frame.index, name="date")
    return frame.reindex(columns=COLUMNS).sort_index()


def _read(url: str) -> bytes:
    req = Request(url, headers={"User-Agent": "Mozilla/5.0 macro-monitor/1.0"})
    with urlopen(req, timeout=15) as response:
        return response.read()


def _clean(series: pd.Series, name: str) -> pd.Series:
    index = pd.to_datetime(series.index, errors="coerce", utc=True).tz_convert(None).normalize()
    values = pd.to_numeric(series, errors="coerce").to_numpy(dtype=float)
    result = pd.Series(values, index=index, name=name)
    result = result[~result.index.isna() & np.isfinite(result)]
    result = result[(result.index >= pd.Timestamp("2011-01-01")) & (result.index <= pd.Timestamp.utcnow().tz_localize(None).normalize())]
    if name in POSITIVE:
        result = result[result > 0]
    return result[~result.index.duplicated(keep="last")].sort_index()


def _fred(name: str, symbol: str, start: pd.Timestamp) -> pd.Series:
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={symbol}&cosd={start:%Y-%m-%d}"
    raw = pd.read_csv(io.BytesIO(_read(url)), index_col=0)
    if symbol not in raw.columns:
        raise ValueError("unexpected FRED response")
    return _clean(raw[symbol], name)


def _yahoo(name: str, symbol: str, start: pd.Timestamp) -> pd.Series:
    period1 = int(start.tz_localize("UTC").timestamp())
    period2 = int((pd.Timestamp.now(tz="UTC") + pd.Timedelta(days=1)).timestamp())
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(symbol, safe='')}?period1={period1}&period2={period2}&interval=1d"
    payload = json.loads(_read(url))
    item = payload["chart"]["result"][0]
    dates = pd.to_datetime(item["timestamp"], unit="s", utc=True)
    # Yahoo's chart timestamps represent the local trading date; exchange timezone matters for FX.
    dates = dates.tz_convert(item["meta"].get("exchangeTimezoneName", "UTC")).tz_localize(None).normalize()
    return _clean(pd.Series(item["indicators"]["quote"][0]["close"], index=dates), name)


def read_gli(path: Path) -> pd.DataFrame:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    closed = pd.Period(data["now"]["closed"]["month"], freq="M")
    # Do not assign observations to future months even if a malformed file claims they are closed.
    closed = min(closed, pd.Timestamp.today().to_period("M") - 1)
    out = {}
    for name, pairs in {"gli": data["gli"], **{k: data["blocks"][k] for k in ("cb", "psl", "xb", "spr")}}.items():
        series = pd.Series({pd.Period(m, freq="M"): v for m, v in pairs}, dtype=float)
        series = series[series.index <= closed].sort_index()
        series.index = series.index.to_timestamp(how="end").normalize()
        out[name] = _clean(series, name)
    frame = pd.DataFrame(out)
    dg = data["sig"]["dg"]
    months = pd.period_range(dg["s"], periods=len(dg["v"]), freq="M")
    values = pd.Series(dg["v"], index=months.to_timestamp(how="end").normalize())
    frame["dg"] = _clean(values[months <= closed], "dg")
    phases = data.get("phase", {"s": "2011-01", "v": []})
    idx = pd.period_range(phases["s"], periods=len(phases["v"]), freq="M")
    frame["phase"] = pd.Series(phases["v"], index=idx.to_timestamp(how="end").normalize(), dtype=object).map(
        {"R": 1, "C": 2, "S": 3, "T": 4})
    return frame


def refresh(df: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, str]]:
    """Return sparse changed observations only, plus one status per independent source."""
    existing = df.copy().reindex(columns=COLUMNS)
    existing.index = pd.to_datetime(existing.index).normalize()
    if existing.index.has_duplicates:
        raise ValueError("duplicate dates in existing data")
    sources = {**{k: ("FRED", v) for k, v in FRED.items()}, **{k: ("Yahoo", v) for k, v in YAHOO.items()}}
    changes, statuses = [], {}
    for name, (provider, symbol) in sources.items():
        try:
            last = existing[name].dropna().index.max()
            start = max(pd.Timestamp("2011-01-01"), last - pd.Timedelta(days=90)) if pd.notna(last) else pd.Timestamp("2011-01-01")
            series = (_fred if provider == "FRED" else _yahoo)(name, symbol, start)
            if series.empty:
                raise ValueError("no valid observations")
            old = existing[name].reindex(series.index)
            changed = series[old.isna() | ~np.isclose(series, old, rtol=1e-10, atol=1e-10, equal_nan=True)]
            changes.append(changed.to_frame())
            statuses[name] = f"ok: {len(changed)} changed; latest {series.index.max():%Y-%m-%d}"
        except Exception as exc:
            statuses[name] = f"error: {type(exc).__name__}: {exc}"
    try:
        generated = ROOT / ".local" / "gli" / "latest.json"
        default = generated if os.getenv("GLI_MODEL_DIR") and generated.exists() else DEFAULT_GLI
        gli = read_gli(Path(os.getenv("GLI_JSON_PATH") or default))
        # До условной даты публикации новый месяц не участвует в анализе.
        gli = gli.loc[gli.index + pd.Timedelta(days=20) <= pd.Timestamp.today().normalize()]
        count = 0
        for name in ("gli", "dg", "cb", "psl", "xb", "spr", "phase"):
            series = gli[name].dropna()
            old = existing[name].reindex(series.index)
            # Храним первую принятую версию закрытого месяца.
            changed = series[old.isna()]
            count += len(changed)
            changes.append(changed.to_frame())
        statuses["gli"] = f"ok: {count} changed values; latest {gli.index.max():%Y-%m-%d}"
    except Exception as exc:
        statuses["gli"] = f"error: {type(exc).__name__}: {exc}"
    result = pd.concat(changes, axis=1).reindex(columns=COLUMNS).dropna(how="all").sort_index() if changes else pd.DataFrame(columns=COLUMNS, index=pd.DatetimeIndex([], name="date"))
    result.index.name = "date"
    return result, statuses
