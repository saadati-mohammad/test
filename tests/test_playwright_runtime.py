from playwright.sync_api import sync_playwright


def test_chromium_opens_a_local_page_without_page_errors() -> None:
    page_errors: list[str] = []

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.on("pageerror", lambda error: page_errors.append(str(error)))
            page.set_content(
                """
                <!doctype html>
                <html lang="en">
                  <head><title>Playwright smoke test</title></head>
                  <body><main><h1>Browser runtime ready</h1></main></body>
                </html>
                """,
                wait_until="load",
            )

            assert page.title() == "Playwright smoke test"
            assert page.get_by_role("heading", name="Browser runtime ready").is_visible()
            assert page_errors == []
        finally:
            browser.close()
