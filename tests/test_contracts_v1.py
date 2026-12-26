import json
import math
from pathlib import Path
from uuid import UUID

import pytest
from pydantic import ValidationError

from core.contracts.v1 import (
    ExecutionEvent,
    ExecutionEventType,
    FeatureSnapshot,
    MarketObservation,
    PortfolioSnapshot,
    RejectReason,
    RiskCheckRequestV1,
    RiskCheckResponseV1,
    RiskDecision,
    RiskStatus,
)

FIXTURES = Path(__file__).parents[1] / "contracts" / "v1" / "fixtures"
ADDRESS_A = "0x0000000000000000000000000000000000000001"
ADDRESS_B = "0x0000000000000000000000000000000000000002"
UUID_A = UUID("00000000-0000-4000-8000-000000000001")
UUID_B = UUID("00000000-0000-4000-8000-000000000002")


def market_observation_payload() -> dict[str, object]:
    return {
        "observation_id": str(UUID_A),
        "chain_id": 8453,
        "venue_id": "fixture-dex",
        "pool_address": ADDRESS_A,
        "base_token_address": ADDRESS_A,
        "quote_token_address": ADDRESS_B,
        "observed_at_ms": 200,
        "received_at_ms": 205,
        "price_quote_per_base": "1.25",
        "volume_24h_quote": "1000.00",
        "liquidity_quote": "50000.00",
        "source": "fixture",
    }


def test_shared_risk_request_fixture_validates() -> None:
    raw = (FIXTURES / "risk-check-request.json").read_text(encoding="utf-8")
    request = RiskCheckRequestV1.model_validate_json(raw)

    assert request.schema_version == 1
    assert request.request_id == "risk-check-fixture-001"
    assert request.intent.market_data_age_ms == 3000
    assert request.limits.max_order_notional == 100.0


def test_shared_risk_response_fixture_validates() -> None:
    raw = (FIXTURES / "risk-check-response.json").read_text(encoding="utf-8")
    response = RiskCheckResponseV1.model_validate_json(raw)

    assert response.approved is False
    assert response.reject_reason is RejectReason.STALE_MARKET_DATA


def test_risk_check_contract_rejects_unknown_version() -> None:
    raw = (FIXTURES / "risk-check-request.json").read_text(encoding="utf-8")
    with pytest.raises(ValidationError):
        RiskCheckRequestV1.model_validate_json(
            raw.replace('"schema_version": 1', '"schema_version": 2')
        )


def test_contract_models_reject_unknown_fields() -> None:
    with pytest.raises(ValidationError):
        RiskCheckRequestV1.model_validate(
            {
                "schema_version": 1,
                "request_id": "extra-field",
                "intent": {
                    "notional": 10.0,
                    "proposed_asset_exposure": 10.0,
                    "estimated_slippage_bps": 1.0,
                    "market_data_age_ms": 1,
                    "unreviewed_flag": True,
                },
                "limits": {
                    "max_order_notional": 100.0,
                    "max_asset_exposure": 200.0,
                    "max_slippage_bps": 20.0,
                    "max_market_data_age_ms": 1000,
                },
            }
        )


def test_market_observation_accepts_valid_base_observation() -> None:
    observation = MarketObservation.model_validate(market_observation_payload())
    assert observation.chain_id == 8453
    assert observation.price_quote_per_base == "1.25"


def test_market_observation_rejects_invalid_time_and_same_token_pair() -> None:
    payload = market_observation_payload()
    payload["received_at_ms"] = 199
    with pytest.raises(ValidationError):
        MarketObservation.model_validate(payload)

    payload = market_observation_payload()
    payload["quote_token_address"] = ADDRESS_A
    with pytest.raises(ValidationError):
        MarketObservation.model_validate(payload)


def test_feature_snapshot_rejects_non_finite_values() -> None:
    with pytest.raises(ValidationError):
        FeatureSnapshot(
            snapshot_id=UUID_A,
            observation_id=UUID_B,
            created_at_ms=1000,
            feature_set="momentum-v1",
            feature_version="1.0.0",
            values={"return_1m": math.nan},
        )


def test_portfolio_snapshot_reconciles_equity() -> None:
    snapshot = PortfolioSnapshot(
        snapshot_id=UUID_A,
        captured_at_ms=1000,
        quote_currency="USD",
        cash_balance_quote="780.00",
        total_equity_quote="1000.00",
        daily_pnl_quote="-3.25",
        drawdown_fraction=0.01,
        positions=[
            {
                "asset_address": ADDRESS_A,
                "quantity": "2",
                "average_entry_price_quote": "100",
                "market_value_quote": "220.00",
            }
        ],
    )
    assert snapshot.total_equity_quote == "1000.00"


def test_portfolio_snapshot_rejects_unreconciled_equity() -> None:
    with pytest.raises(ValidationError):
        PortfolioSnapshot(
            snapshot_id=UUID_A,
            captured_at_ms=1000,
            quote_currency="USD",
            cash_balance_quote="780.00",
            total_equity_quote="999.00",
            daily_pnl_quote="0",
            drawdown_fraction=0,
            positions=[
                {
                    "asset_address": ADDRESS_A,
                    "quantity": "2",
                    "average_entry_price_quote": "100",
                    "market_value_quote": "220.00",
                }
            ],
        )


def test_risk_decision_requires_consistent_rejection_reason() -> None:
    common = {
        "decision_id": UUID_A,
        "intent_id": UUID_B,
        "evaluated_at_ms": 1000,
    }
    approved = RiskDecision(status=RiskStatus.APPROVED, **common)
    assert approved.reject_reason is None

    with pytest.raises(ValidationError):
        RiskDecision(status=RiskStatus.REJECTED, **common)


def test_execution_fill_requires_positive_quantity_and_price() -> None:
    payload = {
        "event_id": UUID_A,
        "order_id": UUID_A,
        "intent_id": UUID_B,
        "event_type": ExecutionEventType.FILLED,
        "occurred_at_ms": 1000,
        "filled_quantity": "0",
        "fill_price_quote": "1.25",
    }
    with pytest.raises(ValidationError):
        ExecutionEvent.model_validate(payload)


def test_execution_events_cannot_disable_paper_mode() -> None:
    with pytest.raises(ValidationError):
        ExecutionEvent(
            event_id=UUID_A,
            order_id=UUID_A,
            intent_id=UUID_B,
            event_type=ExecutionEventType.ORDER_ACCEPTED,
            occurred_at_ms=1000,
            paper_mode=False,
        )


def test_shared_contract_fixtures_are_valid_json_objects() -> None:
    for fixture in FIXTURES.glob("*.json"):
        assert isinstance(json.loads(fixture.read_text(encoding="utf-8")), dict)
