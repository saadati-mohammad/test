"""Quote, risk-check, exact approval and transaction orchestration for Base V3."""

from __future__ import annotations

import asyncio
import os
import secrets
import time
from dataclasses import asdict, replace
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal, cast

from hexbytes import HexBytes
from web3 import HTTPProvider, Web3
from web3.exceptions import TransactionNotFound

from core.app_settings import RuntimeSettings
from core.contracts.v1 import (
    RiskCheckRequestV2,
    RiskEngineIntentV2,
    RiskEngineLimitsV2,
)
from core.execution.uniswap_v3 import (
    BASE_GAS_PRICE_ORACLE,
    BASE_GAS_PRICE_ORACLE_ABI,
    SwapQuote,
    TransactionResult,
    UniswapV3BaseExecutor,
)
from core.market_data.base_rpc import BaseV3RpcProvider
from core.risk_engine_client import RustRiskEngineClient
from core.runtime_store import RuntimeStore
from core.security import SecretVault

Side = Literal["buy", "sell"]


class LiveTradeServiceError(RuntimeError):
    """Live quote or transaction was blocked."""


class LiveTradeService:
    """All live actions require a separately armed server and an operator context."""

    def __init__(
        self,
        store: RuntimeStore,
        vault: SecretVault,
        settings: RuntimeSettings,
    ) -> None:
        self.store = store
        self.vault = vault
        self.settings = settings

    def _require_armed(
        self, *, automatic: bool = False, require_risk_monitor: bool = True
    ) -> None:
        if os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() != "true":
            raise LiveTradeServiceError("Live execution is locked by the server kill switch")
        expires_at = self.store.get_setting("live_arm_expires_at_ms")
        now = time.time_ns() // 1_000_000
        if self.settings.strategy_id != "baseline-momentum":
            raise LiveTradeServiceError("Experimental strategies are not permitted in Live mode")
        if (
            self.settings.trading_mode != "live"
            or self.store.get_setting("live_armed") is not True
            or type(expires_at) is not int
            or expires_at <= now
        ):
            raise LiveTradeServiceError("Live mode is not armed or its 15-minute arm lease expired")
        if automatic and not self.settings.automation_enabled:
            raise LiveTradeServiceError("Live automation is not enabled")
        if require_risk_monitor:
            heartbeat = self.store.get_setting("live_risk_monitor_heartbeat_ms")
            max_age_ms = max(90_000, self.settings.market_poll_interval_seconds * 2_000)
            if (
                type(heartbeat) is not int
                or heartbeat <= 0
                or now - heartbeat > max_age_ms
            ):
                raise LiveTradeServiceError(
                    "Live risk monitor heartbeat is stale; new transactions are locked"
                )

    def _load_executor(self) -> UniswapV3BaseExecutor:
        encrypted_rpc = self.store.get_secret("BASE_RPC_URL")
        encrypted_key = self.store.get_secret("WALLET_PRIVATE_KEY")
        if not encrypted_rpc or not encrypted_key:
            raise LiveTradeServiceError("Wallet and RPC secrets must be configured")
        if not all((
            self.settings.router_address,
            self.settings.quoter_address,
            self.settings.factory_address,
            self.settings.pool_address,
            self.settings.base_token_address,
            self.settings.quote_token_address,
        )):
            raise LiveTradeServiceError(
                "Factory, Pool, token, Router and Quoter addresses must all be configured"
            )
        if (
            self.settings.live_max_fee_per_gas_gwei <= 0
            or self.settings.live_max_gas_cost_eth <= 0
        ):
            raise LiveTradeServiceError(
                "Owner must configure positive per-gas and total transaction gas caps"
            )
        max_fee_per_gas_wei = int(
            self.settings.live_max_fee_per_gas_gwei * Decimal("1000000000")
        )
        max_total_gas_cost_wei = int(
            self.settings.live_max_gas_cost_eth * Decimal("1000000000000000000")
        )
        rpc_url = self.vault.decrypt(encrypted_rpc)
        private_key = self.vault.decrypt(encrypted_key)
        return UniswapV3BaseExecutor(
            rpc_url=rpc_url,
            private_key=private_key,
            router_address=self.settings.router_address,
            quoter_address=self.settings.quoter_address,
            factory_address=self.settings.factory_address,
            pool_address=self.settings.pool_address,
            base_token_address=self.settings.base_token_address,
            quote_token_address=self.settings.quote_token_address,
            fee_tier=self.settings.uniswap_fee_tier,
            slippage_bps=int(self.settings.max_slippage_bps),
            max_fee_per_gas_wei=max_fee_per_gas_wei,
            max_total_gas_cost_wei=max_total_gas_cost_wei,
            timeout_seconds=12.0,
        )

    async def _snapshot(self, rpc_url: str) -> Any:
        async with BaseV3RpcProvider(
            pool_address=self.settings.pool_address,
            base_token_address=self.settings.base_token_address,
            quote_token_address=self.settings.quote_token_address,
            rpc_url=rpc_url,
        ) as provider:
            return await provider.fetch_snapshot()

    def _pending_key(self, owner: str) -> str:
        return "pending_live_quote:" + owner[:80]

    async def _build_authorization(
        self,
        *,
        side: Side,
        quote: SwapQuote,
        executor: UniswapV3BaseExecutor,
        snapshot: Any,
    ) -> tuple[RiskCheckRequestV2, Any, dict[str, Any]]:
        now = time.time_ns() // 1_000_000
        base_balance, quote_balance = await asyncio.gather(
            asyncio.to_thread(executor.token_balance, self.settings.base_token_address),
            asyncio.to_thread(executor.token_balance, self.settings.quote_token_address),
        )
        base_balance = Decimal(base_balance)
        quote_balance = Decimal(quote_balance)
        if side == "buy" and quote_balance < Decimal(quote.amount_in):
            raise LiveTradeServiceError("Wallet USDC balance is lower than the requested input")
        if side == "sell" and base_balance < Decimal(quote.amount_in):
            raise LiveTradeServiceError("Wallet base-token balance is lower than the requested input")

        price = Decimal(snapshot.price_quote_per_base)
        if abs(int(snapshot.block_number) - int(quote.block_number)) > 2:
            raise LiveTradeServiceError("Quoter and pool snapshot are not from sufficiently close blocks")
        if side == "buy":
            if (
                quote.token_in.lower() != self.settings.quote_token_address.lower()
                or quote.token_out.lower() != self.settings.base_token_address.lower()
            ):
                raise LiveTradeServiceError("Buy quote token routing does not match the configured pool")
            spot_expected_output = Decimal(quote.amount_in) / price
        else:
            if (
                quote.token_in.lower() != self.settings.base_token_address.lower()
                or quote.token_out.lower() != self.settings.quote_token_address.lower()
            ):
                raise LiveTradeServiceError("Sell quote token routing does not match the configured pool")
            spot_expected_output = Decimal(quote.amount_in) * price
        quoted_output = Decimal(quote.expected_amount_out)
        if spot_expected_output <= 0 or quoted_output <= 0:
            raise LiveTradeServiceError("Spot or quoted output is not positive")
        # Absolute deviation is conservative when the Quoter and snapshot land on adjacent blocks.
        estimated_slippage_bps = (
            abs(spot_expected_output - quoted_output)
            / spot_expected_output
            * Decimal("10000")
        )
        current_asset = base_balance * price
        current_total = current_asset
        equity = quote_balance + current_asset
        if equity <= 0:
            raise LiveTradeServiceError("Wallet has no positive marked portfolio value")
        if side == "buy":
            proposed_asset = current_asset + Decimal(quote.expected_amount_out) * price
            notional = Decimal(quote.amount_in)
            reduce_only = False
        else:
            proposed_asset = max(
                Decimal("0"),
                current_asset - Decimal(quote.amount_in) * price,
            )
            notional = Decimal(quote.expected_amount_out)
            reduce_only = True
        proposed_total = proposed_asset

        daily_loss, drawdown = self._update_live_risk_state(
            wallet_address=quote.wallet_address,
            equity=equity,
            now_ms=now,
        )

        order_limit = min(
            self.settings.max_order_notional,
            equity * self.settings.max_order_fraction,
        )
        if notional > order_limit:
            raise LiveTradeServiceError(
                "Requested trade exceeds the configured per-order or equity-fraction limit"
            )

        limits = RiskEngineLimitsV2(
            max_order_notional=max(float(order_limit), 0.000001),
            max_asset_exposure=max(float(self.settings.max_asset_exposure), 0.000001),
            max_total_exposure=max(float(self.settings.max_total_exposure), 0.000001),
            max_daily_loss=max(float(self.settings.max_daily_loss), 0.000001),
            max_drawdown_fraction=float(self.settings.max_drawdown_fraction),
            min_pool_liquidity=float(self.settings.min_pool_liquidity),
            max_slippage_bps=float(self.settings.max_slippage_bps),
            max_market_data_age_ms=self.settings.max_market_data_age_ms,
            trading_paused=self.store.get_setting("risk_paused") is True,
        )
        intent = RiskEngineIntentV2(
            notional=float(notional),
            current_asset_exposure=float(current_asset),
            proposed_asset_exposure=float(proposed_asset),
            current_total_exposure=float(current_total),
            proposed_total_exposure=float(proposed_total),
            current_daily_loss=float(daily_loss),
            current_drawdown_fraction=float(drawdown),
            pool_liquidity=float(Decimal(snapshot.active_quote_liquidity_estimate)),
            estimated_slippage_bps=float(estimated_slippage_bps),
            market_data_age_ms=int(snapshot.market_data_age_ms),
            reduce_only=reduce_only,
        )
        request = RiskCheckRequestV2(request_id=secrets.token_hex(16), intent=intent, limits=limits)
        risk_path = Path(os.getenv("RISK_ENGINE_PATH", "./target/release/risk-engine"))
        response = await asyncio.to_thread(
            RustRiskEngineClient(risk_path, timeout_seconds=1.5).evaluate,
            request,
        )
        context = {
            "wallet_address": quote.wallet_address,
            "base_balance": str(base_balance),
            "quote_balance": str(quote_balance),
            "equity_quote": str(equity),
            "current_asset_exposure": str(current_asset),
            "proposed_asset_exposure": str(proposed_asset),
            "daily_loss_quote": str(daily_loss),
            "drawdown_fraction": str(drawdown),
            "market_data_age_ms": int(snapshot.market_data_age_ms),
            "estimated_slippage_bps": str(estimated_slippage_bps),
            "active_quote_liquidity_estimate": snapshot.active_quote_liquidity_estimate,
            "pool_quote_reserve_proxy": snapshot.quote_reserve_quote,
        }
        return request, response, context


    def _update_live_risk_state(
        self, *, wallet_address: str, equity: Decimal, now_ms: int
    ) -> tuple[Decimal, Decimal]:
        if not equity.is_finite() or equity <= 0:
            raise LiveTradeServiceError("Live wallet equity is not positive and finite")
        utc_day = datetime.fromtimestamp(now_ms / 1000, tz=UTC).date().isoformat()
        risk_key = "live_risk_state:" + wallet_address.lower()
        risk_state = self.store.get_setting(risk_key)
        if not isinstance(risk_state, dict):
            day_start = equity
            peak = equity
        else:
            try:
                prior_peak = Decimal(str(risk_state.get("peak_equity", equity)))
                prior_day_start = Decimal(str(risk_state.get("day_start_equity", equity)))
            except (ArithmeticError, ValueError, TypeError) as exc:
                raise LiveTradeServiceError("Persisted Live risk baseline is invalid") from exc
            if (
                not prior_peak.is_finite()
                or prior_peak <= 0
                or not prior_day_start.is_finite()
                or prior_day_start <= 0
            ):
                raise LiveTradeServiceError("Persisted Live risk baseline is not positive and finite")
            peak = max(prior_peak, equity)
            day_start = equity if risk_state.get("utc_day") != utc_day else prior_day_start
        risk_state = {
            "utc_day": utc_day,
            "day_start_equity": str(day_start),
            "peak_equity": str(peak),
        }
        self.store.put_setting(risk_key, risk_state, now_ms)
        self.store.put_setting("live_risk_monitor_heartbeat_ms", now_ms, now_ms)
        daily_loss = max(Decimal("0"), day_start - equity)
        drawdown = (
            max(Decimal("0"), (peak - equity) / peak)
            if peak > 0 else Decimal("0")
        )
        return daily_loss, drawdown

    async def initialize_live_risk_baseline(self) -> dict[str, str]:
        """Capture the wallet's starting mark-to-market before Live can be used."""
        self._require_armed(require_risk_monitor=False)
        executor = await asyncio.to_thread(self._load_executor)
        try:
            encrypted_rpc = self.store.get_secret("BASE_RPC_URL")
            if not encrypted_rpc:
                raise LiveTradeServiceError("Base RPC secret is missing")
            snapshot = await self._snapshot(self.vault.decrypt(encrypted_rpc))
            if snapshot.market_data_age_ms > min(self.settings.max_market_data_age_ms, 5_000):
                raise LiveTradeServiceError("Base market snapshot is too stale to arm Live risk monitoring")
            base_balance, quote_balance = await asyncio.gather(
                asyncio.to_thread(executor.token_balance, self.settings.base_token_address),
                asyncio.to_thread(executor.token_balance, self.settings.quote_token_address),
            )
            equity = Decimal(quote_balance) + Decimal(base_balance) * Decimal(
                snapshot.price_quote_per_base
            )
            now = time.time_ns() // 1_000_000
            self._update_live_risk_state(
                wallet_address=executor.account.address,
                equity=equity,
                now_ms=now,
            )
            return {
                "wallet_address": executor.account.address,
                "equity_quote": str(equity),
                "market_data_age_ms": str(snapshot.market_data_age_ms),
            }
        finally:
            await asyncio.to_thread(executor.close)

    async def monitor_live_risk(self) -> dict[str, str | bool]:
        """Refresh mark-to-market risk state; invalid market data never refreshes the lease."""
        self._require_armed(require_risk_monitor=False)
        executor = await asyncio.to_thread(self._load_executor)
        try:
            encrypted_rpc = self.store.get_secret("BASE_RPC_URL")
            if not encrypted_rpc:
                raise LiveTradeServiceError("Base RPC secret is missing for Live risk monitoring")
            snapshot = await self._snapshot(self.vault.decrypt(encrypted_rpc))
            freshness_limit = min(self.settings.max_market_data_age_ms, 5_000)
            if snapshot.market_data_age_ms > freshness_limit:
                raise LiveTradeServiceError("Live risk monitor market snapshot is stale")
            if snapshot.chain_id != 8453:
                raise LiveTradeServiceError("Live risk monitor received a non-Base snapshot")
            base_balance, quote_balance = await asyncio.gather(
                asyncio.to_thread(executor.token_balance, self.settings.base_token_address),
                asyncio.to_thread(executor.token_balance, self.settings.quote_token_address),
            )
            base_value = Decimal(base_balance)
            quote_value = Decimal(quote_balance)
            price = Decimal(snapshot.price_quote_per_base)
            if not price.is_finite() or price <= 0:
                raise LiveTradeServiceError("Live risk monitor received an invalid spot price")
            equity = quote_value + base_value * price
            now = time.time_ns() // 1_000_000
            daily_loss, drawdown = self._update_live_risk_state(
                wallet_address=executor.account.address,
                equity=equity,
                now_ms=now,
            )
            breached = (
                daily_loss >= self.settings.max_daily_loss
                or drawdown >= self.settings.max_drawdown_fraction
            )
            if breached and self.store.get_setting("risk_paused") is not True:
                self.store.put_setting("risk_paused", True, now)
                self.store.insert_event(
                    event_id=secrets.token_hex(16),
                    event_type="live_risk_limit_breached",
                    severity="critical",
                    occurred_at_ms=now,
                    payload={
                        "wallet_address": executor.account.address,
                        "equity_quote": str(equity),
                        "daily_loss_quote": str(daily_loss),
                        "drawdown_fraction": str(drawdown),
                        "max_daily_loss_quote": str(self.settings.max_daily_loss),
                        "max_drawdown_fraction": str(self.settings.max_drawdown_fraction),
                        "market_data_age_ms": int(snapshot.market_data_age_ms),
                    },
                )
            self.store.put_setting(
                "live_risk_monitor_last_status",
                {
                    "wallet_address": executor.account.address,
                    "equity_quote": str(equity),
                    "daily_loss_quote": str(daily_loss),
                    "drawdown_fraction": str(drawdown),
                    "market_data_age_ms": int(snapshot.market_data_age_ms),
                    "risk_paused": self.store.get_setting("risk_paused") is True,
                },
                now,
            )
            return {
                "wallet_address": executor.account.address,
                "equity_quote": str(equity),
                "daily_loss_quote": str(daily_loss),
                "drawdown_fraction": str(drawdown),
                "risk_paused": self.store.get_setting("risk_paused") is True,
            }
        finally:
            await asyncio.to_thread(executor.close)

    async def wallet_balances(
        self,
        *,
        automatic: bool = False,
        mark_price: Decimal | None = None,
    ) -> tuple[Decimal, Decimal]:
        self._require_armed(
            automatic=automatic, require_risk_monitor=False
        )
        executor = await asyncio.to_thread(self._load_executor)
        try:
            base_balance, quote_balance = await asyncio.gather(
                asyncio.to_thread(executor.token_balance, self.settings.base_token_address),
                asyncio.to_thread(executor.token_balance, self.settings.quote_token_address),
            )
            base_value = Decimal(base_balance)
            quote_value = Decimal(quote_balance)
            if mark_price is not None:
                if not mark_price.is_finite() or mark_price <= 0:
                    raise LiveTradeServiceError("Live monitor received an invalid spot price")
                self._update_live_risk_state(
                    wallet_address=executor.account.address,
                    equity=quote_value + base_value * mark_price,
                    now_ms=time.time_ns() // 1_000_000,
                )
            return base_value, quote_value
        finally:
            await asyncio.to_thread(executor.close)

    async def create_quote(
        self,
        *,
        owner: str,
        side: Side,
        amount: str,
        signal_id: str | None = None,
        automatic: bool = False,
    ) -> dict[str, Any]:
        self._require_armed(automatic=automatic)
        if not self.settings.pool_address or not self.settings.base_token_address:
            raise LiveTradeServiceError("Pool and token settings are incomplete")
        if not amount or Decimal(amount) <= 0:
            raise ValueError("amount must be positive")
        executor = await asyncio.to_thread(self._load_executor)
        try:
            token_in = (
                self.settings.quote_token_address if side == "buy"
                else self.settings.base_token_address
            )
            token_out = (
                self.settings.base_token_address if side == "buy"
                else self.settings.quote_token_address
            )
            quote = await asyncio.to_thread(
                executor.quote_exact_input,
                token_in=token_in,
                token_out=token_out,
                amount_in=amount,
            )
            encrypted_rpc = self.store.get_secret("BASE_RPC_URL")
            if not encrypted_rpc:
                raise LiveTradeServiceError("Base RPC secret is missing")
            snapshot = await self._snapshot(self.vault.decrypt(encrypted_rpc))
            if snapshot.market_data_age_ms > min(self.settings.max_market_data_age_ms, 5_000):
                raise LiveTradeServiceError("Base market snapshot is too stale for Live execution")
            request, response, context = await self._build_authorization(
                side=side,
                quote=quote,
                executor=executor,
                snapshot=snapshot,
            )
            quote_id = secrets.token_urlsafe(24)
            now = time.time_ns() // 1_000_000
            quote_payload = {
                "quote_id": quote_id,
                "owner": owner,
                "side": side,
                "signal_id": signal_id,
                "quote": asdict(quote),
                "risk_request": request.model_dump(mode="json"),
                "risk_response": response.model_dump(mode="json"),
                "context": context,
                "created_at_ms": now,
                "expires_at_ms": min(now + 45_000, quote.deadline_seconds * 1000),
                "allowance_sufficient": (
                    await asyncio.to_thread(
                        executor.get_allowance, quote.token_in, executor.router_address
                    )
                ) >= quote.amount_in_raw,
            }
            self.store.put_setting(self._pending_key(owner), quote_payload, now)
            self.store.insert_event(
                event_id=secrets.token_hex(16),
                event_type="live_quote_created",
                severity="warning",
                occurred_at_ms=now,
                payload={
                    "quote_id": quote_id,
                    "side": side,
                    "signal_id": signal_id,
                    "risk_approved": response.approved,
                    "wallet_address": quote.wallet_address,
                    "expires_at_ms": quote_payload["expires_at_ms"],
                },
            )
            return {
                "quote_id": quote_id,
                "side": side,
                "wallet_address": quote.wallet_address,
                "amount_in": quote.amount_in,
                "token_in": quote.token_in,
                "expected_amount_out": quote.expected_amount_out,
                "token_out": quote.token_out,
                "minimum_amount_out": quote.minimum_amount_out,
                "slippage_bps": quote.slippage_bps,
                "estimated_slippage_bps": context["estimated_slippage_bps"],
                "fee_tier": quote.fee_tier,
                "block_number": quote.block_number,
                "expires_at_ms": quote_payload["expires_at_ms"],
                "risk_approved": response.approved,
                "risk_reason": (
                    response.reject_reason.value if response.reject_reason else None
                ),
                "allowance_sufficient": quote_payload["allowance_sufficient"],
                "context": context,
            }
        finally:
            await asyncio.to_thread(executor.close)

    def _load_pending(self, owner: str, quote_id: str) -> dict[str, Any]:
        payload = self.store.get_setting(self._pending_key(owner))
        now = time.time_ns() // 1_000_000
        if not isinstance(payload, dict) or payload.get("quote_id") != quote_id:
            raise LiveTradeServiceError("Live quote does not exist for this operator")
        if int(payload.get("expires_at_ms", 0)) <= now:
            raise LiveTradeServiceError("Live quote expired; request a fresh quote")
        if payload.get("risk_response", {}).get("approved") is not True:
            raise LiveTradeServiceError("Rust risk engine did not approve this trade")
        return payload

    @staticmethod
    def _quote_from_payload(payload: dict[str, Any]) -> SwapQuote:
        return SwapQuote(**payload["quote"])

    async def approve_exact(
        self, *, owner: str, quote_id: str
    ) -> dict[str, Any]:
        self._require_armed()
        pending = self._load_pending(owner, quote_id)
        quote = self._quote_from_payload(pending)
        operation_id = f"approval:{quote_id}"
        now = time.time_ns() // 1_000_000
        executor: UniswapV3BaseExecutor | None = None
        claim_acquired = False
        try:
            executor = await asyncio.to_thread(self._load_executor)
            if not self.store.claim_live_execution(
                operation_id=operation_id,
                quote_id=quote_id,
                owner=owner,
                wallet_address=executor.account.address,
                operation="approval",
                created_at_ms=now,
            ):
                raise LiveTradeServiceError(
                    "The wallet or approval operation is already locked; reconcile its existing transaction first"
                )
            claim_acquired = True
            self.store.insert_event(
                event_id=secrets.token_hex(16),
                event_type="live_allowance_intent",
                severity="critical",
                occurred_at_ms=now,
                payload={
                    "quote_id": quote_id,
                    "token": quote.token_in,
                    "spender": executor.router_address,
                    "exact_amount_raw": quote.amount_in_raw,
                },
            )

            def on_signed(tx_hash: str) -> None:
                self._require_armed()
                self.store.update_live_execution(
                    operation_id=operation_id,
                    state="broadcast_pending",
                    transaction_hash=tx_hash,
                    updated_at_ms=time.time_ns() // 1_000_000,
                )

            def on_broadcast(tx_hash: str) -> None:
                submitted_at = time.time_ns() // 1_000_000
                self.store.update_live_execution(
                    operation_id=operation_id,
                    state="submitted",
                    transaction_hash=tx_hash,
                    updated_at_ms=submitted_at,
                )
                self.store.insert_event(
                    event_id=secrets.token_hex(16),
                    event_type="live_allowance_submitted",
                    severity="critical",
                    occurred_at_ms=submitted_at,
                    payload={"quote_id": quote_id, "transaction_hash": tx_hash},
                )

            result = await asyncio.to_thread(
                executor.approve_exact,
                quote,
                on_broadcast=on_broadcast,
                on_signed=on_signed,
            )
            tx_hash = result.transaction_hash if result else None
            self.store.insert_event(
                event_id=secrets.token_hex(16),
                event_type="live_allowance_included" if result else "live_allowance_already_sufficient",
                severity="critical" if result else "warning",
                occurred_at_ms=time.time_ns() // 1_000_000,
                payload={
                    "quote_id": quote_id,
                    "token": quote.token_in,
                    "spender": executor.router_address,
                    "approved_raw_amount": quote.amount_in_raw,
                    "transaction_hash": tx_hash,
                    "gas_used": result.gas_used if result else None,
                    "effective_gas_price_wei": result.effective_gas_price_wei if result else None,
                    "l1_fee_wei": result.l1_fee_wei if result else None,
                    "operator_fee_wei": result.operator_fee_wei if result else None,
                },
            )
            if result is None:
                self.store.update_live_execution(
                    operation_id=operation_id,
                    state="already_sufficient",
                    transaction_hash=None,
                    updated_at_ms=time.time_ns() // 1_000_000,
                )
            pending["allowance_sufficient"] = result is None
            pending["approval_transaction_hash"] = tx_hash
            self.store.put_setting(self._pending_key(owner), pending, now)
            return {
                "approved": result is None,
                "submitted": result is not None,
                "awaiting_finality": result is not None,
                "transaction_hash": tx_hash,
                "gas_used": result.gas_used if result else None,
                "effective_gas_price_wei": result.effective_gas_price_wei if result else None,
                "l1_fee_wei": result.l1_fee_wei if result else None,
                "operator_fee_wei": result.operator_fee_wei if result else None,
                "already_sufficient": result is None,
                "exact_amount": quote.amount_in,
            }
        except Exception:
            if claim_acquired:
                try:
                    claim = self.store.live_execution(operation_id)
                    if claim is not None and claim["state"] == "claimed":
                        self.store.update_live_execution(
                            operation_id=operation_id,
                            state="aborted",
                            transaction_hash=None,
                            updated_at_ms=time.time_ns() // 1_000_000,
                        )
                except Exception:
                    # An unavailable store must keep the operation locked, never make it replayable.
                    pass
            raise
        finally:
            if executor is not None:
                await asyncio.to_thread(executor.close)

    async def execute_quote(
        self,
        *,
        owner: str,
        quote_id: str,
        confirmation: str,
        signal_id: str | None = None,
        automatic: bool = False,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        self._require_armed(automatic=automatic)
        if not automatic and confirmation != "EXECUTE REAL SWAP":
            raise LiveTradeServiceError("Exact live transaction confirmation is required")
        pending = self._load_pending(owner, quote_id)
        quote = self._quote_from_payload(pending)
        operation_id = idempotency_key or f"swap:{quote_id}"
        previous = self.store.latest_events(500)
        existing_claim = self.store.live_execution(operation_id)
        if existing_claim is None:
            for event in previous:
                payload = event["payload"]
                if payload.get("quote_id") == quote_id and event["event_type"] in {
                    "live_transaction_intent", "live_transaction_submitted",
                    "live_transaction_confirmed",
                }:
                    raise LiveTradeServiceError(
                        "A legacy transaction attempt exists for this quote; inspect chain status before retrying"
                    )
        executor = await asyncio.to_thread(self._load_executor)
        claim_acquired = False
        try:
            fresh = await asyncio.to_thread(
                executor.quote_exact_input,
                token_in=quote.token_in,
                token_out=quote.token_out,
                amount_in=quote.amount_in,
            )
            if fresh.amount_out_raw < quote.minimum_amount_out_raw:
                raise LiveTradeServiceError("Current quote moved beyond the approved minimum output")
            fresh = replace(
                fresh,
                minimum_amount_out_raw=quote.minimum_amount_out_raw,
                minimum_amount_out=quote.minimum_amount_out,
            )
            encrypted_rpc = self.store.get_secret("BASE_RPC_URL")
            if not encrypted_rpc:
                raise LiveTradeServiceError("Base RPC secret is missing")
            snapshot = await self._snapshot(self.vault.decrypt(encrypted_rpc))
            if snapshot.market_data_age_ms > min(self.settings.max_market_data_age_ms, 5_000):
                raise LiveTradeServiceError("Base market snapshot is too stale for Live execution")
            request, response, _context = await self._build_authorization(
                side=pending["side"],
                quote=fresh,
                executor=executor,
                snapshot=snapshot,
            )
            if not response.approved:
                raise LiveTradeServiceError(
                    "Rust risk gate rejected the fresh transaction: "
                    + (response.reject_reason.value if response.reject_reason else "unknown")
                )
            if await asyncio.to_thread(
                executor.get_allowance, fresh.token_in, executor.router_address
            ) < fresh.amount_in_raw:
                raise LiveTradeServiceError("Exact token approval is still required")

            now = time.time_ns() // 1_000_000
            if not self.store.claim_live_execution(
                operation_id=operation_id,
                quote_id=quote_id,
                owner=owner,
                wallet_address=fresh.wallet_address,
                operation="signal" if idempotency_key else "swap",
                created_at_ms=now,
            ):
                raise LiveTradeServiceError(
                    "The wallet or transaction operation is already locked; reconcile it before retrying"
                )
            claim_acquired = True
            intent_id = secrets.token_hex(16)
            self.store.insert_event(
                event_id=intent_id,
                event_type="live_transaction_intent",
                severity="critical",
                occurred_at_ms=now,
                payload={
                    "quote_id": quote_id,
                    "signal_id": signal_id or pending.get("signal_id"),
                    "side": pending["side"],
                    "wallet_address": fresh.wallet_address,
                    "risk_request_id": request.request_id,
                    "risk_approved": response.approved,
                    "notional": request.intent.notional,
                },
            )

            def on_signed(tx_hash: str) -> None:
                self._require_armed(automatic=automatic)
                self.store.update_live_execution(
                    operation_id=operation_id,
                    state="broadcast_pending",
                    transaction_hash=tx_hash,
                    updated_at_ms=time.time_ns() // 1_000_000,
                )

            def on_broadcast(tx_hash: str) -> None:
                submitted_at = time.time_ns() // 1_000_000
                self.store.update_live_execution(
                    operation_id=operation_id,
                    state="submitted",
                    transaction_hash=tx_hash,
                    updated_at_ms=submitted_at,
                )
                self.store.insert_event(
                    event_id=secrets.token_hex(16),
                    event_type="live_transaction_submitted",
                    severity="critical",
                    occurred_at_ms=submitted_at,
                    payload={
                        "quote_id": quote_id,
                        "signal_id": signal_id or pending.get("signal_id"),
                        "transaction_hash": tx_hash,
                        "wallet_address": fresh.wallet_address,
                        "risk_request_id": request.request_id,
                    },
                )

            result: TransactionResult = await asyncio.to_thread(
                executor.execute_swap,
                fresh,
                on_broadcast=on_broadcast,
                on_signed=on_signed,
            )
            confirmed_at = time.time_ns() // 1_000_000
            self.store.insert_event(
                event_id=secrets.token_hex(16),
                event_type="live_transaction_included",
                severity="critical",
                occurred_at_ms=confirmed_at,
                payload={
                    "quote_id": quote_id,
                    "signal_id": signal_id or pending.get("signal_id"),
                    "transaction_hash": result.transaction_hash,
                    "block_number": result.block_number,
                    "gas_used": result.gas_used,
                    "effective_gas_price_wei": result.effective_gas_price_wei,
                    "l1_fee_wei": result.l1_fee_wei,
                    "operator_fee_wei": result.operator_fee_wei,
                    "status": result.status,
                },
            )
            self.store.put_setting(self._pending_key(owner), None, confirmed_at)
            return {
                "submitted": True,
                "awaiting_finality": True,
                "transaction_hash": result.transaction_hash,
                "block_number": result.block_number,
                "gas_used": result.gas_used,
                "effective_gas_price_wei": result.effective_gas_price_wei,
                "l1_fee_wei": result.l1_fee_wei,
                "operator_fee_wei": result.operator_fee_wei,
            }
        except Exception:
            if claim_acquired:
                try:
                    claim = self.store.live_execution(operation_id)
                    if claim is not None and claim["state"] == "claimed":
                        self.store.update_live_execution(
                            operation_id=operation_id,
                            state="aborted",
                            transaction_hash=None,
                            updated_at_ms=time.time_ns() // 1_000_000,
                        )
                except Exception:
                    # If the store is unavailable, keep the operation locked from replay.
                    pass
            raise
        finally:
            await asyncio.to_thread(executor.close)

    @staticmethod
    def _read_transaction_status(rpc_url: str, transaction_hash: str) -> dict[str, Any]:
        web3 = Web3(HTTPProvider(rpc_url, request_kwargs={"timeout": 12}))
        if not web3.is_connected() or int(web3.eth.chain_id) != 8453:
            raise LiveTradeServiceError("Reconciliation RPC is not connected to Base mainnet")
        try:
            receipt = web3.eth.get_transaction_receipt(HexBytes(transaction_hash))
        except TransactionNotFound:
            try:
                web3.eth.get_transaction(HexBytes(transaction_hash))
            except TransactionNotFound:
                return {"status": "not_seen_unresolved"}
            return {"status": "pending"}
        block_number = int(receipt["blockNumber"])
        receipt_block_hash = bytes(receipt["blockHash"])
        head_number = int(web3.eth.block_number)
        try:
            safe_block_number = int(web3.eth.get_block("safe")["number"])
            finalized_block_number = int(web3.eth.get_block("finalized")["number"])
            canonical_block_hash = bytes(web3.eth.get_block(block_number)["hash"])
        except Exception as exc:
            # Base finality tags are mandatory for Live settlement; never fall back to block counts.
            raise LiveTradeServiceError(
                "Base RPC does not expose safe/finalized block state; wallet remains locked"
            ) from exc
        confirmations = max(0, head_number - block_number + 1)
        safe_confirmations = max(0, safe_block_number - block_number + 1)
        finalized_confirmations = max(0, finalized_block_number - block_number + 1)
        if canonical_block_hash != receipt_block_hash:
            return {
                "status": "reorg_detected_unresolved",
                "block_number": block_number,
                "confirmations": confirmations,
                "safe_block_number": safe_block_number,
                "finalized_block_number": finalized_block_number,
            }
        if block_number > finalized_block_number:
            return {
                "status": "included_pending_finality",
                "block_number": block_number,
                "confirmations": confirmations,
                "safe_confirmations": safe_confirmations,
                "safe_block_number": safe_block_number,
                "finalized_confirmations": finalized_confirmations,
                "finalized_block_number": finalized_block_number,
            }
        receipt_status = int(receipt["status"])
        gas_used = int(receipt["gasUsed"])
        raw_l1_fee = cast(Any, receipt).get("l1Fee")
        if raw_l1_fee is None:
            raise LiveTradeServiceError("Base receipt does not expose its L1 data fee")
        if isinstance(raw_l1_fee, str):
            l1_fee = int(raw_l1_fee, 16) if raw_l1_fee.startswith("0x") else int(raw_l1_fee)
        elif isinstance(raw_l1_fee, (bytes, bytearray)):
            l1_fee = int.from_bytes(raw_l1_fee, "big")
        else:
            l1_fee = int(cast(Any, raw_l1_fee))
        oracle = web3.eth.contract(
            address=Web3.to_checksum_address(BASE_GAS_PRICE_ORACLE),
            abi=BASE_GAS_PRICE_ORACLE_ABI,
        )
        operator_fee = int(
            oracle.functions.getOperatorFee(gas_used).call(
                block_identifier=block_number
            )
        )
        return {
            "status": "confirmed" if receipt_status == 1 else "reverted",
            "block_number": block_number,
            "confirmations": confirmations,
            "safe_confirmations": safe_confirmations,
            "safe_block_number": safe_block_number,
            "finalized_confirmations": finalized_confirmations,
            "finalized_block_number": finalized_block_number,
            "finality_policy": "base_finalized_block_tag",
            "gas_used": gas_used,
            "effective_gas_price_wei": int(receipt.get("effectiveGasPrice", 0)),
            "l1_fee_wei": l1_fee,
            "operator_fee_wei": operator_fee,
        }

    @staticmethod
    def _read_token_allowance(
        rpc_url: str,
        token_address: str,
        wallet_address: str,
        spender_address: str,
    ) -> int:
        web3 = Web3(HTTPProvider(rpc_url, request_kwargs={"timeout": 12}))
        try:
            if not web3.is_connected() or int(web3.eth.chain_id) != 8453:
                raise LiveTradeServiceError("Allowance RPC is not connected to Base mainnet")
            contract = web3.eth.contract(
                address=Web3.to_checksum_address(token_address),
                abi=[{
                    "type": "function",
                    "name": "allowance",
                    "stateMutability": "view",
                    "inputs": [
                        {"name": "owner", "type": "address"},
                        {"name": "spender", "type": "address"},
                    ],
                    "outputs": [{"name": "", "type": "uint256"}],
                }],
            )
            return int(contract.functions.allowance(
                Web3.to_checksum_address(wallet_address),
                Web3.to_checksum_address(spender_address),
            ).call())
        finally:
            provider = getattr(web3, "provider", None)
            disconnect = getattr(provider, "disconnect", None)
            if callable(disconnect):
                disconnect()

    async def reconcile_operation(
        self, *, operation_id: str, owner: str
    ) -> dict[str, Any]:
        """Inspect a persisted hash; never rebroadcast and never unlock an unseen hash."""
        if not operation_id or len(operation_id) > 256:
            raise ValueError("operation_id is invalid")
        claim = self.store.live_execution(operation_id)
        if claim is None:
            raise LiveTradeServiceError("Live operation was not found")
        if claim["owner"] not in {owner, "worker"}:
            raise LiveTradeServiceError("Live operation does not belong to this operator")
        state = str(claim["state"])
        terminal = {"confirmed", "reverted", "already_sufficient", "aborted"}
        if state in terminal:
            return {"operation_id": operation_id, "status": state, "retryable": state == "aborted"}
        transaction_hash = claim.get("transaction_hash")
        now = time.time_ns() // 1_000_000
        if state == "claimed" and not transaction_hash:
            if now - int(claim["updated_at_ms"]) >= 120_000:
                self.store.update_live_execution(
                    operation_id=operation_id,
                    state="aborted",
                    transaction_hash=None,
                    updated_at_ms=now,
                )
                self.store.insert_event(
                    event_id=secrets.token_hex(16),
                    event_type="live_operation_aborted_before_signing",
                    severity="warning",
                    occurred_at_ms=now,
                    payload={"operation_id": operation_id, "quote_id": claim["quote_id"]},
                )
                return {"operation_id": operation_id, "status": "aborted", "retryable": True}
            return {"operation_id": operation_id, "status": "awaiting_signer", "retryable": False}
        if not transaction_hash:
            return {"operation_id": operation_id, "status": "manual_review_required", "retryable": False}
        encrypted_rpc = self.store.get_secret("BASE_RPC_URL")
        if not encrypted_rpc:
            raise LiveTradeServiceError("Base RPC secret is missing for reconciliation")
        rpc_url = self.vault.decrypt(encrypted_rpc)
        chain_status = await asyncio.to_thread(
            self._read_transaction_status, rpc_url, str(transaction_hash)
        )
        result_status = chain_status["status"]
        if result_status in {"confirmed", "reverted"}:
            self.store.update_live_execution(
                operation_id=operation_id,
                state=str(result_status),
                transaction_hash=str(transaction_hash),
                updated_at_ms=time.time_ns() // 1_000_000,
            )
            if claim["operation"] == "approval" and result_status == "confirmed":
                pending = self.store.get_setting(self._pending_key(str(claim["owner"])))
                if (
                    isinstance(pending, dict)
                    and pending.get("quote_id") == claim["quote_id"]
                    and pending.get("quote", {}).get("token_in")
                    and self.settings.router_address
                ):
                    allowance = await asyncio.to_thread(
                        self._read_token_allowance,
                        rpc_url,
                        str(pending["quote"]["token_in"]),
                        str(claim["wallet_address"]),
                        self.settings.router_address,
                    )
                    sufficient = allowance >= int(pending["quote"]["amount_in_raw"])
                    pending["allowance_sufficient"] = sufficient
                    pending["approval_transaction_hash"] = transaction_hash
                    pending["approval_confirmations"] = chain_status["confirmations"]
                    self.store.put_setting(
                        self._pending_key(str(claim["owner"])),
                        pending,
                        time.time_ns() // 1_000_000,
                    )
                    chain_status["allowance_sufficient"] = sufficient
            self.store.insert_event(
                event_id=secrets.token_hex(16),
                event_type="live_transaction_reconciled",
                severity="critical",
                occurred_at_ms=time.time_ns() // 1_000_000,
                payload={
                    "operation_id": operation_id,
                    "quote_id": claim["quote_id"],
                    "transaction_hash": transaction_hash,
                    **chain_status,
                },
            )
        return {
            "operation_id": operation_id,
            "transaction_hash": transaction_hash,
            "retryable": False,
            **chain_status,
        }

    async def execute_automatic(
        self, *, signal_id: str, side: Side
    ) -> dict[str, Any]:
        """One risk-checked worker order; keeps an operator-actionable quote stable."""
        self._require_armed(automatic=True)
        operation_id = f"signal:{signal_id}"
        existing = self.store.live_execution(operation_id)
        if existing is not None and existing["state"] != "aborted":
            return {"status": "intent_unresolved_or_submitted", "retryable": False}
        if existing is None:
            for event in self.store.latest_events(500):
                payload = event["payload"]
                if (
                    payload.get("signal_id") == signal_id
                    and event["event_type"] in {
                        "live_transaction_intent", "live_transaction_submitted",
                        "live_transaction_confirmed",
                    }
                ):
                    return {"status": "intent_unresolved_or_submitted", "retryable": False}

        now = time.time_ns() // 1_000_000
        pending = self.store.get_setting(self._pending_key("worker"))
        reusable = (
            isinstance(pending, dict)
            and pending.get("signal_id") == signal_id
            and pending.get("side") == side
            and int(pending.get("expires_at_ms", 0)) > now
        )
        if isinstance(pending, dict) and reusable:
            quote_id = str(pending["quote_id"])
            risk_approved = pending.get("risk_response", {}).get("approved") is True
            allowance_sufficient = pending.get("allowance_sufficient") is True
            if not risk_approved:
                return {"status": "risk_rejected", "retryable": False, "quote_id": quote_id}
            if not allowance_sufficient:
                return {"status": "allowance_required", "retryable": True, "quote_id": quote_id}
        else:
            executor = await asyncio.to_thread(self._load_executor)
            try:
                encrypted_rpc = self.store.get_secret("BASE_RPC_URL")
                if not encrypted_rpc:
                    raise LiveTradeServiceError("Base RPC secret is missing")
                snapshot = await self._snapshot(self.vault.decrypt(encrypted_rpc))
                if snapshot.market_data_age_ms > min(self.settings.max_market_data_age_ms, 5_000):
                    raise LiveTradeServiceError("Base market snapshot is too stale for Live execution")
                base_balance, quote_balance = await asyncio.gather(
                    asyncio.to_thread(executor.token_balance, self.settings.base_token_address),
                    asyncio.to_thread(executor.token_balance, self.settings.quote_token_address),
                )
                price = Decimal(snapshot.price_quote_per_base)
                if price <= 0:
                    raise LiveTradeServiceError("Base spot price must be positive")
                equity = Decimal(quote_balance) + Decimal(base_balance) * price
                if side == "buy":
                    amount = min(
                        self.settings.max_order_notional,
                        equity * self.settings.max_order_fraction,
                        Decimal(quote_balance),
                    )
                else:
                    amount = min(
                        Decimal(base_balance),
                        self.settings.max_order_notional / price,
                        equity * self.settings.max_order_fraction / price,
                    )
                if amount <= 0:
                    return {"status": "no_capacity", "retryable": False}
            finally:
                await asyncio.to_thread(executor.close)

            created = await self.create_quote(
                owner="worker",
                side=side,
                amount=format(amount, "f"),
                signal_id=signal_id,
                automatic=True,
            )
            quote_id = str(created["quote_id"])
            if not created["risk_approved"]:
                return {"status": "risk_rejected", "retryable": False, "quote_id": quote_id}
            if not created["allowance_sufficient"]:
                return {"status": "allowance_required", "retryable": True, "quote_id": quote_id}

        result = await self.execute_quote(
            owner="worker",
            quote_id=quote_id,
            confirmation="",
            signal_id=signal_id,
            automatic=True,
            idempotency_key=operation_id,
        )
        return {"status": "submitted", "retryable": False, **result}
