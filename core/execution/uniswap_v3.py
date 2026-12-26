"""Explicit Uniswap V3 Router/Quoter executor for Base.

This adapter has signing capability, but every entry point is guarded by a
runtime kill switch and exact-amount approvals. It never approves unlimited
spend, never chooses a router implicitly, and never logs private material.
"""

from __future__ import annotations

import os
import time
from collections.abc import Callable
from dataclasses import dataclass
from decimal import ROUND_DOWN, Decimal, InvalidOperation
from typing import Any, cast

from web3 import HTTPProvider, Web3
from web3.exceptions import TimeExhausted
from web3.types import TxReceipt

BASE_CHAIN_ID = 8453
BASE_GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F"
ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"

BASE_GAS_PRICE_ORACLE_ABI = [
    {
        "type": "function",
        "name": "getL1FeeUpperBound",
        "stateMutability": "view",
        "inputs": [{"name": "unsignedTxSize", "type": "uint256"}],
        "outputs": [{"name": "", "type": "uint256"}],
    },
    {
        "type": "function",
        "name": "getOperatorFee",
        "stateMutability": "view",
        "inputs": [{"name": "gasUsed", "type": "uint256"}],
        "outputs": [{"name": "", "type": "uint256"}],
    },
]

ERC20_ABI = [
    {
        "type": "function",
        "name": "decimals",
        "stateMutability": "view",
        "inputs": [],
        "outputs": [{"name": "", "type": "uint8"}],
    },
    {
        "type": "function",
        "name": "balanceOf",
        "stateMutability": "view",
        "inputs": [{"name": "account", "type": "address"}],
        "outputs": [{"name": "", "type": "uint256"}],
    },
    {
        "type": "function",
        "name": "allowance",
        "stateMutability": "view",
        "inputs": [
            {"name": "owner", "type": "address"},
            {"name": "spender", "type": "address"},
        ],
        "outputs": [{"name": "", "type": "uint256"}],
    },
    {
        "type": "function",
        "name": "approve",
        "stateMutability": "nonpayable",
        "inputs": [
            {"name": "spender", "type": "address"},
            {"name": "amount", "type": "uint256"},
        ],
        "outputs": [{"name": "", "type": "bool"}],
    },
]

UNISWAP_V3_FACTORY_ABI = [
    {
        "type": "function",
        "name": "getPool",
        "stateMutability": "view",
        "inputs": [
            {"name": "tokenA", "type": "address"},
            {"name": "tokenB", "type": "address"},
            {"name": "fee", "type": "uint24"},
        ],
        "outputs": [{"name": "pool", "type": "address"}],
    },
]

UNISWAP_V3_POOL_ABI = [
    {
        "type": "function",
        "name": "token0",
        "stateMutability": "view",
        "inputs": [],
        "outputs": [{"name": "", "type": "address"}],
    },
    {
        "type": "function",
        "name": "token1",
        "stateMutability": "view",
        "inputs": [],
        "outputs": [{"name": "", "type": "address"}],
    },
    {
        "type": "function",
        "name": "fee",
        "stateMutability": "view",
        "inputs": [],
        "outputs": [{"name": "", "type": "uint24"}],
    },
]

QUOTER_V2_ABI = [
    {
        "type": "function",
        "name": "factory",
        "stateMutability": "view",
        "inputs": [],
        "outputs": [{"name": "", "type": "address"}],
    },
    {
        "type": "function",
        "name": "quoteExactInputSingle",
        "stateMutability": "nonpayable",
        "inputs": [{
            "name": "params",
            "type": "tuple",
            "components": [
                {"name": "tokenIn", "type": "address"},
                {"name": "tokenOut", "type": "address"},
                {"name": "amountIn", "type": "uint256"},
                {"name": "fee", "type": "uint24"},
                {"name": "sqrtPriceLimitX96", "type": "uint160"},
            ],
        }],
        "outputs": [
            {"name": "amountOut", "type": "uint256"},
            {"name": "sqrtPriceX96After", "type": "uint160"},
            {"name": "initializedTicksCrossed", "type": "uint32"},
            {"name": "gasEstimate", "type": "uint256"},
        ],
    }
]

