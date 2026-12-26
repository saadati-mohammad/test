from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from pathlib import Path

import pytest
from playwright.sync_api import Browser, Page, Playwright, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BOOTSTRAP_TOKEN = "e2e-bootstrap-token-never-use-in-production"
TEST_PASSWORD = "atlas-e2e-password-at-least-14"
TEST_RPC_URL = "https://rpc.example.invalid"


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture(scope="module")
def app_server(tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    data_dir = tmp_path_factory.mktemp("atlas-e2e")
    database_path = data_dir / "runtime.sqlite3"
    port = _free_port()
    env = os.environ.copy()
    env.update({
        "APP_ENV": "development",
        "DATABASE_URL": f"sqlite:///{database_path}",
        "APP_ENCRYPTION_KEY": "atlas-e2e-encryption-key-with-at-least-32-bytes",
        "ADMIN_BOOTSTRAP_TOKEN": BOOTSTRAP_TOKEN,
        "LIVE_TRADING_FEATURE_ENABLED": "false",
        "RUN_WORKER": "false",
        "RISK_ENGINE_PATH": str(data_dir / "risk-engine-not-built"),
        "PYTHONPATH": str(ROOT),
    })
    log_path = data_dir / "server.log"
    log_handle = log_path.open("w", encoding="utf-8")
    process = subprocess.Popen(
        [
            sys.executable, "-m", "uvicorn", "apps.api.main:app",
            "--host", "127.0.0.1", "--port", str(port), "--workers", "1",
        ],
        cwd=ROOT, env=env, stdout=log_handle, stderr=subprocess.STDOUT,
    )
    base_url = f"http://127.0.0.1:{port}"
    ready = False
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline and process.poll() is None:
        try:
            with urllib.request.urlopen(f"{base_url}/healthz", timeout=1) as response:
                if response.status == 200:
                    ready = True
                    break
        except (OSError, urllib.error.URLError):
            time.sleep(0.25)
    if not ready:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
        log_handle.close()
        pytest.fail(f"API did not start: {log_path.read_text(encoding='utf-8')[-6000:]}")
    yield base_url
    process.terminate()
    try:
        process.wait(timeout=8)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=5)
    log_handle.close()


@pytest.fixture
def browser(app_server: str) -> Iterator[tuple[Playwright, Browser, Page]]:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        yield playwright, browser, page
        browser.close()


def _bootstrap_operator(page: Page, base_url: str) -> None:
    page.goto(base_url, wait_until="networkidle")
    expect(page.locator("#authGate")).to_be_visible()
    page.locator("#bootstrapToken").fill(BOOTSTRAP_TOKEN)
    page.locator("#username").fill("e2e-operator")
    page.locator("#password").fill(TEST_PASSWORD)
    page.locator("#authSubmit").click()
    expect(page.locator("#appShell")).to_be_visible(timeout=10_000)
    expect(page.locator("#pageTitle")).to_have_text("نمای کلی")


