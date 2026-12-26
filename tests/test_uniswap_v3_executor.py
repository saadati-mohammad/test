from __future__ import annotations

from decimal import Decimal

import pytest

from core.execution.uniswap_v3 import (
    LiveExecutionError,
    checksum_address,
    decimal_to_raw,
    raw_to_decimal,
)

ADDRESS = "0x0000000000000000000000000000000000000001"


def test_token_decimal_conversion_is_exact() -> None:
    assert decimal_to_raw("1.234567", 6) == 1_234_567
    assert raw_to_decimal(1_234_567, 6) == "1.234567"
    assert decimal_to_raw(Decimal("1.25"), 18) == 1_250_000_000_000_000_000


@pytest.mark.parametrize("value", ["0", "-1", "NaN", "Infinity", "0.0000001"])
def test_invalid_or_unrepresentable_amount_is_rejected(value: str) -> None:
    with pytest.raises(ValueError):
        decimal_to_raw(value, 6)


def test_address_is_normalized_and_zero_address_is_rejected() -> None:
    assert checksum_address(ADDRESS).lower() == ADDRESS
    with pytest.raises(ValueError):
        checksum_address("0x0000000000000000000000000000000000000000")
    with pytest.raises(ValueError):
        checksum_address("not-an-address")


def test_live_executor_is_locked_by_default(monkeypatch) -> None:
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "false")
    from core.execution.uniswap_v3 import UniswapV3BaseExecutor

    with pytest.raises(LiveExecutionError, match="kill switch"):
        UniswapV3BaseExecutor(
            rpc_url="https://rpc.example.invalid",
            private_key="0x" + "1" * 64,
            router_address=ADDRESS,
            quoter_address="0x0000000000000000000000000000000000000002",
            fee_tier=3000,
            slippage_bps=50,
        )
