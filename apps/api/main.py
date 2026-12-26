"""Secure operator API and dashboard entry point."""

from __future__ import annotations

import asyncio
import logging
import os
import secrets
import time
from collections import defaultdict, deque
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal, cast

from eth_account import Account
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.base import RequestResponseEndpoint

from core.app_settings import RuntimeSettings
from core.runtime_store import RuntimeStore, RuntimeStoreError
from core.security import (
    SecretVault,
    constant_time_equal,
    hash_password,
    new_session_tokens,
    token_hash,
    verify_password,
)

LOGGER = logging.getLogger("crypto_agent.api")
ROOT = Path(__file__).resolve().parents[2]
DASHBOARD_DIR = ROOT / "apps" / "dashboard"
SESSION_COOKIE = "crypto_agent_session"
SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000
LIVE_ARM_WINDOW_MS = 15 * 60 * 1000


class BootstrapRequest(BaseModel):
    username: str = Field(min_length=3, max_length=48, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=14, max_length=1024)
    bootstrap_token: str = Field(min_length=16, max_length=512)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=48)
    password: str = Field(min_length=1, max_length=1024)


class SettingsRequest(RuntimeSettings):
    model_config = ConfigDict(extra="forbid")


class SecretRequest(BaseModel):
    base_rpc_url: str | None = Field(default=None, max_length=2048)
    wallet_private_key: str | None = Field(default=None, max_length=256)


class ModeRequest(BaseModel):
    mode: Literal["paper", "live"]
    confirmation: str | None = Field(default=None, max_length=80)


class ControlRequest(BaseModel):
    action: Literal["start", "stop", "pause", "resume", "kill"]


class BacktestRequest(BaseModel):
    limit: int = Field(default=1000, ge=40, le=10000)
    strategy_id: Literal["baseline-momentum", "range-mean-reversion"] = "baseline-momentum"
    pool_liquidity_quote_assumption: Decimal | None = Field(default=None, gt=0, max_digits=30)


class WalkForwardRequest(BaseModel):
    limit: int = Field(default=1000, ge=100, le=10000)
    strategy_id: Literal["baseline-momentum", "range-mean-reversion"] = "baseline-momentum"
    training_bars: int = Field(default=300, ge=40, le=9000)
    test_bars: int = Field(default=100, ge=20, le=2000)
    folds: int = Field(default=3, ge=1, le=20)
    pool_liquidity_quote_assumption: Decimal | None = Field(default=None, gt=0, max_digits=30)


class BackfillRequest(BaseModel):
    limit: int = Field(default=3000, ge=100, le=10000)
    page_size: int = Field(default=1000, ge=100, le=1000)


class LiveQuoteRequest(BaseModel):
    side: Literal["buy", "sell"]
    amount: Decimal = Field(gt=0, max_digits=30)


class LiveActionRequest(BaseModel):
    quote_id: str = Field(min_length=12, max_length=128)
    confirmation: str | None = Field(default=None, max_length=80)


class LiveReconcileRequest(BaseModel):
    operation_id: str = Field(min_length=1, max_length=256)


def _now_ms() -> int:
    return time.time_ns() // 1_000_000


def _safe_settings(store: RuntimeStore) -> RuntimeSettings:
    raw = store.get_setting("runtime_settings")
    if raw is None:
        settings = RuntimeSettings()
        store.put_setting("runtime_settings", settings.model_dump(mode="json"), _now_ms())
        return settings
    return RuntimeSettings.model_validate(raw)


def _save_settings(store: RuntimeStore, settings: RuntimeSettings) -> None:
    store.put_setting("runtime_settings", settings.model_dump(mode="json"), _now_ms())


def _event(
    store: RuntimeStore, event_type: str, payload: dict[str, Any], severity: str = "info"
) -> None:
    store.insert_event(
        event_id=secrets.token_hex(16),
        event_type=event_type,
        severity=severity,
        occurred_at_ms=_now_ms(),
        payload=payload,
    )