def test_operator_journey_security_and_responsive_layout(
    app_server: str,
    browser: tuple[Playwright, Browser, Page],
) -> None:
    _playwright, _browser, page = browser
    screenshot_dir = ROOT / "test-results"
    screenshot_dir.mkdir(parents=True, exist_ok=True)
    browser_errors: list[str] = []
    failed_local_responses: list[str] = []
    page.on("pageerror", lambda error: browser_errors.append(str(error)))
    page.on(
        "response",
        lambda response: failed_local_responses.append(f"{response.status} {response.url}")
        if response.status >= 500 and response.url.startswith(app_server)
        else None,
    )

    _bootstrap_operator(page, app_server)

    page.locator('.nav-item[data-panel="settings"]').click()
    expect(page.locator("#panel-settings")).to_be_visible()
    page.locator('input[name="pool_address"]').fill(
        "0x0000000000000000000000000000000000000011"
    )
    page.locator('input[name="base_token_address"]').fill(
        "0x0000000000000000000000000000000000000022"
    )
    page.locator('input[name="max_order_notional"]').fill("25")
    page.locator("#settingsForm button[type=submit]").click()
    expect(page.locator("#settingsMessage")).to_have_text("ذخیره شد", timeout=5_000)
    expect(page.locator("#liveModeBtn")).to_be_disabled()

    page.locator("#openVaultBtn").click()
    page.locator('#vaultForm input[name="base_rpc_url"]').fill(TEST_RPC_URL)
    page.locator("#vaultForm button[type=submit]").click()
    expect(page.locator("#vaultModal")).to_be_hidden(timeout=5_000)
    expect(page.locator("#rpcSecretStatus")).to_contain_text("رمزنگاری")
    exposed = page.evaluate(
        """async () => {
            const response = await fetch('/api/settings');
            const body = await response.text();
            return body.includes('rpc.example.invalid') || body.includes('WALLET_PRIVATE_KEY');
        }"""
    )
    assert exposed is False

    live_status = page.evaluate(
        """async () => {
            const cookie = document.cookie.split('; ').find(x => x.startsWith('csrf_token='));
            const csrf = cookie ? decodeURIComponent(cookie.split('=').slice(1).join('=')) : '';
            const response = await fetch('/api/trading/mode', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': csrf
                },
                body: JSON.stringify({mode: 'live', confirmation: 'ENABLE LIVE TRADING'})
            });
            return response.status;
        }"""
    )
    assert live_status == 423

    csrf_status = page.evaluate(
        """async () => {
            const response = await fetch('/api/settings', {
                method: 'PUT',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({})
            });
            return response.status;
        }"""
    )
    assert csrf_status == 403

    page.locator('.nav-item[data-panel="overview"]').click()
    expect(page.locator("#panel-overview")).to_be_visible()
    page.locator("#pauseBtn").click()
    expect(page.locator("#riskPauseState")).to_contain_text("مکث ریسک فعال است")
    page.locator("#resumeBtn").click()
    expect(page.locator("#riskPauseState")).to_contain_text("مکث ریسک فعال نیست")

    for width in (320, 360, 390, 430, 600, 768, 820, 1024, 1280, 1440, 1920):
        page.set_viewport_size({"width": width, "height": 900})
        page.wait_for_timeout(100)
        layout = page.evaluate(
            """() => ({
                documentWidth: document.documentElement.scrollWidth,
                bodyWidth: document.body.scrollWidth,
                viewportWidth: document.documentElement.clientWidth
            })"""
        )
        assert layout["documentWidth"] <= layout["viewportWidth"] + 1, (
            f"document overflow at {width}px: {layout}"
        )
        assert layout["bodyWidth"] <= layout["viewportWidth"] + 1, (
            f"body overflow at {width}px: {layout}"
        )
        for selector in (
            ".topbar", ".hero-strip", ".metric-card", ".panel-card",
            ".btn", "input", "select", ".mobile-dock",
        ):
            for element in page.locator(selector).all():
                if not element.is_visible():
                    continue
                bounds = element.bounding_box()
                if bounds is None:
                    continue
                assert bounds["x"] >= -1, f"{selector} clipped left at {width}px: {bounds}"
                assert bounds["x"] + bounds["width"] <= width + 1, (
                    f"{selector} clipped right at {width}px: {bounds}"
                )
        if width <= 820:
            expect(page.locator(".mobile-dock")).to_be_visible()
        else:
            expect(page.locator(".mobile-dock")).to_be_hidden()
            geometry = page.evaluate(
                """() => ({
                    sidebar: document.querySelector('.sidebar').getBoundingClientRect().toJSON(),
                    main: document.querySelector('.main-content').getBoundingClientRect().toJSON()
                })"""
            )
            assert geometry["sidebar"]["left"] >= geometry["main"]["right"] - 1, (
                f"desktop sidebar overlaps main content at {width}px: {geometry}"
            )
        page.screenshot(path=str(screenshot_dir / f"atlas-{width}.png"), full_page=True)

    page.set_viewport_size({"width": 375, "height": 812})
    page.locator('.mobile-dock [data-panel="backtest"]').click()
    expect(page.locator("#panel-backtest")).to_be_visible()
    page.locator('.mobile-dock [data-panel="settings"]').click()
    expect(page.locator("#panel-settings")).to_be_visible()
    page.locator("#mobileMenu").click()
    assert "open" in (page.locator("#sidebar").get_attribute("class") or "")
    page.locator('.side-nav [data-panel="overview"]').click()
    expect(page.locator("#panel-overview")).to_be_visible()

    assert browser_errors == []
    assert failed_local_responses == []


def test_health_endpoints_and_bootstrap_status(app_server: str) -> None:
    with urllib.request.urlopen(f"{app_server}/healthz", timeout=5) as response:
        assert response.status == 200
    try:
        with urllib.request.urlopen(f"{app_server}/readyz", timeout=5) as response:
            readiness_status = response.status
    except urllib.error.HTTPError as error:
        readiness_status = error.code
    assert readiness_status == 503
    with urllib.request.urlopen(f"{app_server}/api/auth/status", timeout=5) as response:
        body = response.read().decode("utf-8")
        assert '"setup_required":false' in body
