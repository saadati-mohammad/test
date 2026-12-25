"""Version 1 domain contracts.

Money is transported as canonical decimal strings to avoid binary floating-point
rounding at component boundaries. Floating-point values are restricted to
statistical features and bounded ratios.
"""

from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Address = Annotated[str, Field(pattern=r"^0x[a-fA-F0-9]{40}$")]
DecimalText = Annotated[
    str,
    Field(pattern=r"^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$", max_length=80),
]
SignedDecimalText = Annotated[
    str,
    Field(pattern=r"^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$", max_length=80),
]
NonEmptyString = Annotated[str, Field(min_length=1, max_length=256)]
TimestampMs = Annotated[int, Field(gt=0)]
NonNegativeInt = Annotated[int, Field(ge=0)]
FiniteFloat = Annotated[float, Field(allow_inf_nan=False)]
NonNegativeFloat = Annotated[float, Field(ge=0, allow_inf_nan=False)]
Confidence = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Sha256Hex = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class ContractModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        str_strip_whitespace=True,
        validate_default=True,
    )


class SignalAction(StrEnum):
    BUY = "buy"
    SELL = "sell"
    HOLD = "hold"


class RejectReason(StrEnum):
    INVALID_INPUT = "invalid_input"
    ORDER_NOTIONAL_EXCEEDED = "order_notional_exceeded"
    ASSET_EXPOSURE_EXCEEDED = "asset_exposure_exceeded"
    TOTAL_EXPOSURE_EXCEEDED = "total_exposure_exceeded"
    DAILY_LOSS_EXCEEDED = "daily_loss_exceeded"
    DRAWDOWN_EXCEEDED = "drawdown_exceeded"
    INSUFFICIENT_LIQUIDITY = "insufficient_liquidity"
    SLIPPAGE_EXCEEDED = "slippage_exceeded"
    STALE_MARKET_DATA = "stale_market_data"
    TRADING_PAUSED = "trading_paused"
    RISK_ENGINE_ERROR = "risk_engine_error"


class RiskStatus(StrEnum):
    APPROVED = "approved"
    REJECTED = "rejected"


class ExecutionEventType(StrEnum):
    ORDER_ACCEPTED = "order_accepted"
    ORDER_REJECTED = "order_rejected"
    PARTIALLY_FILLED = "partially_filled"
    FILLED = "filled"
    CANCELLED = "cancelled"


def _decimal(value: str) -> Decimal:
    try:
        parsed = Decimal(value)
    except InvalidOperation as exc:
        raise ValueError("value must be a valid decimal string") from exc
    if not parsed.is_finite():
        raise ValueError("value must be finite")
    return parsed


class MarketObservation(ContractModel):
    schema_version: Literal[1] = 1
    observation_id: UUID
    chain_id: int = Field(gt=0)
    venue_id: NonEmptyString
    pool_address: Address
    base_token_address: Address
    quote_token_address: Address
    base_token_symbol: NonEmptyString | None = None
    quote_token_symbol: NonEmptyString | None = None
    observed_at_ms: TimestampMs
    received_at_ms: TimestampMs
    source_timestamp_ms: TimestampMs | None = None
    pool_created_at_ms: TimestampMs | None = None
    price_quote_per_base: DecimalText
    price_usd: DecimalText | None = None
    volume_24h_quote: DecimalText | None = None
    volume_24h_usd: DecimalText | None = None
    liquidity_quote: DecimalText | None = None
    liquidity_usd: DecimalText | None = None
    source: NonEmptyString
    source_sequence: NonNegativeInt | None = None
    provider_url: str | None = None

    @field_validator("price_quote_per_base")
    @classmethod
    def validate_positive_price(cls, value: str) -> str:
        if _decimal(value) <= 0:
            raise ValueError("price_quote_per_base must be greater than zero")
        return value

    @field_validator(
        "price_usd",
        "volume_24h_quote",
        "volume_24h_usd",
        "liquidity_quote",
        "liquidity_usd",
    )
    @classmethod
    def validate_optional_non_negative_amount(cls, value: str | None) -> str | None:
        if value is not None and _decimal(value) < 0:
            raise ValueError("market amounts must be non-negative")
        return value

    @model_validator(mode="after")
    def validate_observation(self) -> "MarketObservation":
        if self.base_token_address.lower() == self.quote_token_address.lower():
            raise ValueError("base and quote token addresses must be different")
        if self.received_at_ms < self.observed_at_ms:
            raise ValueError("received_at_ms cannot precede observed_at_ms")
        if self.source_timestamp_ms is not None and self.source_timestamp_ms > self.received_at_ms:
            raise ValueError("source_timestamp_ms cannot be later than receipt")
        if self.volume_24h_quote is None and self.volume_24h_usd is None:
            raise ValueError("at least one 24-hour volume measure is required")
        if self.liquidity_quote is None and self.liquidity_usd is None:
            raise ValueError("at least one liquidity measure is required")
        return self


