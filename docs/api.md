# GET /api/overview

Возвращает результат `analyze(df)`. Все даты имеют формат `YYYY-MM-DD`; отсутствующие числа и даты обозначаются `null`, массивы могут быть пустыми. Доходности, просадки и доли положительных исходов даны в процентах.

- `summary`: `as_of`, `btc`, `score`, `regime`, `risk`, `available_signals`.
- `signals`: список `{id, name, value, status, score, as_of, description}`. `score` от 0 до 100 либо `null`; реализованная волатильность BTC не входит в итоговый score.
- `series`: недельные записи `{date, btc, score, dxy, dgs2, dg, nfci}` по данным, доступным на дату.
- `gli`: месячные записи `{date, gli, dg, cb, psl, xb, spr, phase}`, date — дата доступности; значения с задержкой 20 дней.
- `analogs`: записи `{weeks, count, median_return, positive_share, worst_drawdown, examples}`; каждый пример содержит `{date, return, drawdown}`.
- `effectiveness`: записи `{id, name, recent, long}`; каждый период — `{count, median_return, positive_share}` по состояниям, совпадающим с текущим, за следующие 13 недель. `recent` — последние пять лет, `long` — вся доступная история.

- daily — дневные наблюдения {date,btc} по исходным датам. Последняя точка может быть неполной.
- factor_analogs — структура аналогична analogs, критерий отбора описан в method.md.

## Другие маршруты

| Метод | Путь | Результат |
|---|---|---|
| GET | /api/price | price, at, live. Без котировок два первых поля null |
| GET | /api/status | Время последней попытки синхронизации, состояния отдельных источников, флаги автообновления и подключения ИИ |
| POST | /api/refresh | 202, задача запущена. Если предыдущая еще выполняется, возвращается 409 |
| GET | /api/reports | До 100 записей, новые первыми |
| POST | /api/reports | Объект с полем question длиной до 1200 символов. Пустое тело JSON {} означает запрос сводки. Возвращаются id, created_at, question, answer, mode и as_of. При превышении лимита 422 |

Для ответов аналитика при ENABLE_OPENROUTER=1 и заданном OPENROUTER_API_KEY используется OpenRouter (OPENROUTER_MODEL по умолчанию nvidia/nemotron-3-ultra-550b-a55b:free). OpenAI доступен при выключенном ENABLE_OPENROUTER, если включен ENABLE_OPENAI и задан OPENAI_API_KEY. При отсутствии ключа или ошибке выбранной модели формируется локальный ответ; автоматического переключения провайдера нет.

Интерактивная документация доступна по /docs. Сервис предназначен для локального использования и не имеет учетных записей. Не открывайте порт для публичного доступа.
