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
    if question and not focus:
        lines.append("Локальный режим показывает сводку по данным. Для свободного диалога подключите внешнюю модель.")
    for item in data["signals"]:
        key = item["id"]
        if focus and key not in focus:
            continue
        lines.append(f"{item['name']}: {number(item['value'], units.get(key, ''))}. "
                     f"{item['status']}. {item['description']}")
    if data["gli"] and ("gli" in focus or not focus):
        g = data["gli"][-1]
        lines.append(f"Последний GLI: {number(g['gli'])}. Фаза: {g.get('phase') or 'не определена'}.")
    for row in data["analogs"]:
        if row["count"]:
            lines.append(f"{row['weeks']} нед. • похожих периодов: {row['count']}. "
                         f"Медиана {number(row['median_return'], '%')}, доля роста "
                         f"{number(row['positive_share'], '%')}, худшая просадка "
                         f"{number(row['worst_drawdown'], '%')}.")
    lines.append("Это исторические наблюдения. Малые выборки и пересмотры данных ограничивают выводы.")
    return "\n\n".join(lines)


DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free"


def provider():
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


def generate(data, question):
    selected = provider()
    if selected == "local":
        return local_report(data, question), "local"
    context = {k: data[k] for k in ("summary", "signals", "analogs", "effectiveness")}
    context["gli"] = data["gli"][-3:]
    try:
        if selected == "openrouter":
            response = httpx.post("https://openrouter.ai/api/v1/chat/completions",
                headers={"Authorization": f"Bearer {os.getenv('OPENROUTER_API_KEY', '').strip()}"}, timeout=90,
                json={"model": os.getenv("OPENROUTER_MODEL", DEFAULT_OPENROUTER_MODEL).strip(),
                      "provider": {"max_price": {"prompt": 0, "completion": 0}},
                      "messages": [{"role": "system", "content": "Объясни на русском данные MacroBTC. Укажи дату, риски и ограничения. Опирайся только на переданные числа. Не давай торговых рекомендаций. Индекс не является вероятностью. Пиши простым текстом до 200 слов."},
                                   {"role": "user", "content": json.dumps({"snapshot": context, "question": question or "Составь обзор рынка"}, ensure_ascii=False)}],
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
                  "instructions": "Объясни на русском данные MacroBTC. Укажи дату, риски и ограничения. "
                  "Опирайся только на переданные числа. Не давай торговых рекомендаций. "
                  "Индекс не является вероятностью. Пиши простым текстом до 200 слов.",
                  "input": json.dumps({"snapshot": context, "question": question or "Составь обзор рынка"},
                                      ensure_ascii=False), "max_output_tokens": 900})
        response.raise_for_status()
        payload = response.json()
        for item in payload["output"]:
            for part in item.get("content", []):
                if part.get("type") == "output_text" and part.get("text", "").strip():
                    return part["text"].strip(), "openai"
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, AttributeError):
        pass
    return f"{'OpenRouter' if selected == 'openrouter' else 'OpenAI'} недоступен. Сформирована локальная сводка.\n\n" + local_report(data, question), "local"