class FeatureSnapshot(ContractModel):
    schema_version: Literal[1] = 1
    snapshot_id: UUID
    observation_id: UUID
    created_at_ms: TimestampMs
    feature_set: NonEmptyString
    feature_version: NonEmptyString
    values: dict[str, FiniteFloat]

    @field_validator("values")
    @classmethod
    def validate_feature_names(cls, values: dict[str, float]) -> dict[str, float]:
        if not values:
            raise ValueError("at least one feature is required")
        if any(not name.strip() for name in values):
            raise ValueError("feature names must not be empty")
        return values


class Signal(ContractModel):
    schema_version: Literal[1] = 1
    signal_id: UUID
    created_at_ms: TimestampMs
    chain_id: int = Field(gt=0)
    asset_address: Address
    action: SignalAction
    confidence: Confidence
    strategy_id: NonEmptyString
    strategy_version: NonEmptyString
    parameters_hash: Sha256Hex
    rationale: NonEmptyString
    source_observation_id: UUID
    feature_snapshot_id: UUID


class Position(ContractModel):
    asset_address: Address
    quantity: DecimalText
    average_entry_price_quote: DecimalText
    market_value_quote: DecimalText


class PortfolioSnapshot(ContractModel):
    schema_version: Literal[1] = 1
    snapshot_id: UUID
    captured_at_ms: TimestampMs
    quote_currency: NonEmptyString
    cash_balance_quote: DecimalText
    total_equity_quote: DecimalText
    daily_pnl_quote: SignedDecimalText
    drawdown_fraction: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
    positions: tuple[Position, ...]

    @model_validator(mode="after")
    def validate_equity(self) -> "PortfolioSnapshot":
        expected = _decimal(self.cash_balance_quote) + sum(
            (_decimal(position.market_value_quote) for position in self.positions),
            start=Decimal("0"),
        )
        if expected != _decimal(self.total_equity_quote):
            raise ValueError("total_equity_quote must equal cash plus marked positions")
        return self


class OrderIntent(ContractModel):
    schema_version: Literal[1] = 1
    intent_id: UUID
    signal_id: UUID
    created_at_ms: TimestampMs
    chain_id: int = Field(gt=0)
    asset_address: Address
    action: Literal["buy", "sell"]
    quote_notional: DecimalText
    proposed_asset_exposure_quote: DecimalText
    proposed_total_exposure_quote: DecimalText
    pool_liquidity_quote: DecimalText
    estimated_slippage_bps: NonNegativeFloat
    market_data_age_ms: NonNegativeInt
    mode: Literal["paper"] = "paper"


class RiskLimits(ContractModel):
    schema_version: Literal[1] = 1
    max_order_notional_quote: DecimalText
    max_asset_exposure_quote: DecimalText
    max_total_exposure_quote: DecimalText
    max_daily_loss_quote: DecimalText
    max_drawdown_fraction: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
    min_pool_liquidity_quote: DecimalText
    max_slippage_bps: NonNegativeFloat
    max_market_data_age_ms: NonNegativeInt
    trading_paused: bool = False


