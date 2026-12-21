"""Сводка по рассчитанным метрикам. Внешние провайдеры подключаются только при явном включении."""
import json
import os

import httpx


def number(value, suffix=""):
    return "нет данных" if value is None else f"{value:.2f}{suffix}"


def local_report(data, question):
    s = data["summary"]
    lines = [f"Срез на {s['as_of']}. Режим рынка — {s['regime'].lower()}. "
             f"Оценка {number(s['score'])} из 100, риск — {s['risk'].lower()}.",
             f"BTC на срезе: {number(s['btc'], ' USD')}. В оценке участвуют {s['available_signals']} из 7 факторов."]
    keywords = {"dxy13": ("доллар", "dxy"), "us2": ("ставк", "облигац", "us2"),
                "gli": ("ликвид", "gli"), "cta": ("тренд", "cta"),
                "btc_vol": ("риск", "волатильн"), "maxvol": ("стресс", "риск"),
                "baa": ("кредит", "спред"), "nfci": ("услови", "nfci")}
    focus = [key for key, words in keywords.items() if any(w in question.lower() for w in words)]
    units = {"dxy13": "%", "btc_vol": "% годовых", "us2": " п.п.", "baa": " п.п.",
             "maxvol": " σ", "gli": " σ"}
    if question:
        asset = data.get("asset")
        if asset and not focus and (asset["symbol"] != "BTC" or any(w in question.lower() for w in ("цен", "курс", "сутки", "24 ч"))):
            if asset["price"] is None:
                return f"Нет котировки {asset['symbol']}. Попробуйте позже."
            note = "Котировка" if asset["live"] else "Сохранённая котировка"
            return (f"{note} {asset['symbol']} на {asset['at'][:16].replace('T', ' ')} UTC — "
                    f"{asset['price']} USD. Изменение за сутки — {number(asset['change24h'], '%')}.")
        lines = []
        if not focus:
            return "В локальном режиме я могу показать значение конкретного индикатора. Спросите, например, про GLI или DXY."
    for item in data["signals"]:
        key = item["id"]
        if focus and key not in focus:
            continue
        lines.append(f"{item['name']}: {number(item['value'], units.get(key, ''))}. "
                     f"{item['status']}. {item['description']}")
    if data["gli"] and ("gli" in focus or not focus):
        g = data["gli"][-1]
        lines.append(f"Последний GLI: {number(g['gli'])}. Фаза: {g.get('phase') or 'не определена'}.")
    if question:
        return "\n\n".join(lines)
    for row in data["analogs"]:
        if row["count"]:
            lines.append(f"{row['weeks']} нед. • похожих периодов: {row['count']}. "
                         f"Медиана {number(row['median_return'], '%')}, доля роста "
                         f"{number(row['positive_share'], '%')}, худшая просадка "
                         f"{number(row['worst_drawdown'], '%')}.")
    lines.append("Это исторические наблюдения. Малые выборки и пересмотры данных ограничивают выводы.")
    return "\n\n".join(lines)


DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free"
GLM_MODELS = ("glm-4.7-flash", "glm-4.5-flash")


def provider():
    if os.getenv("ENABLE_GLM") == "1":
        model = os.getenv("GLM_MODEL", GLM_MODELS[0]).strip()
        if os.getenv("GLM_API_KEY", "").strip() and model in GLM_MODELS:
            return "glm"
        return "local"
    if os.getenv("ENABLE_OPENROUTER") == "1":
        model = os.getenv("OPENROUTER_MODEL", DEFAULT_OPENROUTER_MODEL).strip()
        if os.getenv("OPENROUTER_API_KEY", "").strip() and (model.endswith(":free") or model == "openrouter/free"):
            return "openrouter"
        return "local"
    if os.getenv("ENABLE_OPENAI") == "1" and os.getenv("OPENAI_API_KEY", "").strip():
        return "openai"
    return "local"


def enabled():
    return provider() != "local"


