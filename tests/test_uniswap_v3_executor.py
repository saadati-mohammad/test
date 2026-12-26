from __future__ import annotations

from decimal import Decimal
from types import SimpleNamespace

import pytest

from core.execution.uniswap_v3 import (
    LiveExecutionError,
    UniswapV3BaseExecutor,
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
    with pytest.raises(LiveExecutionError, match="kill switch"):
        UniswapV3BaseExecutor(
            rpc_url="https://rpc.example.invalid",
            private_key="0x" + "1" * 64,
            router_address=ADDRESS,
            quoter_address="0x0000000000000000000000000000000000000002",
            fee_tier=3000,
            slippage_bps=50,
        )



class _FakeHash:
    def hex(self) -> str:
        return "0x" + "11" * 32


class _FakeSigned:
    raw_transaction = b"unit-test-raw-transaction"


class _FakeAccount:
    address = ADDRESS

    def sign_transaction(self, transaction):
        return _FakeSigned()


class _FakeFunction:
    def estimate_gas(self, transaction) -> int:
        return 21_000

    def build_transaction(self, transaction) -> dict[str, int]:
        return {"gas": transaction["gas"], "nonce": transaction["nonce"]}


class _FakeEth:
    def __init__(self, events: list[str]) -> None:
        self.events = events
        self.broadcast_count = 0

    def get_transaction_count(self, address: str, block: str) -> int:
        return 7

    def get_balance(self, address: str) -> int:
        return 10**18

    def send_raw_transaction(self, raw_transaction: bytes) -> _FakeHash:
        self.broadcast_count += 1
        self.events.append("rpc_broadcast")
        return _FakeHash()

    def wait_for_transaction_receipt(self, tx_hash, timeout: int) -> dict[str, int]:
        self.events.append("receipt")
        return {
            "status": 1,
            "blockNumber": 123,
            "gasUsed": 21_000,
            "effectiveGasPrice": 1,
        }


class _FakeFeeCall:
    def __init__(self, amount: int) -> None:
        self.amount = amount

    def call(self, **kwargs) -> int:
        return self.amount


class _FakeGasOracleFunctions:
    def getL1FeeUpperBound(self, transaction_size: int) -> _FakeFeeCall:
        return _FakeFeeCall(7)

    def getOperatorFee(self, gas_used: int) -> _FakeFeeCall:
        return _FakeFeeCall(5)


class _FakeGasOracle:
    functions = _FakeGasOracleFunctions()


class _FakeWeb3:
    def __init__(self, events: list[str]) -> None:
        self.eth = _FakeEth(events)

    @staticmethod
    def keccak(raw_transaction: bytes) -> bytes:
        return bytes.fromhex("11" * 32)


def _fake_executor(events: list[str]):
    from core.execution.uniswap_v3 import UniswapV3BaseExecutor

    executor = object.__new__(UniswapV3BaseExecutor)
    executor.web3 = _FakeWeb3(events)
    executor.account = _FakeAccount()
    executor.min_native_balance_wei = 0
    executor.max_total_gas_cost_wei = 10**18
    executor.gas_price_oracle = _FakeGasOracle()

    def fake_transaction_fees() -> dict[str, int]:
        return {"gasPrice": 1}

    executor._transaction_fees = fake_transaction_fees
    return executor


def test_signed_hash_is_persisted_before_rpc_broadcast() -> None:
    events: list[str] = []
    executor = _fake_executor(events)

    result = executor._send_transaction(
        _FakeFunction(),
        on_signed=lambda tx_hash: events.append("signed:" + tx_hash),
        on_broadcast=lambda tx_hash: events.append("submitted:" + tx_hash),
    )

    expected_hash = "0x" + "11" * 32
    assert result.transaction_hash == expected_hash
    assert result.l1_fee_wei == 7
    assert result.operator_fee_wei == 5
    assert events == [
        "signed:" + expected_hash,
        "rpc_broadcast",
        "submitted:" + expected_hash,
        "receipt",
    ]


def test_signed_hash_persistence_failure_prevents_rpc_broadcast() -> None:
    events: list[str] = []
    executor = _fake_executor(events)

    def fail_persist(tx_hash: str) -> None:
        raise RuntimeError("database unavailable")

    with pytest.raises(LiveExecutionError, match="broadcast was not attempted"):
        executor._send_transaction(_FakeFunction(), on_signed=fail_persist)

    assert executor.web3.eth.broadcast_count == 0
    assert events == []



def test_transaction_fee_policy_never_exceeds_owner_cap() -> None:
    from core.execution.uniswap_v3 import UniswapV3BaseExecutor

    executor = object.__new__(UniswapV3BaseExecutor)
    executor.max_fee_per_gas_wei = 180
    executor.web3 = SimpleNamespace(eth=SimpleNamespace(
        get_block=lambda name: {"baseFeePerGas": 100},
        max_priority_fee=80,
        gas_price=200,
    ))
    fees = executor._transaction_fees()
    assert fees["maxFeePerGas"] <= 180
    assert fees["maxPriorityFeePerGas"] <= 80

    executor.web3.eth.get_block = lambda name: {"baseFeePerGas": 180}
    with pytest.raises(LiveExecutionError, match="at or above"):
        executor._transaction_fees()

    executor.web3.eth.get_block = lambda name: {"baseFeePerGas": None}
    with pytest.raises(LiveExecutionError, match="exceeds"):
        executor._transaction_fees()


def test_transaction_rejects_total_cost_over_owner_cap() -> None:
    events: list[str] = []
    executor = _fake_executor(events)
    executor.max_total_gas_cost_wei = 1

    executor.gas_price_oracle = _FakeGasOracle()
    with pytest.raises(LiveExecutionError, match="worst-case total gas cost"):
        executor._send_transaction(_FakeFunction())

    assert executor.web3.eth.broadcast_count == 0
    assert events == []