class RiskDecision(ContractModel):
    schema_version: Literal[1] = 1
    decision_id: UUID
    intent_id: UUID
    status: RiskStatus
    reject_reason: RejectReason | None = None
    evaluated_at_ms: TimestampMs

    @model_validator(mode="after")
    def validate_reason(self) -> "RiskDecision":
        if self.status is RiskStatus.APPROVED and self.reject_reason is not None:
            raise ValueError("approved decisions cannot include a reject reason")
        if self.status is RiskStatus.REJECTED and self.reject_reason is None:
            raise ValueError("rejected decisions require a reject reason")
        return self


class ExecutionEvent(ContractModel):
    schema_version: Literal[1] = 1
    event_id: UUID
    order_id: UUID
    intent_id: UUID
    event_type: ExecutionEventType
    occurred_at_ms: TimestampMs
    filled_quantity: DecimalText | None = None
    fill_price_quote: DecimalText | None = None
    fee_quote: DecimalText = "0"
    gas_quote: DecimalText = "0"
    reject_reason: RejectReason | None = None
    paper_mode: Literal[True] = True

    @model_validator(mode="after")
    def validate_event_payload(self) -> "ExecutionEvent":
        is_fill = self.event_type in {
            ExecutionEventType.PARTIALLY_FILLED,
            ExecutionEventType.FILLED,
        }
        if is_fill:
            if self.filled_quantity is None or self.fill_price_quote is None:
                raise ValueError("fill events require filled_quantity and fill_price_quote")
            if _decimal(self.filled_quantity) <= 0 or _decimal(self.fill_price_quote) <= 0:
                raise ValueError("fill quantity and price must be greater than zero")
        elif self.filled_quantity is not None or self.fill_price_quote is not None:
            raise ValueError("non-fill events cannot include fill values")
        if self.event_type is ExecutionEventType.ORDER_REJECTED and self.reject_reason is None:
            raise ValueError("rejected order events require a reject reason")
        return self


# Compact transport types for the existing Python/Rust risk-engine boundary.
# These intentionally mirror the Rust crate fields and are covered by shared fixtures.


class RiskEngineIntentV1(ContractModel):
    notional: NonNegativeFloat
    proposed_asset_exposure: NonNegativeFloat
    estimated_slippage_bps: NonNegativeFloat
    market_data_age_ms: NonNegativeInt


class RiskEngineLimitsV1(ContractModel):
    max_order_notional: NonNegativeFloat
    max_asset_exposure: NonNegativeFloat
    max_slippage_bps: NonNegativeFloat
    max_market_data_age_ms: NonNegativeInt


class RiskCheckRequestV1(ContractModel):
    schema_version: Literal[1] = 1
    request_id: NonEmptyString
    intent: RiskEngineIntentV1
    limits: RiskEngineLimitsV1


class RiskCheckResponseV1(ContractModel):
    schema_version: Literal[1] = 1
    request_id: NonEmptyString
    approved: bool
    reject_reason: RejectReason | None = None
    evaluated_at_ms: TimestampMs

    @model_validator(mode="after")
    def validate_reason(self) -> "RiskCheckResponseV1":
        if self.approved and self.reject_reason is not None:
            raise ValueError("approved response cannot include reject_reason")
        if not self.approved and self.reject_reason is None:
            raise ValueError("rejected response requires reject_reason")
        return self