def create_app(
    *,
    store: RuntimeStore | None = None,
    vault: SecretVault | None = None,
    bootstrap_token: str | None = None,
    start_worker: bool | None = None,
) -> FastAPI:
    attempts: dict[str, deque[int]] = defaultdict(deque)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        runtime_store = store or RuntimeStore(
            os.getenv("DATABASE_URL", "sqlite:///./data/crypto_agent.db")
        )
        secret_vault = vault or SecretVault(os.getenv("APP_ENCRYPTION_KEY", ""))
        runtime_store.ping()
        app.state.store = runtime_store
        app.state.vault = secret_vault
        app.state.worker_task = None
        worker_enabled = (
            start_worker
            if start_worker is not None
            else os.getenv("RUN_WORKER", "true").lower() == "true"
        )
        if worker_enabled:
            from apps.worker.runner import run_worker

            app.state.worker_task = asyncio.create_task(
                run_worker(runtime_store, secret_vault),
                name="crypto-agent-paper-worker",
            )
        yield
        task = app.state.worker_task
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        if store is None:
            runtime_store.close()

    app = FastAPI(
        title="Crypto Trading Agent",
        version="0.2.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
    )

    @app.middleware("http")
    async def security_headers(
        request: Request,
        call_next: RequestResponseEndpoint,
    ) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; "
            "script-src 'self'; style-src 'self' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; "
            "connect-src 'self'; object-src 'none'"
        )
        if os.getenv("APP_ENV", "development") == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    app.mount("/assets", StaticFiles(directory=str(DASHBOARD_DIR / "assets")), name="assets")

    def get_store(request: Request) -> RuntimeStore:
        return cast(RuntimeStore, request.app.state.store)

    def authenticate(request: Request) -> dict[str, Any]:
        session_token = request.cookies.get(SESSION_COOKIE)
        if not session_token:
            raise HTTPException(status_code=401, detail="ابتدا وارد حساب اپراتور شوید.")
        current = get_store(request).get_session(token_hash(session_token), _now_ms())
        if current is None:
            raise HTTPException(status_code=401, detail="نشست منقضی شده است.")
        request.state.operator = current["username"]
        request.state.session = current
        return current

    def authenticate_mutation(request: Request) -> dict[str, Any]:
        current = authenticate(request)
        supplied = request.headers.get("X-CSRF-Token", "")
        if not supplied or not constant_time_equal(
            token_hash(supplied), str(current["csrf_hash"])
        ):
            raise HTTPException(status_code=403, detail="درخواست به‌دلیل CSRF رد شد.")
        return current

    def session_cookie(response: Response, token: str, csrf_token: str) -> None:
        secure_cookie = os.getenv("APP_ENV", "development") == "production"
        response.set_cookie(
            SESSION_COOKIE,
            token,
            max_age=SESSION_LIFETIME_MS // 1000,
            httponly=True,
            secure=secure_cookie,
            samesite="strict",
            path="/",
        )
        response.set_cookie(
            "csrf_token",
            csrf_token,
            max_age=SESSION_LIFETIME_MS // 1000,
            httponly=False,
            secure=secure_cookie,
            samesite="strict",
            path="/",
        )

    @app.get("/", include_in_schema=False)
    async def dashboard() -> FileResponse:
        return FileResponse(DASHBOARD_DIR / "index.html")

    @app.get("/healthz")
    async def healthz(request: Request) -> dict[str, Any]:
        store_ok = get_store(request).ping()
        return {
            "status": "ok" if store_ok else "degraded",
            "database": "ok" if store_ok else "unavailable",
            "timestamp_ms": _now_ms(),
        }

    @app.get("/readyz")
    async def readyz(request: Request) -> JSONResponse:
        store_ok = get_store(request).ping()
        risk_path = os.getenv("RISK_ENGINE_PATH", "./target/release/risk-engine")
        risk_ok = Path(risk_path).is_file() and os.access(risk_path, os.X_OK)
        payload = {
            "status": "ready" if store_ok and risk_ok else "not_ready",
            "database": store_ok,
            "risk_engine_binary": risk_ok,
            "timestamp_ms": _now_ms(),
        }
        return JSONResponse(payload, status_code=200 if store_ok and risk_ok else 503)

    @app.get("/api/auth/status")
    async def auth_status(request: Request) -> dict[str, Any]:
        current_store = get_store(request)
        return {
            "setup_required": not current_store.admin_exists(),
            "authenticated": False,
        }

    @app.post("/api/auth/bootstrap")
    async def bootstrap(
        payload: BootstrapRequest, request: Request, response: Response
    ) -> dict[str, Any]:
        current_store = get_store(request)
        configured_token = bootstrap_token or os.getenv("ADMIN_BOOTSTRAP_TOKEN", "")
        if current_store.admin_exists():
            raise HTTPException(status_code=409, detail="حساب مدیر قبلاً ساخته شده است.")
        if not configured_token or not constant_time_equal(payload.bootstrap_token, configured_token):
            raise HTTPException(status_code=403, detail="کد راه‌اندازی معتبر نیست.")
        try:
            current_store.create_admin(
                payload.username,
                hash_password(payload.password),
                _now_ms(),
            )
        except RuntimeStoreError as exc:
            raise HTTPException(status_code=409, detail="ساخت حساب مدیر ناموفق بود.") from exc
        session_token, csrf_token = new_session_tokens()
        now = _now_ms()
        current_store.create_session(
            session_hash=token_hash(session_token),
            username=payload.username,
            csrf_hash=token_hash(csrf_token),
            created_at_ms=now,
            expires_at_ms=now + SESSION_LIFETIME_MS,
        )
        session_cookie(response, session_token, csrf_token)
        _event(current_store, "admin_bootstrapped", {"username": payload.username})
        return {"authenticated": True, "username": payload.username, "csrf_token": csrf_token}

    @app.post("/api/auth/login")
    async def login(
        payload: LoginRequest, request: Request, response: Response
    ) -> dict[str, Any]:
        now = _now_ms()
        client_ip = request.client.host if request.client else "unknown"
        window = attempts[client_ip]
        while window and now - window[0] > 10 * 60 * 1000:
            window.popleft()
        if len(window) >= 10:
            raise HTTPException(status_code=429, detail="تلاش‌های ورود بیش از حد مجاز است.")
        current_store = get_store(request)
        operator = current_store.get_admin(payload.username)
        if operator is None or not verify_password(payload.password, operator["password_hash"]):
            window.append(now)
            _event(current_store, "login_failed", {"source": "dashboard"}, "warning")
            raise HTTPException(status_code=401, detail="نام کاربری یا رمز عبور اشتباه است.")
        window.clear()
        session_token, csrf_token = new_session_tokens()
        current_store.create_session(
            session_hash=token_hash(session_token),
            username=payload.username,
            csrf_hash=token_hash(csrf_token),
            created_at_ms=now,
            expires_at_ms=now + SESSION_LIFETIME_MS,
        )
        session_cookie(response, session_token, csrf_token)
        _event(current_store, "admin_login", {"username": payload.username})
        return {"authenticated": True, "username": payload.username, "csrf_token": csrf_token}

    @app.get("/api/auth/session")
    async def auth_session(request: Request) -> dict[str, Any]:
        current = authenticate(request)
        return {"authenticated": True, "username": current["username"]}

    @app.post("/api/auth/logout")
    async def logout(request: Request, response: Response) -> dict[str, bool]:
        current = authenticate_mutation(request)
        get_store(request).delete_session(str(current["session_hash"]))
        response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, samesite="strict")
        response.delete_cookie("csrf_token", path="/", httponly=False, samesite="strict")
        return {"authenticated": False}

    @app.get("/api/settings")
    async def get_settings(request: Request) -> dict[str, Any]:
        authenticate(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        names = current_store.secret_names()
        return {
            "settings": settings.model_dump(mode="json"),
            "secret_status": {
                "base_rpc_url": "BASE_RPC_URL" in names,
                "wallet_private_key": "WALLET_PRIVATE_KEY" in names,
            },
        }

    @app.put("/api/settings")
    async def update_settings(
        payload: SettingsRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        existing = _safe_settings(current_store)
        if existing.trading_mode == "live":
            raise HTTPException(
                status_code=409,
                detail="در حالت Live امکان تغییر تنظیمات بازار و ریسک وجود ندارد؛ ابتدا به Paper بازگردید.",
            )
        if payload.strategy_id != existing.strategy_id:
            from core.strategies.policy import StrategySwitchError, validate_strategy_switch

            position_quantity = Decimal("0")
            if current_store.paper_account("default") is not None:
                from core.paper.ledger import LedgerError, PaperLedger

                try:
                    position_quantity = PaperLedger(current_store).replay(
                        "default"
                    ).position_quantity
                except LedgerError as exc:
                    LOGGER.exception("cannot validate Paper position before strategy switch")
                    raise HTTPException(
                        status_code=503,
                        detail="دفتر Paper قابل اعتبارسنجی نیست؛ تغییر استراتژی قفل شد.",
                    ) from exc
            try:
                validate_strategy_switch(
                    current=existing,
                    requested=payload,
                    current_position_quantity=position_quantity,
                )
            except StrategySwitchError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            _event(
                current_store,
                "paper_strategy_changed",
                {
                    "previous_strategy_id": existing.strategy_id,
                    "strategy_id": payload.strategy_id,
                    "automation_enabled": False,
                    "paper_position_quantity": str(position_quantity),
                },
                "warning",
            )
        unresolved_live = current_store.live_executions(200, unresolved_only=True)
        critical_live_fields = (
            "pool_address", "base_token_address", "quote_token_address",
            "router_address", "quoter_address", "factory_address", "uniswap_fee_tier",
        )
        if unresolved_live and any(
            getattr(payload, field) != getattr(existing, field)
            for field in critical_live_fields
        ):
            raise HTTPException(
                status_code=409,
                detail="تا زمان تطبیق عملیات Live معلق، تغییر Pool/Token/Factory/Router مجاز نیست.",
            )
        if (
            payload.trading_mode != existing.trading_mode
            or payload.automation_enabled != existing.automation_enabled
        ):
            raise HTTPException(
                status_code=403,
                detail="حالت معامله و کنترل Worker فقط از بخش کنترل عملیات تغییر می‌کنند.",
            )
        settings = RuntimeSettings.model_validate(payload.model_dump())
        _save_settings(current_store, settings)
        _event(current_store, "settings_updated", {"fields": sorted(payload.model_fields_set)})
        return {"saved": True, "settings": settings.model_dump(mode="json")}

    @app.post("/api/secrets")
    async def save_secrets(
        payload: SecretRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        current_vault: SecretVault = request.app.state.vault
        if _safe_settings(current_store).trading_mode == "live":
            raise HTTPException(
                status_code=409,
                detail="در حالت Live امکان تغییر Secret وجود ندارد؛ ابتدا به Paper بازگردید.",
            )
        saved: list[str] = []
        if payload.base_rpc_url:
            if not payload.base_rpc_url.startswith("https://"):
                raise HTTPException(status_code=422, detail="RPC URL باید HTTPS باشد.")
            current_store.put_secret(
                "BASE_RPC_URL", current_vault.encrypt(payload.base_rpc_url), _now_ms()
            )
            saved.append("BASE_RPC_URL")
        if payload.wallet_private_key:
            if current_store.live_executions(1, unresolved_only=True):
                raise HTTPException(
                    status_code=409,
                    detail="تا تعیین وضعیت تراکنش معلق، تعویض کلید کیف‌پول مجاز نیست.",
                )
            key = payload.wallet_private_key.strip()
            if len(key) != 66 or not key.startswith("0x") or any(
                char not in "0123456789abcdefABCDEF" for char in key[2:]
            ):
                raise HTTPException(status_code=422, detail="فرمت کلید خصوصی معتبر نیست.")
            try:
                Account.from_key(key)
            except Exception as exc:
                raise HTTPException(
                    status_code=422,
                    detail="کلید خصوصی از نظر فرمت/منحنی معتبر نیست.",
                ) from exc
            current_store.put_secret(
                "WALLET_PRIVATE_KEY", current_vault.encrypt(key), _now_ms()
            )
            saved.append("WALLET_PRIVATE_KEY")
        if not saved:
            raise HTTPException(status_code=422, detail="هیچ Secret جدیدی ارسال نشده است.")
        _event(current_store, "secrets_updated", {"secret_names": saved}, "warning")
        return {"saved": saved, "note": "مقادیر اصلی هرگز دوباره نمایش داده نمی‌شوند."}

    @app.delete("/api/secrets/{secret_name}")
    async def delete_secret(secret_name: str, request: Request) -> dict[str, bool]:
        authenticate_mutation(request)
        if secret_name not in {"BASE_RPC_URL", "WALLET_PRIVATE_KEY"}:
            raise HTTPException(status_code=404, detail="Secret ناشناخته است.")
        current_store = get_store(request)
        if _safe_settings(current_store).trading_mode == "live":
            raise HTTPException(
                status_code=409,
                detail="در حالت Live امکان حذف Secret وجود ندارد؛ ابتدا به Paper بازگردید.",
            )
        if current_store.live_executions(1, unresolved_only=True):
            raise HTTPException(
                status_code=409,
                detail="تا تعیین وضعیت Hash تراکنش معلق، حذف RPC یا کیف‌پول مجاز نیست.",
            )
        current_store.delete_secret(secret_name)
        _event(current_store, "secret_deleted", {"secret_name": secret_name}, "warning")
        return {"deleted": True}

    @app.post("/api/trading/mode")
    async def change_mode(
        payload: ModeRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        if payload.mode == "live":
            unresolved_live = current_store.live_executions(1, unresolved_only=True)
            if unresolved_live:
                raise HTTPException(
                    status_code=409,
                    detail="ابتدا تمام تراکنش‌های معلق را از طریق Base RPC تطبیق دهید.",
                )
            if settings.automation_enabled:
                raise HTTPException(
                    status_code=409,
                    detail="قبل از تغییر به Live، Worker را متوقف کنید.",
                )
            if os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() != "true":
                raise HTTPException(
                    status_code=423,
                    detail="قابلیت Live در تنظیمات محیط سرور قفل است.",
                )
            required_secrets = current_store.secret_names()
            if "WALLET_PRIVATE_KEY" not in required_secrets or "BASE_RPC_URL" not in required_secrets:
                raise HTTPException(status_code=409, detail="ابتدا RPC و کیف پول را در خزانه امن ثبت کنید.")
            if not settings.pool_address or not settings.base_token_address:
                raise HTTPException(status_code=409, detail="ابتدا Pool و توکن‌ها را تنظیم کنید.")
            if not all((
                settings.router_address,
                settings.quoter_address,
                settings.factory_address,
            )):
                raise HTTPException(
                    status_code=409,
                    detail="Factory، Router و Quoter باید با آدرس‌های تأییدشده پیکربندی شوند.",
                )
            if (
                settings.live_max_fee_per_gas_gwei <= 0
                or settings.live_max_gas_cost_eth <= 0
            ):
                raise HTTPException(
                    status_code=409,
                    detail="سقف Gwei و سقف کل هزینه تراکنش بر حسب ETH را تنظیم کنید؛ صفر Live را قفل می‌کند.",
                )
            risk_path = Path(os.getenv("RISK_ENGINE_PATH", "./target/release/risk-engine"))
            if not risk_path.is_file() or not os.access(risk_path, os.X_OK):
                raise HTTPException(status_code=503, detail="موتور ریسک Rust در دسترس نیست.")
            try:
                request.app.state.vault.decrypt(
                    current_store.get_secret("WALLET_PRIVATE_KEY") or ""
                )
                request.app.state.vault.decrypt(
                    current_store.get_secret("BASE_RPC_URL") or ""
                )
            except Exception as exc:
                raise HTTPException(status_code=503, detail="خزانه امن قابل رمزگشایی نیست.") from exc
            if payload.confirmation != "ENABLE LIVE TRADING":
                raise HTTPException(status_code=422, detail="عبارت تأیید Live صحیح نیست.")
            armed_at = _now_ms()
            current_store.put_setting("live_armed", True, armed_at)
            current_store.put_setting(
                "live_arm_expires_at_ms", armed_at + LIVE_ARM_WINDOW_MS, armed_at
            )
            settings = settings.model_copy(update={"trading_mode": "live"})
            try:
                from core.execution.live_service import LiveTradeService

                await LiveTradeService(
                    current_store, request.app.state.vault, settings
                ).initialize_live_risk_baseline()
            except Exception as exc:
                current_store.put_setting("live_armed", False, armed_at)
                current_store.put_setting("live_arm_expires_at_ms", 0, armed_at)
                raise HTTPException(
                    status_code=503,
                    detail="اتصال Base یا قراردادهای Router/Quoter قابل اعتبارسنجی نیست.",
                ) from exc
            _event(current_store, "live_mode_armed", {"operator": request.state.operator}, "critical")
        else:
            disarmed_at = _now_ms()
            current_store.put_setting("live_armed", False, disarmed_at)
            current_store.put_setting("live_arm_expires_at_ms", 0, disarmed_at)
            settings = settings.model_copy(
                update={"trading_mode": "paper", "automation_enabled": False}
            )
            _event(current_store, "paper_mode_selected", {"operator": request.state.operator})
        _save_settings(current_store, settings)
        return {"mode": settings.trading_mode, "saved": True}

    @app.post("/api/control")
    async def control(
        payload: ControlRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        action = payload.action
        if action == "start":
            if settings.trading_mode == "live":
                if current_store.live_executions(1, unresolved_only=True):
                    raise HTTPException(
                        status_code=409,
                        detail="Worker تا نهایی‌شدن تراکنش قبلی Live اجازه شروع ندارد.",
                    )
                arm_expiry = current_store.get_setting("live_arm_expires_at_ms")
                if (
                    os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() != "true"
                    or current_store.get_setting("live_armed") is not True
                    or type(arm_expiry) is not int
                    or arm_expiry <= _now_ms()
                ):
                    raise HTTPException(status_code=423, detail="Live mode در وضعیت امن قفل شده است.")
            settings = settings.model_copy(update={"automation_enabled": True})
        elif action in {"stop", "kill"}:
            settings = settings.model_copy(update={"automation_enabled": False, "trading_mode": "paper"})
            disarmed_at = _now_ms()
            current_store.put_setting("live_armed", False, disarmed_at)
            current_store.put_setting("live_arm_expires_at_ms", 0, disarmed_at)
        elif action == "pause":
            current_store.put_setting("risk_paused", True, _now_ms())
        elif action == "resume":
            current_store.put_setting("risk_paused", False, _now_ms())
        _save_settings(current_store, settings)
        _event(
            current_store,
            "operator_control",
            {"action": action, "operator": request.state.operator},
            "critical" if action == "kill" else "info",
        )
        return {
            "action": action,
            "settings": settings.model_dump(mode="json"),
            "risk_paused": current_store.get_setting("risk_paused") is True,
        }

    @app.get("/api/dashboard")
    async def dashboard_data(request: Request) -> dict[str, Any]:
        authenticate(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        secrets_set = current_store.secret_names()
        live_arm_expiry = current_store.get_setting("live_arm_expires_at_ms")
        live_monitor_status = current_store.get_setting("live_risk_monitor_last_status")
        live_monitor_heartbeat = current_store.get_setting("live_risk_monitor_heartbeat_ms")
        live_monitor_age = (
            max(0, _now_ms() - live_monitor_heartbeat)
            if type(live_monitor_heartbeat) is int else None
        )
        live_monitor_max_age = max(90_000, settings.market_poll_interval_seconds * 2_000)
        live_monitor_healthy = (
            isinstance(live_monitor_status, dict)
            and live_monitor_age is not None
            and live_monitor_age <= live_monitor_max_age
        )
        snapshot = current_store.latest_snapshot(settings.pool_address) if settings.pool_address else None
        account = current_store.paper_account("default")
        paper: dict[str, Any] | None = None
        if account:
            from core.paper.ledger import PaperLedger

            paper_state = PaperLedger(current_store).replay("default")
            paper_equity = paper_state.equity_quote
            paper = {
                "account_id": paper_state.account_id,
                "quote_currency": paper_state.quote_currency,
                "cash_quote": str(paper_state.cash_quote),
                "position_quantity": str(paper_state.position_quantity),
                "position_cost_basis_quote": str(paper_state.position_cost_basis_quote),
                "realized_pnl_quote": str(paper_state.realized_pnl_quote),
                "total_fees_quote": str(paper_state.total_fees_quote),
                "total_gas_quote": str(paper_state.total_gas_quote),
                "last_mark_price_quote": (
                    str(paper_state.last_mark_price_quote)
                    if paper_state.last_mark_price_quote is not None
                    else None
                ),
                "equity_quote": str(paper_equity) if paper_equity is not None else None,
                "last_sequence": paper_state.last_sequence,
                "last_event_hash": paper_state.last_event_hash,
            }
        candles = []
        if settings.pool_address:
            try:
                candles = [
                    candle.model_dump(mode="json")
                    for candle in current_store.load_closed_candles(
                        chain_id=8453,
                        pool_address=settings.pool_address,
                        timeframe="minute",
                        aggregate=1,
                        as_of_ms=_now_ms(),
                        limit=120,
                    )
                ]
            except Exception:
                LOGGER.exception("failed to load dashboard candles")
        risk_state = current_store.get_setting("paper_risk_state")
        current_drawdown = None
        if isinstance(risk_state, dict) and paper and paper.get("equity_quote"):
            peak = Decimal(str(risk_state.get("peak_equity", "0")))
            current_equity = Decimal(str(paper["equity_quote"]))
            if peak > 0:
                current_drawdown = float(max(Decimal("0"), (peak - current_equity) / peak))
        risk_path = os.getenv("RISK_ENGINE_PATH", "./target/release/risk-engine")
        return {
            "settings": settings.model_dump(mode="json"),
            "current_drawdown_fraction": current_drawdown,
            "market": snapshot,
            "candles": candles,
            "paper": paper,
            "events": current_store.latest_events(30),
            "system": {
                "database": "connected",
                "risk_engine": Path(risk_path).is_file(),
                "worker_heartbeat_ms": current_store.get_setting("worker_heartbeat_ms"),
                "worker_error": current_store.get_setting("worker_last_error"),
                "live_feature_enabled": os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() == "true",
                "live_armed": (
                    current_store.get_setting("live_armed") is True
                    and type(live_arm_expiry) is int
                    and live_arm_expiry > _now_ms()
                    and os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() == "true"
                ),
                "live_arm_expires_at_ms": live_arm_expiry,
                "live_risk_monitor": {
                    "healthy": live_monitor_healthy,
                    "heartbeat_age_ms": live_monitor_age,
                    "max_age_ms": live_monitor_max_age,
                    "last_status": (
                        live_monitor_status
                        if isinstance(live_monitor_status, dict) else None
                    ),
                },
                "secret_status": {
                    "base_rpc_url": "BASE_RPC_URL" in secrets_set,
                    "wallet_private_key": "WALLET_PRIVATE_KEY" in secrets_set,
                },
                "risk_paused": current_store.get_setting("risk_paused") is True,
            },
        }

    @app.get("/api/live/pending")
    async def live_pending(request: Request) -> dict[str, Any]:
        authenticate(request)
        current_store = get_store(request)
        operator = str(request.state.operator)
        pending = current_store.get_setting("pending_live_quote:" + operator[:80])
        worker_pending = current_store.get_setting("pending_live_quote:worker")

        def public_quote(value: Any) -> dict[str, Any] | None:
            if not isinstance(value, dict):
                return None
            quote = value.get("quote", {})
            response_value = value.get("risk_response", {})
            return {
                "quote_id": value.get("quote_id"),
                "side": value.get("side"),
                "amount_in": quote.get("amount_in"),
                "token_in": quote.get("token_in"),
                "expected_amount_out": quote.get("expected_amount_out"),
                "token_out": quote.get("token_out"),
                "minimum_amount_out": quote.get("minimum_amount_out"),
                "estimated_slippage_bps": value.get("context", {}).get("estimated_slippage_bps"),
                "active_quote_liquidity_estimate": value.get("context", {}).get("active_quote_liquidity_estimate"),
                "wallet_address": quote.get("wallet_address"),
                "expires_at_ms": value.get("expires_at_ms"),
                "risk_approved": response_value.get("approved") is True,
                "risk_reason": response_value.get("reject_reason"),
                "allowance_sufficient": value.get("allowance_sufficient") is True,
                "approval_transaction_hash": value.get("approval_transaction_hash"),
            }

        arm_expires_at = current_store.get_setting("live_arm_expires_at_ms")
        arm_valid = (
            current_store.get_setting("live_armed") is True
            and type(arm_expires_at) is int
            and arm_expires_at > _now_ms()
            and os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() == "true"
        )
        return {
            "mode": _safe_settings(current_store).trading_mode,
            "live_armed": arm_valid,
            "live_arm_expires_at_ms": arm_expires_at,
            "operator_quote": public_quote(pending),
            "worker_quote": public_quote(worker_pending),
        }

    @app.get("/api/live/operations")
    async def live_operations(
        request: Request, limit: int = 50
    ) -> dict[str, Any]:
        authenticate(request)
        if not 1 <= limit <= 200:
            raise HTTPException(status_code=422, detail="limit must be between 1 and 200")
        current_store = get_store(request)
        operator = str(request.state.operator)
        operations = [
            operation
            for operation in current_store.live_executions(limit, unresolved_only=True)
            if operation["owner"] in {operator, "worker"}
        ]
        return {"operations": operations}

    @app.post("/api/live/reconcile")
    async def live_reconcile(
        payload: LiveReconcileRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        from core.execution.live_service import LiveTradeService

        service = LiveTradeService(
            current_store, request.app.state.vault, _safe_settings(current_store)
        )
        try:
            # This route is read-only against Base RPC and never broadcasts a transaction.
            return await service.reconcile_operation(
                operation_id=payload.operation_id,
                owner=str(request.state.operator),
            )
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except Exception as exc:
            LOGGER.exception("live transaction reconciliation failed")
            raise HTTPException(
                status_code=503, detail="Live reconciliation service is unavailable."
            ) from exc

    @app.post("/api/live/quote")
    async def live_quote(payload: LiveQuoteRequest, request: Request) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        from core.execution.live_service import LiveTradeService

        service = LiveTradeService(current_store, request.app.state.vault, settings)
        try:
            return await service.create_quote(
                owner=str(request.state.operator),
                side=payload.side,
                amount=format(payload.amount, "f"),
            )
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except Exception as exc:
            LOGGER.exception("live quote request failed")
            raise HTTPException(status_code=503, detail="Live quote service is unavailable.") from exc

    @app.post("/api/live/approve")
    async def live_approve(payload: LiveActionRequest, request: Request) -> dict[str, Any]:
        authenticate_mutation(request)
        if payload.confirmation != "APPROVE EXACT TOKEN ALLOWANCE":
            raise HTTPException(status_code=422, detail="عبارت تأیید Allowance صحیح نیست.")
        current_store = get_store(request)
        from core.execution.live_service import LiveTradeService

        service = LiveTradeService(
            current_store, request.app.state.vault, _safe_settings(current_store)
        )
        try:
            return await service.approve_exact(
                owner=str(request.state.operator),
                quote_id=payload.quote_id,
            )
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except Exception as exc:
            LOGGER.exception("live allowance approval failed")
            raise HTTPException(status_code=503, detail="Live approval service is unavailable.") from exc

    @app.post("/api/live/approve-worker")
    async def live_approve_worker(payload: LiveActionRequest, request: Request) -> dict[str, Any]:
        authenticate_mutation(request)
        if payload.confirmation != "APPROVE EXACT TOKEN ALLOWANCE":
            raise HTTPException(status_code=422, detail="عبارت تأیید Allowance صحیح نیست.")
        current_store = get_store(request)
        from core.execution.live_service import LiveTradeService

        service = LiveTradeService(
            current_store, request.app.state.vault, _safe_settings(current_store)
        )
        try:
            return await service.approve_exact(owner="worker", quote_id=payload.quote_id)
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except Exception as exc:
            LOGGER.exception("worker token approval failed")
            raise HTTPException(status_code=503, detail="Worker allowance approval is unavailable.") from exc

    @app.post("/api/live/execute")
    async def live_execute(payload: LiveActionRequest, request: Request) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        from core.execution.live_service import LiveTradeService

        service = LiveTradeService(
            current_store, request.app.state.vault, _safe_settings(current_store)
        )
        try:
            return await service.execute_quote(
                owner=str(request.state.operator),
                quote_id=payload.quote_id,
                confirmation=payload.confirmation or "",
            )
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except Exception as exc:
            LOGGER.exception("live transaction execution failed")
            raise HTTPException(status_code=503, detail="Live execution service is unavailable.") from exc

    @app.post("/api/market-data/backfill")
    async def backfill_market_data(
        payload: BackfillRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        if not settings.pool_address or not settings.base_token_address:
            raise HTTPException(
                status_code=409,
                detail="ابتدا Pool و Base Token را در تنظیمات انتخاب کنید.",
            )
        from core.market_data.geckoterminal import GeckoTerminalOhlcvAdapter

        try:
            async with GeckoTerminalOhlcvAdapter(
                max_requests_per_minute=10,
                max_retries=1,
            ) as adapter:
                batches = await adapter.fetch_history(
                    settings.pool_address,
                    timeframe="minute",
                    aggregate=1,
                    total_limit=payload.limit,
                    page_size=payload.page_size,
                )
            stored_pages = 0
            stored_candles = 0
            for batch in batches:
                if batch.chain_id != 8453:
                    raise RuntimeError("historical provider returned a non-Base chain")
                if batch.base_token_address.lower() != settings.base_token_address.lower():
                    raise RuntimeError("historical provider base token does not match configured market")
                if batch.quote_token_address.lower() != settings.quote_token_address.lower():
                    raise RuntimeError("historical provider quote token does not match configured market")
                if current_store.store_ohlcv_batch(batch):
                    stored_pages += 1
                    stored_candles += len(batch.candles)
            candles = current_store.load_closed_candles(
                chain_id=8453,
                pool_address=settings.pool_address,
                timeframe="minute",
                aggregate=1,
                as_of_ms=_now_ms(),
                limit=payload.limit,
            )
        except Exception as exc:
            LOGGER.exception("historical market backfill failed")
            raise HTTPException(
                status_code=502,
                detail="دریافت یا ذخیره تاریخچه بازار ناموفق بود.",
            ) from exc
        _event(
            current_store,
            "market_data_backfill_completed",
            {
                "requested_limit": payload.limit,
                "page_size": payload.page_size,
                "pages_received": len(batches),
                "pages_stored": stored_pages,
                "candles_stored": stored_candles,
                "candles_available": len(candles),
                "oldest_bucket_start_ms": candles[0].bucket_start_ms if candles else None,
                "newest_bucket_start_ms": candles[-1].bucket_start_ms if candles else None,
            },
        )
        return {
            "pages_received": len(batches),
            "pages_stored": stored_pages,
            "candles_stored": stored_candles,
            "candles_available": len(candles),
            "oldest_bucket_start_ms": candles[0].bucket_start_ms if candles else None,
            "newest_bucket_start_ms": candles[-1].bucket_start_ms if candles else None,
        }

    @app.post("/api/backtests/walk-forward")
    async def run_walk_forward_backtest(
        payload: WalkForwardRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        if not settings.pool_address:
            raise HTTPException(status_code=409, detail="ابتدا Pool را تنظیم کنید.")
        candles = current_store.load_closed_candles(
            chain_id=8453,
            pool_address=settings.pool_address,
            timeframe="minute",
            aggregate=1,
            as_of_ms=_now_ms(),
            limit=payload.limit,
        )
        from core.backtesting.engine import BacktestEngine
        from core.backtesting.walk_forward import run_walk_forward

        try:
            report = run_walk_forward(
                BacktestEngine.from_runtime_settings(
                    settings.model_copy(update={"strategy_id": payload.strategy_id}),
                    pool_liquidity_quote_assumption=payload.pool_liquidity_quote_assumption,
                ),
                candles,
                training_bars=payload.training_bars,
                test_bars=payload.test_bars,
                folds=payload.folds,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        _event(
            current_store,
            "walk_forward_backtest_completed",
            {
                "folds": payload.folds,
                "total_bars": report.total_bars,
                "total_fills": report.total_fills,
                "mean_fold_return_fraction": report.mean_fold_return_fraction,
                "worst_fold_drawdown_fraction": report.worst_fold_drawdown_fraction,
            },
        )
        return report.to_dict()

    @app.get("/api/events")
    async def get_events(
        request: Request, limit: int = 100
    ) -> dict[str, Any]:
        authenticate(request)
        return {"events": get_store(request).latest_events(limit)}

    @app.post("/api/backtests")
    async def run_backtest(
        payload: BacktestRequest, request: Request
    ) -> dict[str, Any]:
        authenticate_mutation(request)
        current_store = get_store(request)
        settings = _safe_settings(current_store)
        if not settings.pool_address:
            raise HTTPException(status_code=409, detail="Pool را در تنظیمات انتخاب کنید.")
        candles = current_store.load_closed_candles(
            chain_id=8453,
            pool_address=settings.pool_address,
            timeframe="minute",
            aggregate=1,
            as_of_ms=_now_ms(),
            limit=payload.limit,
        )
        if len(candles) < 40:
            raise HTTPException(status_code=409, detail="برای بک‌تست حداقل ۴۰ کندل بسته لازم است.")
        from core.backtesting.engine import BacktestEngine
        try:
            report = BacktestEngine.from_runtime_settings(
                settings.model_copy(update={"strategy_id": payload.strategy_id}),
                pool_liquidity_quote_assumption=payload.pool_liquidity_quote_assumption,
            ).run(candles)
        except Exception as exc:
            LOGGER.exception("backtest failed")
            raise HTTPException(status_code=422, detail="اجرای بک‌تست با داده/تنظیمات فعلی ممکن نشد.") from exc
        _event(
            current_store,
            "backtest_completed",
            {
                "bars_used": report.bars_used,
                "total_return_fraction": report.metrics.total_return_fraction,
                "max_drawdown_fraction": report.metrics.max_drawdown_fraction,
            },
        )
        return report.to_dict()

    return app


app = create_app()
