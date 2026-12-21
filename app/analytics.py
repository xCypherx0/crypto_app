"""Прозрачные исторические показатели без прогнозирования будущих цен."""
from bisect import bisect_left, bisect_right, insort

import numpy as np
import pandas as pd

COLUMNS = ["btc", "dxy", "dgs2", "nfci", "baa10y", "vix", "move", "ovx", "audjpy", "hyg", "gli", "dg", "cb", "psl", "xb", "spr", "phase"]
GLI_COLS = ["gli", "dg", "cb", "psl", "xb", "spr", "phase"]
NAMES = {
    "dxy13": ("DXY за 13 недель", "Рост доллара снижает оценку."),
    "us2": ("Доходность США 2 года", "Рост за 13 недель более 0,25 п.п. снижает оценку."),
    "gli": ("GLI: изменение за 6 месяцев", "Положительное изменение повышает оценку."),
    "cta": ("Тренд BTC", "Сумма знаков отклонений от четырех скользящих средних."),
    "nfci": ("Финансовые условия NFCI", "Рост NFCI за 4 недели означает ужесточение условий."),
    "baa": ("Кредитный спред Baa", "Рост за 13 недель снижает оценку."),
    "maxvol": ("Максимальный стресс волатильности", "Максимум z-оценок среди доступных рынков, минимум три."),
    "btc_vol": ("Реализованная волатильность BTC", "30-дневная годовая волатильность, только оценка риска."),
}


def _rank_past(series, minimum):
    """Процентиль относительно строго предыдущих наблюдений с учетом совпадений."""
    history, result = [], []
    for value in series:
        if pd.isna(value):
            result.append(np.nan)
            continue
        left, right = bisect_left(history, value), bisect_right(history, value)
        result.append(100 * (left + (right - left) / 2) / len(history) if len(history) >= minimum else np.nan)
        insort(history, value)
    return pd.Series(result, index=series.index)


def _clean(obj):
    if isinstance(obj, dict):
        return {key: _clean(value) for key, value in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_clean(value) for value in obj]
    if isinstance(obj, (pd.Timestamp, np.datetime64)):
        return pd.Timestamp(obj).strftime("%Y-%m-%d") if not pd.isna(obj) else None
    if obj is None or obj is pd.NaT:
        return None
    if isinstance(obj, (float, np.floating)):
        return round(float(obj), 4) if np.isfinite(obj) else None
    if isinstance(obj, (int, np.integer)):
        return int(obj)
    return obj


def _available(raw, calendar, lag, max_age):
    s = raw.dropna().copy()
    if s.empty:
        return pd.Series(np.nan, index=calendar), pd.Series(pd.NaT, index=calendar, dtype="datetime64[ns]")
    s.index = s.index + pd.Timedelta(days=lag)
    s = s[~s.index.duplicated(keep="last")].sort_index()
    all_dates = calendar.union(s.index).sort_values()
    value = s.reindex(all_dates).ffill().reindex(calendar)
    dates = pd.Series(s.index, index=s.index).reindex(all_dates).ffill().reindex(calendar)
    fresh = (pd.Series(calendar, index=calendar) - dates).dt.days <= max_age
    return value.where(fresh), dates.where(fresh)


def _z(s):
    avg = s.rolling(252, min_periods=200).mean()
    std = s.rolling(252, min_periods=200).std()
    return (s - avg) / std.replace(0, np.nan)


def _stats(returns):
    returns = returns.dropna()
    return {"count": len(returns), "median_return": returns.median() if len(returns) else None,
            "positive_share": (returns > 0).mean() * 100 if len(returns) else None}


