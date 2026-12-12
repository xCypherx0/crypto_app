# GET /api/overview

Возвращает результат `analyze(df)`. Все даты имеют формат `YYYY-MM-DD`; отсутствующие числа и даты обозначаются `null`, массивы могут быть пустыми. Доходности, просадки и доли положительных исходов даны в процентах.

- `summary`: `as_of`, `btc`, `score`, `regime`, `risk`, `available_signals`.
- `signals`: список `{id, name, value, status, score, as_of, description}`. `score` от 0 до 100 либо `null`; реализованная волатильность BTC не входит в итоговый score.
- `series`: недельные записи `{date, btc, score, dxy, dgs2, dg, nfci}` по данным, доступным на дату.
- `gli`: месячные записи `{date, gli, dg, cb, psl, xb, spr}`, date — дата доступности; значения с задержкой 20 дней.
- `analogs`: записи `{weeks, count, median_return, positive_share, worst_drawdown, examples}`; каждый пример содержит `{date, return, drawdown}`.
- `effectiveness`: записи `{id, name, recent, long}`; каждый период — `{count, median_return, positive_share}` по состояниям, совпадающим с текущим, за следующие 13 недель. `recent` — последние пять лет, `long` — вся доступная история.