def glm_chat(messages):
    """Retry a busy model once within the same free Flash pair."""
    first = os.getenv("GLM_MODEL", GLM_MODELS[0]).strip()
    headers = {"Authorization": f"Bearer {os.environ['GLM_API_KEY'].strip()}"}
    for model in sorted(GLM_MODELS, key=lambda name: name != first):
        try:
            response = httpx.post(
                "https://api.z.ai/api/paas/v4/chat/completions",
                headers=headers, timeout=35,
                json={"model": model, "messages": messages, "max_tokens": 1400,
                      "thinking": {"type": "disabled"}},
            )
        except httpx.TimeoutException:
            continue
        if response.status_code in (429, 500, 502, 503, 504):
            continue
        response.raise_for_status()
        text = response.json()["choices"][0]["message"]["content"]
        if isinstance(text, str) and text.strip():
            return text.strip()
    raise ValueError("GLM unavailable")


def generate(data, question, history=()):
    selected = provider()
    if selected == "local":
        return local_report(data, question), "local"
    context = {k: data[k] for k in ("summary", "signals", "analogs", "effectiveness")}
    context["gli"] = data["gli"][-3:]
    if "asset" in data:
        context["asset"] = data["asset"]
    context["factor_analogs"] = data.get("factor_analogs", [])
    instructions = (
        "Ты аналитик MacroBTC. Отвечай на русском прямо на последний вопрос, учитывая предыдущие реплики. "
        "Начинай с конкретного ответа. Не добавляй сводку рынка, котировку, дату и предупреждения по шаблону. "
        "Обзор давай только по явной просьбе. Если просят уточнить или упростить, объясняй предыдущую мысль. "
        "При неоднозначности задай короткий уточняющий вопрос. Обычно достаточно 2–5 предложений. "
        "Не выдумывай данные и не давай торговых рекомендаций. Балл не равен вероятности роста. "
        "В asset указана выбранная монета, котировка в USD на момент at и процентное изменение за сутки change24h. "
        "Если live=false, уточни дату котировки. Если данных нет, не угадывай. Если монета не названа, учитывай выбор. "
        "Оценка, риск, сигналы и история аналогов рассчитаны только для BTC. Не переноси выводы на другие монеты. "
        "Не выдавай внутренние названия полей за тикеры. Например, dxy13 означает изменение индекса DXY за 13 недель. "
        "Срез недельный. analogs отобраны по баллу ±10, factor_analogs по DXY, GLI и ставке США. "
        "Используй цифры только когда они нужны. Данные для справки: " + json.dumps(context, ensure_ascii=False))
    messages = []
    for row in history[-12:]:
        messages.append({"role":"user", "content":row["question"] or "Составь обзор рынка"})
        messages.append({"role":"assistant", "content":row["answer"][:4000]})
    messages.append({"role":"user", "content":question or "Составь краткий обзор рынка с датой, факторами и рисками."})
    try:
        if selected == "glm":
            return glm_chat([{"role": "system", "content": instructions}, *messages]), "glm"
        if selected == "openrouter":
            response = httpx.post("https://openrouter.ai/api/v1/chat/completions",
                headers={"Authorization": f"Bearer {os.getenv('OPENROUTER_API_KEY', '').strip()}"}, timeout=90,
                json={"model": os.getenv("OPENROUTER_MODEL", DEFAULT_OPENROUTER_MODEL).strip(),
                      "provider": {"max_price": {"prompt": 0, "completion": 0}},
                      "messages": [{"role":"system", "content":instructions}, *messages],
                      "max_tokens": 1400})
            response.raise_for_status()
            text = response.json()["choices"][0]["message"]["content"]
            if isinstance(text, str) and text.strip():
                return text.strip(), "openrouter"
            raise ValueError("empty response")
        key = os.getenv("OPENAI_API_KEY", "").strip()
        response = httpx.post("https://api.openai.com/v1/responses",
            headers={"Authorization": f"Bearer {key}"}, timeout=25,
            json={"model": os.getenv("OPENAI_MODEL") or "gpt-4.1-mini", "store": False,
                  "instructions": instructions, "input": messages, "max_output_tokens": 900})
        response.raise_for_status()
        payload = response.json()
        for item in payload["output"]:
            for part in item.get("content", []):
                if part.get("type") == "output_text" and part.get("text", "").strip():
                    return part["text"].strip(), "openai"
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, AttributeError):
        pass
    name = {"glm": "GLM", "openrouter": "OpenRouter", "openai": "OpenAI"}[selected]
    return f"{name} недоступен. Сформирована локальная сводка.\n\n" + local_report(data, question), "local"
