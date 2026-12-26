"""Long-running, restart-safe market ingestion and paper-trading loop."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import time
from dataclasses import asdict
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.app_settings import RuntimeSettings
from core.contracts.v1 import (
    RiskCheckRequestV2,
    RiskEngineIntentV2,
    RiskEngineLimitsV2,
    SignalAction,
)
from core.features.ohlcv import OhlcvFeatureConfig, compute_ohlcv_features
from core.market_data.base_rpc import BaseV3RpcProvider
from core.market_data.dexscreener import NATIVE_USDC_BASE
from core.market_data.geckoterminal import GeckoTerminalOhlcvAdapter
from core.paper.ledger import PaperLedger
from core.risk_engine_client import RustRiskEngineClient
from core.runtime_store import RuntimeStore
from core.security import SecretVault
from core.strategies.mean_reversion import MeanReversionParameters
from core.strategies.momentum import MomentumParameters
from core.strategies.registry import evaluate_strategy_signal

LOGGER = logging.getLogger("crypto_agent.worker")
RUST_BINARY = os.getenv("RISK_ENGINE_PATH", "./target/release/risk-engine")


def _now_ms() -> int:
    return time.time_ns() // 1_000_000


def _settings(store: RuntimeStore) -> RuntimeSettings:
    raw = store.get_setting("runtime_settings")
    return RuntimeSettings.model_validate(raw or {})


def calculate_paper_fill_quantity(
    *,
    notional: Decimal,
    fill_price: Decimal,
    side: str,
    position_quantity: Decimal,
) -> Decimal:
    """Return a fill quantity that can never create a negative spot position."""
    if (
        notional.is_finite() is False
        or fill_price.is_finite() is False
        or notional <= 0
        or fill_price <= 0
    ):
        raise ValueError("notional and fill price must be positive finite decimals")
    quantity = notional / fill_price
    if side == "sell":
        if not position_quantity.is_finite() or position_quantity <= 0:
            raise ValueError("sell requires a positive finite held position")
        quantity = min(quantity, position_quantity)
    elif side != "buy":
        raise ValueError("paper spot side must be buy or sell")
    return quantity


def _event(
    store: RuntimeStore,
    event_type: str,
    payload: dict[str, Any],
    severity: str = "info",
) -> None:
    store.insert_event(
        event_id=uuid4().hex,
        event_type=event_type,
        severity=severity,
        occurred_at_ms=_now_ms(),
        payload=payload,
    )


def _get_or_open_paper_account(store: RuntimeStore, settings: RuntimeSettings) -> PaperLedger:
    ledger = PaperLedger(store)
    if store.paper_account("default") is None:
        canonical = json.dumps(
            settings.model_dump(mode="json"),
            sort_keys=True,
            separators=(",", ":"),
        )
        config_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        ledger.open_account(
            initial_cash_quote=settings.paper_initial_balance,
            quote_currency=settings.quote_currency,
            config_hash=config_hash,
            account_id="default",
        )
        _event(store, "paper_account_opened", {
            "account_id": "default",
            "initial_cash_quote": str(settings.paper_initial_balance),
            "quote_currency": settings.quote_currency,
        })
    return ledger


def _risk_state(
    store: RuntimeStore,
    *,
    equity: Decimal,
    now_ms: int,
) -> tuple[Decimal, Decimal]:
    today = datetime.fromtimestamp(now_ms / 1000, tz=UTC).date().isoformat()
    state = store.get_setting("paper_risk_state")
    if not isinstance(state, dict) or state.get("utc_day") != today:
        state = {
            "utc_day": today,
            "day_start_equity": str(equity),
            "peak_equity": str(equity),
        }
    day_start = Decimal(str(state["day_start_equity"]))
    peak = max(Decimal(str(state["peak_equity"])), equity)
    state["peak_equity"] = str(peak)
    store.put_setting("paper_risk_state", state, now_ms)
    daily_loss = max(Decimal("0"), day_start - equity)
    drawdown = (
        max(Decimal("0"), (peak - equity) / peak)
        if peak > 0 else Decimal("0")
    )
    return daily_loss, drawdown


def build_risk_request(
    *,
    settings: RuntimeSettings,
    signal_action: SignalAction,
    state: Any,
    price: Decimal,
    pool_liquidity: Decimal,
    market_data_age_ms: int,
    daily_loss: Decimal,
    drawdown: Decimal,
    risk_paused: bool,
) -> RiskCheckRequestV2 | None:
    """Calculate a bounded quote notional; a missing capacity produces no request."""
    equity = state.cash_quote + state.position_quantity * price
    if equity <= 0 or price <= 0:
        return None

    current_asset = state.position_quantity * price
    current_total = current_asset
    fee_rate = settings.paper_fee_bps / Decimal("10000")
    gas = settings.paper_gas_per_side

    max_order = min(
        settings.max_order_notional,
        equity * settings.max_order_fraction,
    )
    if signal_action is SignalAction.BUY:
        cash_capacity = (
            max(Decimal("0"), state.cash_quote - gas) / (Decimal("1") + fee_rate)
        )
        exposure_capacity = min(
            settings.max_asset_exposure - current_asset,
            settings.max_total_exposure - current_total,
        )
        notional = min(max_order, cash_capacity, exposure_capacity)
        proposed_asset = current_asset + notional
        proposed_total = current_total + notional
        reduce_only = False
    elif signal_action is SignalAction.SELL:
        notional = min(max_order, current_asset)
        proposed_asset = max(Decimal("0"), current_asset - notional)
        proposed_total = max(Decimal("0"), current_total - notional)
        reduce_only = True
    else:
        return None

    if notional <= 0:
        return None

    limits = RiskEngineLimitsV2(
        max_order_notional=max(float(settings.max_order_notional), 0.000001),
        max_asset_exposure=max(float(settings.max_asset_exposure), 0.000001),
        max_total_exposure=max(float(settings.max_total_exposure), 0.000001),
        max_daily_loss=max(float(settings.max_daily_loss), 0.000001),
        max_drawdown_fraction=float(settings.max_drawdown_fraction),
        min_pool_liquidity=float(settings.min_pool_liquidity),
        max_slippage_bps=float(settings.max_slippage_bps),
        max_market_data_age_ms=settings.max_market_data_age_ms,
        trading_paused=risk_paused,
    )
    intent = RiskEngineIntentV2(
        notional=float(notional),
        current_asset_exposure=float(current_asset),
        proposed_asset_exposure=float(proposed_asset),
        current_total_exposure=float(current_total),
        proposed_total_exposure=float(proposed_total),
        current_daily_loss=float(daily_loss),
        current_drawdown_fraction=float(drawdown),
        pool_liquidity=float(pool_liquidity),
        estimated_slippage_bps=float(settings.paper_slippage_bps),
        market_data_age_ms=market_data_age_ms,
        reduce_only=reduce_only,
    )
    return RiskCheckRequestV2(request_id=uuid4().hex, intent=intent, limits=limits)


async def _process_new_candle(
    *,
    store: RuntimeStore,
    settings: RuntimeSettings,
    ledger: PaperLedger | None,
    snapshot: Any,
    candles: list[Any],
    vault: SecretVault,
) -> None:
    if not candles:
        return
    latest = candles[-1]
    last_id = store.get_setting("worker_last_processed_candle_id")
    if str(latest.candle_id) == last_id:
        return

    now = _now_ms()
    if snapshot.market_data_age_ms > settings.max_market_data_age_ms:
        _event(store, "market_data_rejected", {
            "reason": "stale_block_snapshot",
            "market_data_age_ms": snapshot.market_data_age_ms,
        }, "warning")
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return

    feature_config = OhlcvFeatureConfig(
        fast_window=settings.feature_fast_window,
        slow_window=settings.feature_slow_window,
        momentum_window=settings.feature_momentum_window,
        atr_window=settings.feature_atr_window,
        volatility_window=settings.feature_volatility_window,
        volume_window=settings.feature_volume_window,
    )
    try:
        features = compute_ohlcv_features(
            candles,
            as_of_ms=now,
            config=feature_config,
            max_latest_candle_age_ms=settings.max_latest_candle_age_ms,
        )
    except ValueError as exc:
        _event(store, "feature_window_rejected", {
            "reason": type(exc).__name__,
        }, "warning")
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return

    mark_price = Decimal(snapshot.price_quote_per_base)
    live_service = None
    if settings.trading_mode == "live":
        from core.execution.live_service import LiveTradeService

        live_service = LiveTradeService(store, vault, settings)
        live_base_balance, _live_quote_balance = await live_service.wallet_balances(
            mark_price=mark_price
        )
        has_position = live_base_balance > 0
        state = None
        daily_loss = Decimal("0")
        drawdown = Decimal("0")
    else:
        if ledger is None:
            raise RuntimeError("paper ledger is unavailable in Paper mode")
        state = ledger.replay("default")
        ledger.record_mark("default", price_quote=mark_price, occurred_at_ms=now)
        state = ledger.replay("default")
        equity = state.cash_quote + state.position_quantity * mark_price
        daily_loss, drawdown = _risk_state(store, equity=equity, now_ms=now)
        has_position = state.position_quantity > 0

    strategy_parameters: MomentumParameters | MeanReversionParameters
    if settings.strategy_id == "baseline-momentum":
        strategy_parameters = MomentumParameters(
            momentum_entry_threshold=float(settings.momentum_entry_threshold),
            momentum_exit_threshold=float(settings.momentum_exit_threshold),
            minimum_volume_ratio=float(settings.min_volume_ratio),
            maximum_atr_pct=float(settings.max_atr_pct),
            maximum_realized_volatility=float(settings.max_realized_volatility),
        )
    else:
        strategy_parameters = MeanReversionParameters()
    signal = evaluate_strategy_signal(
        settings.strategy_id,
        features,
        latest,
        parameters=strategy_parameters,
        has_position=has_position,
    )
    _event(store, "signal_generated", {
        "signal_id": str(signal.signal_id),
        "strategy_id": signal.strategy_id,
        "strategy_version": signal.strategy_version,
        "parameters_hash": signal.parameters_hash,
        "feature_snapshot_id": str(signal.feature_snapshot_id),
        "source_observation_id": str(signal.source_observation_id),
        "action": signal.action.value,
        "confidence": signal.confidence,
        "rationale": signal.rationale,
        "candle_id": str(latest.candle_id),
    })

    if signal.action is SignalAction.HOLD:
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return

    if settings.trading_mode == "live":
        if live_service is None:
            raise RuntimeError("live trade service was not initialized")
        result = await live_service.execute_automatic(
            signal_id=str(signal.signal_id),
            side="buy" if signal.action is SignalAction.BUY else "sell",
        )
        _event(store, "live_worker_decision", {
            "signal_id": str(signal.signal_id),
            "status": result.get("status", "unknown"),
            "retryable": bool(result.get("retryable", False)),
            "transaction_hash": result.get("transaction_hash"),
        }, "critical" if result.get("status") in {"submitted", "confirmed"} else "warning")
        if result.get("retryable"):
            return
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return

    if store.get_setting("live_armed") is not False and settings.trading_mode == "paper":
        # Clear an old arm-state when returning to paper; no trade path reads it.
        store.put_setting("live_armed", False, now)

    quote_liquidity = Decimal(snapshot.active_quote_liquidity_estimate)
    risk_paused = store.get_setting("risk_paused") is True
    request = build_risk_request(
        settings=settings,
        signal_action=signal.action,
        state=state,
        price=mark_price,
        pool_liquidity=quote_liquidity,
        market_data_age_ms=snapshot.market_data_age_ms,
        daily_loss=daily_loss,
        drawdown=drawdown,
        risk_paused=risk_paused,
    )
    if request is None:
        _event(store, "paper_order_skipped", {
            "signal_id": str(signal.signal_id),
            "reason": "no_positive_order_capacity",
        }, "warning")
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return

    if ledger is None or state is None:
        raise RuntimeError("paper ledger state is unavailable while processing a Paper order")
    risk_path = Path(os.getenv("RISK_ENGINE_PATH", "./target/release/risk-engine"))
    response = RustRiskEngineClient(risk_path, timeout_seconds=1.5).evaluate(request)
    side = "buy" if signal.action is SignalAction.BUY else "sell"
    risk_sequence = ledger.record_risk_decision(
        "default",
        request=request,
        response=response,
        side=side,
        occurred_at_ms=now,
    )
    if not response.approved:
        _event(store, "paper_order_rejected", {
            "signal_id": str(signal.signal_id),
            "request_id": request.request_id,
            "reason": response.reject_reason.value if response.reject_reason else "unknown",
        }, "warning")
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return

    notional = Decimal(str(request.intent.notional))
    slippage = settings.paper_slippage_bps / Decimal("10000")
    fill_price = mark_price * (
        Decimal("1") + slippage if side == "buy" else Decimal("1") - slippage
    )
    if fill_price <= 0:
        _event(store, "paper_fill_blocked", {"reason": "non_positive_fill_price"}, "critical")
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return
    quantity = calculate_paper_fill_quantity(
        notional=notional,
        fill_price=fill_price,
        side=side,
        position_quantity=state.position_quantity,
    )
    actual_notional = quantity * fill_price
    fee = actual_notional * settings.paper_fee_bps / Decimal("10000")
    gas = settings.paper_gas_per_side
    try:
        ledger.record_fill(
            "default",
            risk_sequence=risk_sequence,
            request_id=request.request_id,
            side=side,
            quantity=format(quantity, "f"),
            price_quote=format(fill_price, "f"),
            fee_quote=format(fee, "f"),
            gas_quote=format(gas, "f"),
            occurred_at_ms=now,
        )
    except Exception:
        LOGGER.exception("paper fill accounting rejected")
        _event(store, "paper_fill_blocked", {
            "request_id": request.request_id,
            "reason": "ledger_invariant_rejected",
        }, "critical")
        store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)
        return
    ledger.record_mark("default", price_quote=mark_price, occurred_at_ms=now + 1)
    _event(store, "paper_fill", {
        "signal_id": str(signal.signal_id),
        "side": side,
        "quantity": format(quantity, "f"),
        "fill_price_quote": format(fill_price, "f"),
        "notional_quote": format(actual_notional, "f"),
        "fee_quote": format(fee, "f"),
        "gas_quote": format(gas, "f"),
        "risk_request_id": request.request_id,
        "risk_sequence": risk_sequence,
    })
    store.put_setting("worker_last_processed_candle_id", str(latest.candle_id), now)


async def worker_cycle(store: RuntimeStore, vault: SecretVault) -> int:
    """Perform one safe poll cycle. Returns the configured next interval in seconds."""
    now = _now_ms()
    store.put_setting("worker_heartbeat_ms", now, now)
    store.put_setting("worker_last_error", None, now)
    settings = _settings(store)

    live_arm_expiry = store.get_setting("live_arm_expires_at_ms")
    if settings.trading_mode == "live" and (
        os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() != "true"
        or store.get_setting("live_armed") is not True
        or type(live_arm_expiry) is not int
        or live_arm_expiry <= now
    ):
        _event(store, "live_execution_blocked", {"reason": "live_server_gate_not_armed"}, "critical")
        return max(30, settings.market_poll_interval_seconds)
    if settings.trading_mode == "live":
        from core.execution.live_service import LiveTradeService

        monitor = LiveTradeService(store, vault, settings)
        await monitor.monitor_live_risk()
        if store.get_setting("risk_paused") is True:
            return max(15, settings.market_poll_interval_seconds)
    if not settings.automation_enabled:
        return 15
    if settings.trading_mode == "live" and store.live_executions(1, unresolved_only=True):
        return max(15, settings.market_poll_interval_seconds)
    if not settings.pool_address or not settings.base_token_address:
        _event(store, "worker_configuration_incomplete", {}, "warning")
        return 30
    if not Path(RUST_BINARY).is_file() or not os.access(RUST_BINARY, os.X_OK):
        _event(store, "risk_engine_unavailable", {}, "critical")
        return 30

    encrypted_rpc = store.get_secret("BASE_RPC_URL")
    rpc_url = vault.decrypt(encrypted_rpc) if encrypted_rpc else "https://mainnet.base.org"

    async with BaseV3RpcProvider(
        pool_address=settings.pool_address,
        base_token_address=settings.base_token_address,
        quote_token_address=settings.quote_token_address,
        rpc_url=rpc_url,
    ) as rpc:
        snapshot = await rpc.fetch_snapshot()
    if snapshot.chain_id != 8453:
        raise RuntimeError("market provider returned a non-Base chain")
    store.save_snapshot(asdict(snapshot))

    async with GeckoTerminalOhlcvAdapter() as historical:
        batch = await historical.fetch_candles(
            settings.pool_address,
            timeframe="minute",
            aggregate=1,
            limit=500,
        )
    if batch.base_token_address.lower() != settings.base_token_address.lower():
        raise RuntimeError("historical data base-token does not match configured market")
    if batch.quote_token_address.lower() != NATIVE_USDC_BASE.lower():
        raise RuntimeError("historical data quote-token is not allowlisted Base USDC")
    store.store_ohlcv_batch(batch)

    if settings.trading_mode == "paper":
        if store.paper_account("default") is None:
            ledger = _get_or_open_paper_account(store, settings)
        else:
            ledger = PaperLedger(store)
    else:
        ledger = None
    candles = store.load_closed_candles(
        chain_id=8453,
        pool_address=settings.pool_address,
        timeframe="minute",
        aggregate=1,
        as_of_ms=_now_ms(),
        limit=500,
    )
    await _process_new_candle(
        store=store,
        settings=settings,
        ledger=ledger,
        snapshot=snapshot,
        candles=candles,
        vault=vault,
    )
    store.put_setting("worker_heartbeat_ms", _now_ms(), _now_ms())
    return settings.market_poll_interval_seconds


async def run_worker(store: RuntimeStore, vault: SecretVault) -> None:
    """Single worker loop with heartbeat, retry and graceful cancellation."""
    LOGGER.info("market and paper worker started")
    while True:
        try:
            delay = await worker_cycle(store, vault)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            LOGGER.exception("worker cycle failed (%s)", type(exc).__name__)
            now = _now_ms()
            store.put_setting("worker_last_error", {
                "type": type(exc).__name__,
                "occurred_at_ms": now,
            }, now)
            _event(store, "worker_error", {
                "error_type": type(exc).__name__,
            }, "warning")
            delay = 30
        await asyncio.sleep(max(5, min(delay, 300)))



def main() -> None:
    """Run the standalone background worker process."""
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    database_url = os.getenv("DATABASE_URL", "sqlite:///./data/crypto_agent.db")
    encryption_key = os.getenv("APP_ENCRYPTION_KEY", "")
    if len(encryption_key) < 32:
        raise RuntimeError("APP_ENCRYPTION_KEY must be configured for the worker process")
    store = RuntimeStore(database_url)
    try:
        vault = SecretVault(encryption_key)
        asyncio.run(run_worker(store, vault))
    finally:
        store.close()


if __name__ == "__main__":
    main()
