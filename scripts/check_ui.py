"""Запускать при работающем локальном сервере. Отчеты пользователя не меняет."""
from playwright.sync_api import sync_playwright


def verify_correlations(page):
    """Проверяем длину окна, пропуски и ряды без дисперсии."""
    result = page.evaluate("""() => {
        const rows=Array.from({length:54}, (_,i) => ({
            time:Date.UTC(2024,0,5+i*7), btc:100+i*i, value:1/(100+i*i)
        }));
        const run=points=>comparisons.rolling(points,'dxy');
        return [
            run(rows.slice(0,40)).length,
            run(rows.slice(0,41))[0].count,
            run(rows).at(-1).count,
            run(rows).at(-1).value,
            run(rows.filter((_,i)=>i!==22)).at(-1).count,
            run(rows.map(p=>({...p,value:100}))).length
        ];
    }""")
    assert result[:3] == [0, 40, 52]
    assert abs(result[3] + 1) < 1e-10
    assert result[4:] == [50, 0]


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
            page.click("#asset-picker-trigger")
            page.wait_for_selector("#asset-picker:popover-open")
            assert page.locator("#asset-options [role=option]").count() == 8
            page.fill("#asset-search", "nothing")
            assert page.is_visible("#asset-picker-empty")
            page.fill("#asset-search", "sol")
            page.click('#asset-options [data-symbol="SOL"]')
            assert page.inner_text("#asset-name") == "Solana"
            page.click("#asset-picker-trigger")
            page.press("#asset-search", "Escape")
            assert not page.is_visible("#asset-picker")
            page.click('.coin[data-symbol="BTC"]')
            assert page.inner_text("#asset-name") == "Bitcoin"
            page.click(".how")
            page.wait_for_selector("#guide")
            page.keyboard.press("Escape")
            page.wait_for_selector("#guide", state="hidden")
            page.click('[data-mode="dxy"]')
            page.wait_for_selector("#rolling-chart")
            verify_correlations(page)
            assert "DXY" in page.inner_text("#overview-legend")
            assert page.inner_text("#rolling-value") != "—"
            page.hover("#overview-chart")
            assert "DXY" in page.inner_text("#overview .tooltip")
            page.hover("#rolling-chart")
            assert page.is_visible("#overview .tooltip")
            page.click("#explain-comparison")
            assert "DXY" in page.input_value("#question")
            page.fill("#question", "")
            page.click(".assistant-close")
            page.click('#overview [data-range="all"]')
            page.click('[data-mode="btc"]')
            page.click('#overview [data-range="30"]')
            page.hover("#overview-chart")
            for mode in ("dgs2", "nfci", "dxy"):
                page.click(f'[data-mode="{mode}"]')
                assert page.is_enabled('#overview [data-range="30"]')
                assert not page.is_visible("#overview .chart-empty")
                assert page.evaluate("document.documentElement.scrollWidth") <= width
            page.click('[data-mode="gli"]')
            assert not page.is_visible("#rolling-chart")
            assert page.is_disabled('#overview [data-range="30"]')
            assert page.is_visible('#overview [data-range="90"].active')
            if page.is_visible("#source-info"):
                page.click("#source-info")
                assert page.is_visible("#source-alert")
                page.keyboard.press("Escape")
        elif section == "liquidity":
            assert page.locator("#components .trend").count() == 5
            page.click('[data-weeks="13"]')
            assert "13 недель" in page.inner_text("#correlation")
            page.click('[data-weeks="26"]')
            assert "26 недель" in page.inner_text("#correlation")
        elif section == "signals":
            assert page.locator("#signals-table tbody tr").count() == 8
            page.click('[data-field="nfci"] button')
            page.click('[data-span="104"]')
            assert "NFCI" in page.inner_text("#signal-value")
            page.hover("#signal-plot")
            page.wait_for_selector("#signal-plot .tooltip")
            page.click("#score-reset")
            assert "из 100" in page.inner_text("#signal-value")
            page.click('[data-sample="long"]')
            assert page.locator("#effectiveness tbody tr").count() == 8
        elif section == "analogs":
            assert page.locator("#analogs-table tbody tr").count() == 3
            for weeks in [4, 13, 26]:
                page.click(f'[data-period="{weeks}"]')
                count = int(page.locator("#window-metrics .metric-value").first.inner_text())
                assert page.locator("#window-plot rect").count() == count
            page.click('[data-outcome="drawdown"]')
            page.hover("#window-plot")
            assert "Просадка" in page.inner_text("#window-plot .tooltip")
            page.click('[data-mode="factors"]')
            assert page.locator("#analogs-table tbody tr").count() == 3
        else:
            assert page.is_visible("#question")
        if section in ("signals", "liquidity", "analogs"):
            page.click(f"#{section} .explain")
            page.wait_for_selector(".assistant-panel #question")
            assert "BTC" in page.input_value("#question")
            page.fill("#question", "Мой черновик")
            page.click(".assistant-close")
            page.click(f"#{section} .explain")
            assert page.input_value("#question") == "Мой черновик"
            page.fill("#question", "")
            page.click(".assistant-close")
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
    page.press("#question", "Shift+Enter")
    assert "\n" in page.input_value("#question") and not requests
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
    page.click("#asset-picker-trigger")
    page.fill("#asset-search", "ETH")
    page.press("#asset-search", "Enter")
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
    page.click('[data-mode="dxy"]')
    if page.is_visible("#explain-comparison"):
        page.click("#explain-comparison")
        assert "ETH" in page.input_value("#question")
        page.press("#question", "Enter")
        page.wait_for_selector(".pending")
        answer()
        assert requests[-1]["symbol"] == "ETH"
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