class RiskEngineIntentV2(ContractModel):
    notional: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    current_asset_exposure: NonNegativeFloat
    proposed_asset_exposure: NonNegativeFloat
    current_total_exposure: NonNegativeFloat
    proposed_total_exposure: NonNegativeFloat
    current_daily_loss: NonNegativeFloat
    current_drawdown_fraction: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
    pool_liquidity: NonNegativeFloat
    estimated_slippage_bps: NonNegativeFloat
    market_data_age_ms: NonNegativeInt
    reduce_only: bool = False

    @model_validator(mode="after")
    def validate_exposure_consistency(self) -> "RiskEngineIntentV2":
        if (
            self.proposed_total_exposure < self.proposed_asset_exposure
            or self.current_total_exposure < self.current_asset_exposure
        ):
            raise ValueError("total exposure cannot be less than per-asset exposure")
        if self.reduce_only and (
            self.proposed_asset_exposure > self.current_asset_exposure
            or self.proposed_total_exposure > self.current_total_exposure
            or (
                self.proposed_asset_exposure == self.current_asset_exposure
                and self.proposed_total_exposure == self.current_total_exposure
            )
        ):
            raise ValueError("reduce_only requires a strictly lower projected exposure")
        return self


class RiskEngineLimitsV2(ContractModel):
    max_order_notional: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    max_asset_exposure: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    max_total_exposure: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    max_daily_loss: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    max_drawdown_fraction: Annotated[float, Field(gt=0, le=1, allow_inf_nan=False)]
    min_pool_liquidity: NonNegativeFloat
    max_slippage_bps: NonNegativeFloat
    max_market_data_age_ms: int = Field(gt=0)
    trading_paused: bool = False


class RiskCheckRequestV2(ContractModel):
    schema_version: Literal[2] = 2
    request_id: NonEmptyString
    intent: RiskEngineIntentV2
    limits: RiskEngineLimitsV2


class RiskCheckResponseV2(ContractModel):
    schema_version: Literal[2] = 2
    request_id: NonEmptyString
    approved: bool
    reject_reason: RejectReason | None = None
    evaluated_at_ms: TimestampMs

    @model_validator(mode="after")
    def validate_reason(self) -> "RiskCheckResponseV2":
        if self.approved and self.reject_reason is not None:
            raise ValueError("approved response cannot include reject_reason")
        if not self.approved and self.reject_reason is None:
            raise ValueError("rejected response requires reject_reason")
        return self


class OhlcvCandle(ContractModel):
    """One immutable, source-timestamped OHLCV bucket in quote-token units."""

    schema_version: Literal[1] = 1
    candle_id: UUID
    chain_id: int = Field(gt=0)
    pool_address: Address
    base_token_address: Address
    quote_token_address: Address
    timeframe: Literal["minute", "hour", "day"]
    aggregate: int = Field(gt=0)
    interval_seconds: int = Field(gt=0)
    bucket_start_ms: TimestampMs
    open_quote_per_base: DecimalText
    high_quote_per_base: DecimalText
    low_quote_per_base: DecimalText
    close_quote_per_base: DecimalText
    volume_quote: DecimalText
    source: NonEmptyString
    fetched_at_ms: TimestampMs

    @model_validator(mode="after")
    def validate_ohlcv_candle(self) -> "OhlcvCandle":
        aggregates = {"minute": {1, 5, 15}, "hour": {1, 4, 12}, "day": {1}}
        seconds = {"minute": 60, "hour": 3600, "day": 86400}
        if self.aggregate not in aggregates[self.timeframe]:
            raise ValueError("aggregate is unsupported for the selected timeframe")
        interval = seconds[self.timeframe] * self.aggregate
        if self.interval_seconds != interval:
            raise ValueError("interval_seconds does not match timeframe and aggregate")
        if self.bucket_start_ms % (interval * 1000) != 0:
            raise ValueError("bucket_start_ms must align to the candle interval")

        prices = [
            _decimal(self.open_quote_per_base),
            _decimal(self.high_quote_per_base),
            _decimal(self.low_quote_per_base),
            _decimal(self.close_quote_per_base),
        ]
        if any(price <= 0 for price in prices):
            raise ValueError("OHLC prices must be greater than zero")
        if prices[1] < max(prices) or prices[2] > min(prices):
            raise ValueError("OHLC high/low envelope is invalid")
        if _decimal(self.volume_quote) < 0:
            raise ValueError("volume_quote cannot be negative")
        if self.base_token_address.lower() == self.quote_token_address.lower():
            raise ValueError("base and quote token addresses must be different")
        return self