SWAP_ROUTER_ABI = [
    {
        "type": "function",
        "name": "factory",
        "stateMutability": "view",
        "inputs": [],
        "outputs": [{"name": "", "type": "address"}],
    },
    {
        "type": "function",
        "name": "exactInputSingle",
        "stateMutability": "payable",
        "inputs": [{
            "name": "params",
            "type": "tuple",
            "components": [
                {"name": "tokenIn", "type": "address"},
                {"name": "tokenOut", "type": "address"},
                {"name": "fee", "type": "uint24"},
                {"name": "recipient", "type": "address"},
                {"name": "deadline", "type": "uint256"},
                {"name": "amountIn", "type": "uint256"},
                {"name": "amountOutMinimum", "type": "uint256"},
                {"name": "sqrtPriceLimitX96", "type": "uint160"},
            ],
        }],
        "outputs": [{"name": "amountOut", "type": "uint256"}],
    }
]


class LiveExecutionError(RuntimeError):
    """Live transaction was blocked or failed a required safety check."""


def checksum_address(value: str) -> str:
    if not isinstance(value, str) or not Web3.is_address(value):
        raise ValueError("invalid EVM address")
    checked = Web3.to_checksum_address(value)
    if checked == ZERO_ADDRESS:
        raise ValueError("zero address is not a valid token or contract")
    return checked


def decimal_to_raw(amount: str | Decimal, decimals: int) -> int:
    try:
        value = amount if isinstance(amount, Decimal) else Decimal(amount)
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValueError("amount must be a decimal value") from exc
    if not value.is_finite() or value <= 0 or not 0 <= decimals <= 36:
        raise ValueError("amount must be positive and token decimals must be supported")
    scaled = value * (Decimal(10) ** decimals)
    integral = scaled.to_integral_value(rounding=ROUND_DOWN)
    if integral != scaled or integral <= 0:
        raise ValueError("amount has too many decimal places or rounds to zero")
    return int(integral)


def raw_to_decimal(amount: int, decimals: int) -> str:
    if amount < 0 or not 0 <= decimals <= 36:
        raise ValueError("invalid raw token amount")
    value = Decimal(amount) / (Decimal(10) ** decimals)
    return format(value, "f")


@dataclass(frozen=True, slots=True)
class SwapQuote:
    chain_id: int
    wallet_address: str
    token_in: str
    token_out: str
    token_in_decimals: int
    token_out_decimals: int
    amount_in_raw: int
    amount_out_raw: int
    minimum_amount_out_raw: int
    amount_in: str
    expected_amount_out: str
    minimum_amount_out: str
    fee_tier: int
    slippage_bps: int
    block_number: int
    deadline_seconds: int
    estimated_swap_gas: int


@dataclass(frozen=True, slots=True)
class TransactionResult:
    transaction_hash: str
    block_number: int
    gas_used: int
    effective_gas_price_wei: int
    status: int
    l1_fee_wei: int = 0
    operator_fee_wei: int = 0


