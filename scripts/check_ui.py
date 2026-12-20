"""Запускать при работающем локальном сервере. Отчеты пользователя не меняет."""
from playwright.sync_api import sync_playwright


def verify(page, width):
    page.set_viewport_size({"width":width,"height":960 if width>500 else 812})
    page.goto("http://127.0.0.1:8000/")
    page.wait_for_selector("#market-rows .market-row")
    for section in ("overview", "liquidity", "signals", "analogs", "analyst"):
        page.locator(f'[data-page="{section}"]').click(timeout=5000)
        page.wait_for_selector("#"+section)
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        if section == "overview":
            assert page.locator(".coin").count() == 8
            page.click(".how")
            page.wait_for_selector("#guide")
            page.keyboard.press("Escape")
            page.wait_for_selector("#guide", state="hidden")
            page.click('[data-mode="overlay"]')
            page.click('#overview [data-range="all"]')
            page.click('[data-mode="btc"]')
            page.click('#overview [data-range="30"]')
            page.hover("#overview-chart")
            page.click('[data-mode="overlay"]')
            assert page.is_disabled('#overview [data-range="30"]')
            assert page.is_visible('#overview [data-range="90"].active')
            if page.is_visible("#source-info"):
                page.click("#source-info")
                assert page.is_visible("#source-alert")
                page.keyboard.press("Escape")
        elif section == "liquidity":
            page.click('[data-weeks="13"]')
            assert "13 недель" in page.inner_text("#correlation")
            page.click('[data-weeks="26"]')
            assert "26 недель" in page.inner_text("#correlation")
        elif section == "signals":
            assert page.locator("#signals-table tbody tr").count() == 8
        elif section == "analogs":
            assert page.locator("#analogs-table tbody tr").count() == 3
            page.click('[data-mode="factors"]')
            assert page.locator("#analogs-table tbody tr").count() == 3
        else:
            assert page.is_visible("#question")
        print(width,section,"OK")


def verify_assistant(page, width):
    """Перехватываем запросы браузера, чтобы не расходовать API и не менять БД."""
    requests = []
    pending = []

    def intercept(route):
        if route.request.method == "GET":
            route.fulfill(json=[])
        else:
            requests.append(route.request.post_data_json)
            pending.append(route)

    def answer():
        page.wait_for_timeout(60)
        pending.pop().fulfill(json={
            "thread_id": 101, "question": requests[-1]["question"],
            "answer": "**Проверка** ответа", "mode": "openrouter",
            "created_at": "2026-12-01T10:00:00Z",
        })
        page.wait_for_selector(".pending", state="detached")

    page.route("**/api/reports", intercept)
    page.goto("http://127.0.0.1:8000/?test=assistant#overview")
    page.wait_for_selector("#market-rows .market-row")
    for section in ("overview", "liquidity", "signals", "analogs"):
        page.click(f'[data-page="{section}"]')
        page.click(".assistant-launcher")
        page.wait_for_selector(".assistant-panel #question:enabled")
        assert page.locator("#chat").count() == 1
        bounds = page.locator(".assistant-panel").bounding_box()
        assert bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= width
        assert bounds["y"] >= 0 and bounds["y"] + bounds["height"] <= page.viewport_size["height"]
        page.click(".assistant-prompt")
        assert page.input_value("#question")
        page.fill("#question", "")
        page.click(".assistant-close")

    page.click(".assistant-launcher")
    page.fill("#question", "Как изменился DXY?")
    page.keyboard.press("Escape")
    assert page.is_visible(".assistant-launcher:focus")
    page.click('[data-page="signals"]')
    page.click(".assistant-launcher")
    assert page.input_value("#question") == "Как изменился DXY?"
    page.press("#question", "Enter")
    page.wait_for_selector(".pending")
    assert "Как изменился DXY?" in page.inner_text(".message.user")
    page.click(".assistant-close")
    page.click('[data-page="liquidity"]')
    page.click(".assistant-launcher")
    page.wait_for_selector(".pending")
    answer()
    page.wait_for_selector(".assistant-panel .message-body strong")
    page.fill("#question", "А за квартал?")
    page.click('.assistant-panel a[href="#analyst"]')
    page.wait_for_selector("#analyst #question")
    assert page.input_value("#question") == "А за квартал?"
    page.click("#chat-form button")
    page.wait_for_selector(".pending")
    answer()
    assert requests == [{"question": "Как изменился DXY?"},
                        {"thread_id": "101", "question": "А за квартал?"}]
    assert page.locator(".message.assistant").count() == 2
    page.click(".assistant-launcher")
    assert page.is_visible("#question:focus")
    page.click('[data-page="overview"]')
    page.select_option("#asset-select", "ETH")
    assert page.inner_text("#asset-name") == "Ethereum"
    page.click(".assistant-launcher")
    page.click("#new-chat")
    page.click(".assistant-prompt")
    assert "ETH" in page.input_value("#question")
    page.press("#question", "Enter")
    page.wait_for_selector(".pending")
    answer()
    assert requests[-1]["symbol"] == "ETH" and "thread_id" not in requests[-1]
    page.click(".assistant-close")
    page.unroute("**/api/reports", intercept)
    print(width, "assistant OK")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page()
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for width in (1440,375):
            verify(page,width)
            verify_assistant(page,width)
        browser.close()
        assert not errors, errors
