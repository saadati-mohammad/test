"""Validated operator-configurable settings. Secrets are stored separately."""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913"


class RuntimeSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", validate_assignment=True)

    chain_id: Literal[8453] = 8453
    trading_mode: Literal["paper", "live"] = "paper"
    automation_enabled: bool = False
    strategy_id: Literal["baseline-momentum", "range-mean-reversion"] = "baseline-momentum"
    pool_address: str = ""
    base_token_address: str = ""
    quote_token_address: str = BASE_USDC
    router_address: str = ""
    quoter_address: str = ""
    factory_address: str = ""
    uniswap_fee_tier: Literal[100, 500, 3000, 10000] = 3000
    quote_currency: Literal["USDC"] = "USDC"

    paper_initial_balance: Decimal = Field(default=Decimal("10000"), gt=0, max_digits=28)
    paper_fee_bps: Decimal = Field(default=Decimal("30"), ge=0, lt=1000, max_digits=10)
    paper_slippage_bps: Decimal = Field(default=Decimal("50"), ge=0, lt=5000, max_digits=10)
    paper_gas_per_side: Decimal = Field(default=Decimal("0.05"), ge=0, max_digits=28)
    max_order_fraction: Decimal = Field(default=Decimal("0.02"), gt=0, le=1, max_digits=10)
    max_order_notional: Decimal = Field(default=Decimal("100"), gt=0, max_digits=28)
    max_asset_exposure: Decimal = Field(default=Decimal("250"), gt=0, max_digits=28)
    max_total_exposure: Decimal = Field(default=Decimal("500"), gt=0, max_digits=28)
    max_daily_loss: Decimal = Field(default=Decimal("50"), gt=0, max_digits=28)
    max_drawdown_fraction: Decimal = Field(default=Decimal("0.05"), gt=0, le=1, max_digits=10)
    min_pool_liquidity: Decimal = Field(default=Decimal("250000"), ge=0, max_digits=28)
    max_slippage_bps: Decimal = Field(default=Decimal("75"), ge=0, lt=10000, max_digits=10)
    live_max_fee_per_gas_gwei: Decimal = Field(default=Decimal("0"), ge=0, le=100, max_digits=12, decimal_places=9)
    live_max_gas_cost_eth: Decimal = Field(default=Decimal("0"), ge=0, le=1, max_digits=24, decimal_places=18)
    max_market_data_age_ms: int = Field(default=120000, ge=1000, le=600000)
    max_latest_candle_age_ms: int = Field(default=180000, ge=60000, le=900000)
    market_poll_interval_seconds: int = Field(default=60, ge=30, le=300)
    feature_fast_window: int = Field(default=5, ge=2, le=100)
    feature_slow_window: int = Field(default=20, ge=3, le=500)
    feature_momentum_window: int = Field(default=12, ge=2, le=500)
    feature_atr_window: int = Field(default=14, ge=2, le=500)
    feature_volatility_window: int = Field(default=20, ge=2, le=500)
    feature_volume_window: int = Field(default=20, ge=2, le=500)
    min_volume_ratio: Decimal = Field(default=Decimal("1.0"), ge=0, max_digits=10)
    max_atr_pct: Decimal = Field(default=Decimal("0.05"), gt=0, le=1, max_digits=10)
    max_realized_volatility: Decimal = Field(default=Decimal("0.04"), gt=0, le=1, max_digits=10)
    momentum_entry_threshold: Decimal = Field(default=Decimal("0.005"), ge=0, le=1, max_digits=10)
    momentum_exit_threshold: Decimal = Field(default=Decimal("-0.003"), ge=-1, le=0, max_digits=10)

    @field_validator(
        "pool_address", "base_token_address", "quote_token_address",
        "router_address", "quoter_address", "factory_address",
    )
    @classmethod
    def validate_optional_evm_address(cls, value: str) -> str:
        if value == "":
            return value
        if (
            len(value) != 42
            or not value.startswith("0x")
            or any(char not in "0123456789abcdefABCDEF" for char in value[2:])
        ):
            raise ValueError("address must be a valid 20-byte EVM address")
        return value.lower()

    @model_validator(mode="after")
    def validate_strategy_and_market(self) -> RuntimeSettings:
        if self.quote_token_address.lower() != BASE_USDC.lower():
            raise ValueError("MVP quote token is Base USDC; other quote assets are not enabled")
        if self.base_token_address and self.base_token_address.lower() == self.quote_token_address.lower():
            raise ValueError("base and quote token must be different")
        if self.feature_fast_window >= self.feature_slow_window:
            raise ValueError("fast feature window must be smaller than slow window")
        if self.max_order_notional > self.max_total_exposure:
            raise ValueError("max_order_notional cannot exceed max_total_exposure")
        if self.max_asset_exposure > self.max_total_exposure:
            raise ValueError("max_asset_exposure cannot exceed max_total_exposure")
        if self.strategy_id != "baseline-momentum":
            raise ValueError(
                "Runtime settings and Paper execution permit baseline-momentum only; "
                "experimental strategies are available to historical research endpoints"
            )
        if self.automation_enabled and (not self.pool_address or not self.base_token_address):
            raise ValueError("configure a pool and base-token address before enabling automation")
        return self


PUBLIC_SETTINGS_FIELDS = set(RuntimeSettings.model_fields)
SECRET_FIELDS = {"BASE_RPC_URL", "WALLET_PRIVATE_KEY"}