class UniswapV3BaseExecutor:
    """One explicit Base V3 SwapRouter/Quoter pair and one in-memory signer."""

    def __init__(
        self,
        *,
        rpc_url: str,
        private_key: str,
        router_address: str,
        quoter_address: str,
        fee_tier: int,
        slippage_bps: int,
        factory_address: str = "",
        pool_address: str = "",
        base_token_address: str = "",
        quote_token_address: str = "",
        timeout_seconds: float = 12.0,
        deadline_seconds: int = 90,
        max_quote_block_age: int = 2,
        min_native_balance_wei: int = 100_000_000_000_000,
        max_fee_per_gas_wei: int = 0,
        max_total_gas_cost_wei: int = 0,
        web3_instance: Any | None = None,
    ) -> None:
        if os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() != "true":
            raise LiveExecutionError("live execution is disabled by the server kill switch")
        if not rpc_url.startswith("https://"):
            raise ValueError("live RPC must use HTTPS")
        if len(private_key) != 66 or not private_key.startswith("0x"):
            raise ValueError("private key must be a 32-byte hex value")
        if fee_tier not in {100, 500, 3000, 10000}:
            raise ValueError("unsupported Uniswap V3 fee tier")
        if not 0 <= slippage_bps <= 500:
            raise ValueError("slippage must be between 0 and 500 bps")
        if timeout_seconds <= 0 or not 15 <= deadline_seconds <= 300:
            raise ValueError("invalid RPC timeout or transaction deadline")
        if type(max_fee_per_gas_wei) is not int or max_fee_per_gas_wei <= 0:
            raise ValueError("a positive owner-configured gas fee cap is required")
        if type(max_total_gas_cost_wei) is not int or max_total_gas_cost_wei <= 0:
            raise ValueError("a positive owner-configured total gas cost cap is required")
        if not all((factory_address, pool_address, base_token_address, quote_token_address)):
            raise ValueError("Factory, Pool, base token and quote token must be configured")
        factory_checked = checksum_address(factory_address)
        pool_checked = checksum_address(pool_address)
        base_checked = checksum_address(base_token_address)
        quote_checked = checksum_address(quote_token_address)
        if base_checked.lower() == quote_checked.lower():
            raise ValueError("configured Base pool tokens must be different")

        self.web3 = web3_instance or Web3(
            HTTPProvider(rpc_url, request_kwargs={"timeout": timeout_seconds})
        )
        if web3_instance is None and not self.web3.is_connected():
            raise LiveExecutionError("Base RPC connection failed")
        if int(self.web3.eth.chain_id) != BASE_CHAIN_ID:
            raise LiveExecutionError("wallet RPC is not connected to Base mainnet")
        gas_oracle_address = checksum_address(BASE_GAS_PRICE_ORACLE)
        if not bytes(self.web3.eth.get_code(cast(Any, gas_oracle_address))):
            raise LiveExecutionError("Base GasPriceOracle predeploy has no contract code")
        router_checked = checksum_address(router_address)
        quoter_checked = checksum_address(quoter_address)
        for label, address in (
            ("Factory", factory_checked),
            ("Pool", pool_checked),
            ("Router", router_checked),
            ("Quoter", quoter_checked),
            ("base token", base_checked),
            ("quote token", quote_checked),
        ):
            if not bytes(self.web3.eth.get_code(cast(Any, address))):
                raise LiveExecutionError(f"configured {label} address has no contract code")
        eth_api = cast(Any, self.web3.eth)
        factory = eth_api.contract(address=factory_checked, abi=UNISWAP_V3_FACTORY_ABI)
        pool = eth_api.contract(address=pool_checked, abi=UNISWAP_V3_POOL_ABI)
        try:
            resolved_pool = checksum_address(
                factory.functions.getPool(base_checked, quote_checked, fee_tier).call()
            )
            pool_token0 = checksum_address(pool.functions.token0().call())
            pool_token1 = checksum_address(pool.functions.token1().call())
            pool_fee = int(pool.functions.fee().call())
            router_factory = checksum_address(
                eth_api.contract(address=router_checked, abi=SWAP_ROUTER_ABI)
                .functions.factory().call()
            )
            quoter_factory = checksum_address(
                eth_api.contract(address=quoter_checked, abi=QUOTER_V2_ABI)
                .functions.factory().call()
            )
        except Exception as exc:
            raise LiveExecutionError(
                "configured Factory, Pool, Router or Quoter failed V3 identity checks"
            ) from exc
        if resolved_pool.lower() != pool_checked.lower():
            raise LiveExecutionError("configured Pool is not the Factory pool for the selected tokens/fee")
        if {pool_token0.lower(), pool_token1.lower()} != {
            base_checked.lower(), quote_checked.lower()
        }:
            raise LiveExecutionError("configured Pool token0/token1 do not match selected assets")
        if pool_fee != fee_tier:
            raise LiveExecutionError("configured Pool fee tier does not match the selected fee")
        if router_factory.lower() != factory_checked.lower():
            raise LiveExecutionError("Router does not point to the configured Uniswap V3 Factory")
        if quoter_factory.lower() != factory_checked.lower():
            raise LiveExecutionError("Quoter does not point to the configured Uniswap V3 Factory")

        try:
            self.account = self.web3.eth.account.from_key(private_key)
        except Exception as exc:
            raise ValueError("private key is invalid") from exc

        self.router_address = router_checked
        self.quoter_address = quoter_checked
        self.factory_address = factory_checked
        self.pool_address = pool_checked
        self.base_token_address = base_checked
        self.quote_token_address = quote_checked
        self.fee_tier = fee_tier
        self.slippage_bps = slippage_bps
        self.deadline_seconds = deadline_seconds
        self.max_quote_block_age = max_quote_block_age
        self.min_native_balance_wei = min_native_balance_wei
        self.max_fee_per_gas_wei = max_fee_per_gas_wei
        self.max_total_gas_cost_wei = max_total_gas_cost_wei
        eth_api = cast(Any, self.web3.eth)
        self.gas_price_oracle = eth_api.contract(
            address=gas_oracle_address,
            abi=BASE_GAS_PRICE_ORACLE_ABI,
        )
        self.router = eth_api.contract(
            address=self.router_address, abi=SWAP_ROUTER_ABI
        )
        self.quoter = eth_api.contract(
            address=self.quoter_address, abi=QUOTER_V2_ABI
        )

    def token_contract(self, address: str) -> Any:
        eth_api = cast(Any, self.web3.eth)
        return eth_api.contract(address=checksum_address(address), abi=ERC20_ABI)

    def token_decimals(self, address: str) -> int:
        value = int(self.token_contract(address).functions.decimals().call())
        if not 0 <= value <= 36:
            raise LiveExecutionError("token has unsupported decimals")
        return value

    def token_balance(self, token: str) -> Decimal:
        decimals = self.token_decimals(token)
        raw = int(
            self.token_contract(token).functions.balanceOf(self.account.address).call()
        )
        return Decimal(raw) / (Decimal(10) ** decimals)

    def get_allowance(self, token: str, spender: str | None = None) -> int:
        contract = self.token_contract(token)
        return int(
            contract.functions.allowance(
                self.account.address,
                checksum_address(spender or self.router_address),
            ).call()
        )

    def quote_exact_input(
        self,
        *,
        token_in: str,
        token_out: str,
        amount_in: str | Decimal,
    ) -> SwapQuote:
        input_address = checksum_address(token_in)
        output_address = checksum_address(token_out)
        if input_address == output_address:
            raise ValueError("input and output tokens must be different")
        input_decimals = self.token_decimals(input_address)
        output_decimals = self.token_decimals(output_address)
        amount_raw = decimal_to_raw(amount_in, input_decimals)
        latest_block = int(self.web3.eth.block_number)
        params = (
            input_address,
            output_address,
            amount_raw,
            self.fee_tier,
            0,
        )
        try:
            result = self.quoter.functions.quoteExactInputSingle(params).call(
                block_identifier=latest_block
            )
        except Exception as exc:
            raise LiveExecutionError("Uniswap V3 quote simulation failed") from exc
        amount_out_raw = int(result[0])
        gas_estimate = int(result[3])
        if amount_out_raw <= 0 or gas_estimate <= 0:
            raise LiveExecutionError("Quoter returned a zero output or gas estimate")

        minimum_raw = amount_out_raw * (10_000 - self.slippage_bps) // 10_000
        return SwapQuote(
            chain_id=BASE_CHAIN_ID,
            wallet_address=self.account.address,
            token_in=input_address,
            token_out=output_address,
            token_in_decimals=input_decimals,
            token_out_decimals=output_decimals,
            amount_in_raw=amount_raw,
            amount_out_raw=amount_out_raw,
            minimum_amount_out_raw=minimum_raw,
            amount_in=raw_to_decimal(amount_raw, input_decimals),
            expected_amount_out=raw_to_decimal(amount_out_raw, output_decimals),
            minimum_amount_out=raw_to_decimal(minimum_raw, output_decimals),
            fee_tier=self.fee_tier,
            slippage_bps=self.slippage_bps,
            block_number=latest_block,
            deadline_seconds=int(time.time()) + self.deadline_seconds,
            estimated_swap_gas=gas_estimate,
        )

    def _transaction_fees(self) -> dict[str, int]:
        cap = self.max_fee_per_gas_wei
        if cap <= 0:
            raise LiveExecutionError("owner-configured maximum gas fee is missing")
        block = self.web3.eth.get_block("latest")
        base_fee = block.get("baseFeePerGas")
        if base_fee is not None:
            base = int(base_fee)
            if base >= cap:
                raise LiveExecutionError("Base fee is at or above the configured Live gas cap")
            try:
                priority = int(self.web3.eth.max_priority_fee)
            except Exception:
                priority = 100_000_000
            priority = min(max(priority, 1), cap - base)
            if priority <= 0:
                raise LiveExecutionError("configured gas cap leaves no priority fee")
            return {
                "maxPriorityFeePerGas": priority,
                "maxFeePerGas": min(base * 2 + priority, cap),
            }
        gas_price = int(self.web3.eth.gas_price)
        if gas_price > cap:
            raise LiveExecutionError("network gas price exceeds the configured Live gas cap")
        return {"gasPrice": gas_price}

    def _send_transaction(
        self,
        function: Any,
        on_broadcast: Callable[[str], None] | None = None,
        on_signed: Callable[[str], None] | None = None,
    ) -> TransactionResult:
        nonce = int(
            self.web3.eth.get_transaction_count(self.account.address, "pending")
        )
        fees = self._transaction_fees()
        try:
            estimated = int(
                function.estimate_gas({"from": self.account.address})
            )
            gas_limit = max(estimated + estimated // 4, estimated + 25_000)
            if gas_limit > 1_000_000:
                raise LiveExecutionError("estimated transaction exceeds the hard gas-unit ceiling")
        except LiveExecutionError:
            raise
        except Exception as exc:
            raise LiveExecutionError("transaction gas estimation failed") from exc
        max_fee = fees.get("maxFeePerGas", fees.get("gasPrice", 0))
        transaction = function.build_transaction({
            "from": self.account.address,
            "nonce": nonce,
            "chainId": BASE_CHAIN_ID,
            "gas": gas_limit,
            **fees,
        })
        signed = self.account.sign_transaction(transaction)
        try:
            # Base's upper-bound oracle adds 68 bytes for the signature. Passing the
            # already-signed envelope length is deliberately conservative.
            l1_fee_upper_bound = int(
                self.gas_price_oracle.functions.getL1FeeUpperBound(
                    len(signed.raw_transaction)
                ).call()
            )
            operator_fee_upper_bound = int(
                self.gas_price_oracle.functions.getOperatorFee(gas_limit).call()
            )
        except Exception as exc:
            raise LiveExecutionError(
                "Base L1/Operator fee preflight failed; transaction was not broadcast"
            ) from exc
        maximum_l2_fee = gas_limit * max_fee
        maximum_transaction_cost = (
            maximum_l2_fee + l1_fee_upper_bound + operator_fee_upper_bound
        )
        if maximum_transaction_cost > self.max_total_gas_cost_wei:
            raise LiveExecutionError(
                "worst-case total gas cost exceeds the owner-configured ETH cap"
            )
        native_balance = int(self.web3.eth.get_balance(self.account.address))
        if native_balance < maximum_transaction_cost + self.min_native_balance_wei:
            raise LiveExecutionError(
                "wallet has insufficient native ETH for total network fee and gas reserve"
            )
        signed_hash = "0x" + bytes(self.web3.keccak(signed.raw_transaction)).hex()
        if on_signed is not None:
            try:
                # A persistence failure here aborts before the transaction can reach the network.
                on_signed(signed_hash)
            except Exception as exc:
                raise LiveExecutionError(
                    "could not persist signed transaction hash; broadcast was not attempted"
                ) from exc
        try:
            tx_hash = self.web3.eth.send_raw_transaction(signed.raw_transaction)
            tx_hash_hex = tx_hash.hex()
            if not tx_hash_hex.startswith("0x"):
                tx_hash_hex = "0x" + tx_hash_hex
            if tx_hash_hex.lower() != signed_hash.lower():
                raise LiveExecutionError(
                    "RPC returned a transaction hash different from the locally signed hash"
                )
            if on_broadcast is not None:
                on_broadcast(tx_hash_hex)
            receipt: TxReceipt = self.web3.eth.wait_for_transaction_receipt(
                tx_hash, timeout=120
            )
        except TimeExhausted as exc:
            raise LiveExecutionError(
                "transaction receipt timeout; inspect the persisted hash before any retry"
            ) from exc
        except LiveExecutionError:
            raise
        except Exception as exc:
            raise LiveExecutionError(
                "transaction broadcast or receipt retrieval failed; inspect the persisted hash"
            ) from exc
        status = int(receipt["status"])
        block_number = int(receipt["blockNumber"])
        gas_used = int(receipt["gasUsed"])
        effective_gas_price = int(receipt.get("effectiveGasPrice", max_fee))
        receipt_l1_fee = cast(Any, receipt).get("l1Fee")
        if receipt_l1_fee is None:
            l1_fee = l1_fee_upper_bound
        elif isinstance(receipt_l1_fee, str):
            l1_fee = (
                int(receipt_l1_fee, 16)
                if receipt_l1_fee.startswith("0x")
                else int(receipt_l1_fee)
            )
        elif isinstance(receipt_l1_fee, (bytes, bytearray)):
            l1_fee = int.from_bytes(receipt_l1_fee, "big")
        else:
            l1_fee = int(cast(Any, receipt_l1_fee))
        try:
            operator_fee = int(
                self.gas_price_oracle.functions.getOperatorFee(gas_used).call(
                    block_identifier=block_number
                )
            )
        except Exception:
            operator_fee = operator_fee_upper_bound
        result = TransactionResult(
            transaction_hash=tx_hash_hex,
            block_number=block_number,
            gas_used=gas_used,
            effective_gas_price_wei=effective_gas_price,
            status=status,
            l1_fee_wei=l1_fee,
            operator_fee_wei=operator_fee,
        )
        if status != 1:
            raise LiveExecutionError(
                "transaction was included but reverted; inspect its hash before any retry"
            )
        return result

    def approve_exact(
        self,
        quote: SwapQuote,
        on_broadcast: Callable[[str], None] | None = None,
        on_signed: Callable[[str], None] | None = None,
    ) -> TransactionResult | None:
        """Approve only the exact input amount. No unlimited approval is ever issued."""
        if quote.wallet_address.lower() != self.account.address.lower():
            raise LiveExecutionError("quote wallet does not match the loaded signer")
        allowance = self.get_allowance(quote.token_in, self.router_address)
        if allowance >= quote.amount_in_raw:
            return None
        token = self.token_contract(quote.token_in)
        function = token.functions.approve(self.router_address, quote.amount_in_raw)
        return self._send_transaction(
            function, on_broadcast=on_broadcast, on_signed=on_signed
        )

    def execute_swap(
        self,
        quote: SwapQuote,
        on_broadcast: Callable[[str], None] | None = None,
        on_signed: Callable[[str], None] | None = None,
    ) -> TransactionResult:
        """Execute a fresh quote only after the required exact allowance exists."""
        if os.getenv("LIVE_TRADING_FEATURE_ENABLED", "false").lower() != "true":
            raise LiveExecutionError("live execution was disabled before broadcast")
        if quote.wallet_address.lower() != self.account.address.lower():
            raise LiveExecutionError("quote wallet does not match the loaded signer")
        if quote.chain_id != BASE_CHAIN_ID:
            raise LiveExecutionError("quote is not for Base mainnet")
        current_block = int(self.web3.eth.block_number)
        if current_block - quote.block_number > self.max_quote_block_age:
            raise LiveExecutionError("quote is stale; request a new quote")
        if int(time.time()) >= quote.deadline_seconds:
            raise LiveExecutionError("quote deadline has expired")
        allowance = self.get_allowance(quote.token_in, self.router_address)
        if allowance < quote.amount_in_raw:
            raise LiveExecutionError("exact token allowance has not been approved")
        function = self.router.functions.exactInputSingle((
            quote.token_in,
            quote.token_out,
            quote.fee_tier,
            self.account.address,
            quote.deadline_seconds,
            quote.amount_in_raw,
            quote.minimum_amount_out_raw,
            0,
        ))
        return self._send_transaction(
            function, on_broadcast=on_broadcast, on_signed=on_signed
        )

    def close(self) -> None:
        provider = getattr(self.web3, "provider", None)
        disconnect = getattr(provider, "disconnect", None)
        if callable(disconnect):
            disconnect()
