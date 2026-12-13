"""Запускать при работающем локальном сервере. Отчеты пользователя не меняет."""
from playwright.sync_api import sync_playwright


def verify(page, width):
    page.set_viewport_size({"width":width,"height":960 if width>500 else 812})
    page.goto("http://127.0.0.1:8000/")
    page.wait_for_selector("#metrics .metric")
    for section in ("overview", "liquidity", "signals", "analogs", "analyst"):
        page.locator(f'[data-page="{section}"]').click(timeout=5000)
        page.wait_for_selector("#"+section)
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        if section == "overview":
            page.click('[data-mode="overlay"]')
            page.click('#overview [data-range="all"]')
            page.click('[data-mode="btc"]')
            page.click('#overview [data-range="30"]')
            page.hover("#overview-chart")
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


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page()
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for width in (1440,375):
            verify(page,width)
        browser.close()
        assert not errors, errors