def analyze(df):
    """Преобразует разреженные дневные ряды в JSON-совместимый обзор."""
    if not isinstance(df.index, pd.DatetimeIndex):
        raise ValueError("Ожидается DataFrame с DatetimeIndex")
    data = df.copy()
    data.index = pd.to_datetime(data.index, utc=True).tz_convert(None).normalize()
    data = data.sort_index().groupby(level=0).last()
    data = data.reindex(columns=COLUMNS).apply(pd.to_numeric, errors="coerce").replace([np.inf, -np.inf], np.nan)
    if data.empty:
        return {"summary": {"as_of": None, "btc": None, "score": None, "regime": "Нет данных", "risk": "Нет данных", "available_signals": 0}, "signals": [], "series": [], "gli": [], "analogs": [], "effectiveness": []}
    calendar = pd.date_range(data.index.min(), data.index.max(), freq="D")
    daily, dates = {}, {}
    for col in COLUMNS:
        lag, age = (20, 75) if col in GLI_COLS else ((5, 21) if col == "nfci" else (1, 7))
        daily[col], dates[col] = _available(data[col], calendar, lag, age)
    d = pd.DataFrame(daily, index=calendar)
    for col in ["btc", "dxy", "audjpy", "hyg"]:
        d[col] = d[col].where(d[col] > 0)
    # Вычисление до отбора пятниц: временные окна задаются календарными днями.
    v = pd.DataFrame(index=calendar)
    v["dxy13"] = np.log(d.dxy / d.dxy.shift(91)) * 100
    v["us2"] = d.dgs2 - d.dgs2.shift(91)
    v["gli"] = d.dg
    v["cta"] = sum(np.sign(d.btc - d.btc.rolling(n, min_periods=n).mean()) for n in (22, 66, 200, 252))
    v["baa"] = d.baa10y - d.baa10y.shift(91)
    components = [_z(d[c]) for c in ("vix", "move", "ovx")]
    for col in ("audjpy", "hyg"):
        rv = np.log(d[col]).diff().rolling(20, min_periods=20).std() * np.sqrt(252) * 100
        components.append(_z(rv))
    comp = pd.concat(components, axis=1)
    v["maxvol"] = comp.max(axis=1).where(comp.notna().sum(axis=1) >= 3)
    v["btc_vol"] = np.log(d.btc).diff().rolling(30, min_periods=30).std() * np.sqrt(365) * 100
    # Перцентили считаются по пятницам, а не по повторенным дневным значениям NFCI.
    weeks = calendar[calendar.weekday == 4]
    week = d.reindex(weeks)
    values = v.reindex(weeks)
    values["nfci"] = week.nfci.diff(4)
    vol_pct = _rank_past(values.btc_vol, 104)
    scores = pd.DataFrame(index=weeks)
    scores["dxy13"] = (values.dxy13 <= 0).astype(float).where(values.dxy13.notna()) * 100
    scores["us2"] = (values.us2 <= .25).astype(float).where(values.us2.notna()) * 100
    scores["gli"] = (values.gli > 0).astype(float).where(values.gli.notna()) * 100
    scores["cta"] = (values.cta + 4) / 8 * 100
    scores["nfci"] = (values.nfci <= 0).astype(float).where(values.nfci.notna()) * 100
    scores["baa"] = (values.baa <= 0).astype(float).where(values.baa.notna()) * 100
    scores["maxvol"] = (values.maxvol <= 2).astype(float).where(values.maxvol.notna()) * 100
    scores["btc_vol"] = (vol_pct < 80).astype(float).where(vol_pct.notna()) * 100
    macro_cols = [c for c in scores if c != "btc_vol"]
    count = scores[macro_cols].count(axis=1)
    score = scores[macro_cols].mean(axis=1).where(count >= 4)
    if not len(weeks):
        return {"summary": {"as_of": None, "btc": None, "score": None, "regime": "Нет данных", "risk": "Нет данных", "available_signals": 0}, "signals": [], "series": [], "gli": [], "analogs": [], "effectiveness": []}
    last = weeks[-1]
    current = score.loc[last]
    latest_dates = {"dxy13": "dxy", "us2": "dgs2", "gli": "dg", "cta": "btc", "nfci": "nfci", "baa": "baa10y", "maxvol": None, "btc_vol": "btc"}
    signals = []
    for key, (name, description) in NAMES.items():
        s = scores.at[last, key]
        date_col = latest_dates[key]
        # Для maxvol используется самая старая дата среди доступных компонентов.
        adate = dates[date_col].loc[last] if date_col else min((dates[c].loc[last] for c in ("vix", "move", "ovx", "audjpy", "hyg") if pd.notna(dates[c].loc[last])), default=pd.NaT)
        status = "Нет данных" if pd.isna(s) else ("Благоприятно" if s >= 75 else "Нейтрально" if s > 25 else "Риск")
        signals.append({"id": key, "name": name, "value": values.at[last, key], "status": status, "score": s if key != "btc_vol" else None, "as_of": adate if pd.notna(s) else None, "description": description})
    regime = "Нет данных" if pd.isna(current) else ("Благоприятный" if current >= 70 else "Смешанный" if current >= 40 else "Напряженный")
    risk = "Нет данных" if pd.isna(vol_pct.loc[last]) else ("Высокий" if vol_pct.loc[last] >= 80 else "Обычный")
    series = [{"date": t, "btc": week.at[t, "btc"], "score": score.loc[t], "dxy": week.at[t, "dxy"], "dgs2": week.at[t, "dgs2"], "dg": week.at[t, "dg"], "nfci": week.at[t, "nfci"]} for t in weeks]
    gli = []
    for t, row in data[GLI_COLS].dropna(how="all").iterrows():
        date = t + pd.Timedelta(days=20)
        if date <= calendar[-1]:
            phase = {1: "Восстановление", 2: "Спокойствие", 3: "Спекуляция", 4: "Турбулентность"}
            gli.append({"date": date, **row.to_dict(), "phase": phase.get(row.phase)})
    close_score = score.notna() & (score - current).abs().le(10)
    factors = scores[["dxy13", "gli", "us2"]]
    same_factors = factors.eq(factors.iloc[-1]).all(axis=1)
    analogs = find_analogs(week, close_score)
    factor_analogs = find_analogs(week, same_factors)
    # Отдельные ряды для графиков. В запрос к модели попадают только сводные показатели.
    observations = {key: {str(row["weeks"]): row.pop("samples") for row in rows}
                    for key, rows in (("score", analogs), ("factors", factor_analogs))}
    signal_history = [{"date": t, "score": score.at[t], **values.loc[t].to_dict()}
                      for t in weeks[-104:]]
    effectiveness = []
    forward13 = (week.btc.shift(-13) / week.btc - 1) * 100
    for key, (name, _) in NAMES.items():
        present = scores.at[last, key]
        same = scores[key].eq(present) & forward13.notna() if pd.notna(present) else pd.Series(False, index=weeks)
        selected = forward13.where(same)
        recent = selected.where(selected.index >= last - pd.DateOffset(years=5))
        effectiveness.append({"id": key, "name": name, "recent": _stats(recent), "long": _stats(selected)})
    daily_btc = data.btc.dropna()
    daily = [{"date": date, "btc": btc} for date, btc in daily_btc.items() if btc > 0]
    # Descriptive overlays use observed dates. The signal model above retains its publication lags.
    comparisons = {
        key: {day.strftime("%Y-%m-%d"): value for day, value in data[key].dropna().items()
              if key != "dxy" or value > 0}
        for key in ("dxy", "dgs2", "nfci")
    }
    return _clean({"signal_history": signal_history, "observations": observations,
                   "daily": daily, "comparisons": comparisons, "factor_analogs": factor_analogs,
                   "summary": {"as_of": last, "btc": week.at[last, "btc"], "score": current, "regime": regime, "risk": risk, "available_signals": count.loc[last]}, "signals": signals, "series": series, "gli": gli, "analogs": analogs, "effectiveness": effectiveness})


def find_analogs(week, eligible):
    """Каждый горизонт получает свой набор непересекающихся окон."""
    weeks = week.index
    analogs = []
    for h in (4, 13, 26):
        future = (week.btc.shift(-h) / week.btc - 1) * 100
        # Допускаются только завершенные окна; выбор неперекрывающихся дат.
        matches = eligible & future.notna()
        selected = []
        for i in np.flatnonzero(matches.to_numpy()):
            if (not selected or i - selected[-1] >= h) and week.btc.iloc[i:i + h + 1].notna().all():
                selected.append(i)
        examples = []
        for i in selected:
            path = week.btc.iloc[i:i + h + 1]
            # Просадка от максимума внутри окна включает стартовую цену.
            dd = (path / path.cummax() - 1).min() * 100
            examples.append({"date": weeks[i], "return": future.iloc[i], "drawdown": dd})
        returns = future.iloc[selected]
        analogs.append({"weeks": h, "count": len(selected), "median_return": returns.median() if len(selected) else None, "positive_share": (returns > 0).mean() * 100 if len(selected) else None, "worst_drawdown": min((x["drawdown"] for x in examples), default=None), "examples": examples[-5:], "samples": examples})
    return analogs
