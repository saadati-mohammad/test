"""Hash-chained SQLite paper ledger; contains no exchange or wallet functionality."""

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any, Protocol
from uuid import uuid4

from core.contracts.v1 import RiskCheckRequestV2, RiskCheckResponseV2


class PaperLedgerStore(Protocol):
    def create_paper_account(
        self,
        *,
        account_id: str,
        quote_currency: str,
        initial_cash_quote: str,
        config_hash: str,
        created_at_ms: int,
    ) -> dict[str, Any]: ...

    def append_paper_event(
        self,
        *,
        account_id: str,
        occurred_at_ms: int,
        event_type: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]: ...

    def paper_account(self, account_id: str) -> dict[str, Any] | None: ...

    def paper_events(self, account_id: str) -> list[dict[str, Any]]: ...


ZERO = Decimal("0")


class LedgerError(RuntimeError):
    """Paper ledger command violated an accounting or authorization invariant."""


class LedgerIntegrityError(LedgerError):
    """The stored hash chain or event semantics failed validation."""


@dataclass(frozen=True, slots=True)
class PaperAccountState:
    account_id: str
    quote_currency: str
    cash_quote: Decimal
    position_quantity: Decimal
    position_cost_basis_quote: Decimal
    realized_pnl_quote: Decimal
    total_fees_quote: Decimal
    total_gas_quote: Decimal
    last_mark_price_quote: Decimal | None
    last_sequence: int
    last_event_hash: str

    @property
    def equity_quote(self) -> Decimal | None:
        if self.last_mark_price_quote is None:
            return None
        return self.cash_quote + self.position_quantity * self.last_mark_price_quote


def _decimal(value: str | Decimal, field: str, *, allow_zero: bool) -> Decimal:
    if isinstance(value, bool) or not isinstance(value, (str, Decimal)):
        raise LedgerError(f"{field} must be a decimal string or Decimal")
    try:
        parsed = value if isinstance(value, Decimal) else Decimal(value)
    except (InvalidOperation, ValueError) as exc:
        raise LedgerError(f"{field} must be a valid decimal") from exc
    if not parsed.is_finite() or parsed < ZERO or (not allow_zero and parsed == ZERO):
        qualifier = "non-negative" if allow_zero else "positive"
        raise LedgerError(f"{field} must be {qualifier} and finite")
    return parsed


def _hash_event(
    account_id: str, sequence: int, occurred_at_ms: int, event_type: str,
    payload_json: str, previous_hash: str,
) -> str:
    material = (
        f"{account_id}|{sequence}|{occurred_at_ms}|{event_type}|"
        f"{payload_json}|{previous_hash}"
    )
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


class PaperLedger:
    """Append-only account ledger requiring a matching approved Risk V2 decision."""

    def __init__(
        self, store: PaperLedgerStore, *, clock_ms: Callable[[], int] | None = None
    ) -> None:
        self.store = store
        self._clock_ms = clock_ms or (lambda: time.time_ns() // 1_000_000)

    def open_account(
        self,
        *,
        initial_cash_quote: str | Decimal,
        config_hash: str,
        quote_currency: str = "USDC",
        account_id: str | None = None,
    ) -> PaperAccountState:
        initial = _decimal(initial_cash_quote, "initial_cash_quote", allow_zero=False)
        if len(config_hash) != 64 or any(c not in "0123456789abcdef" for c in config_hash.lower()):
            raise LedgerError("config_hash must be a SHA-256 hex digest")
        account = account_id or str(uuid4())
        self.store.create_paper_account(
            account_id=account,
            quote_currency=quote_currency,
            initial_cash_quote=format(initial, "f"),
            config_hash=config_hash,
            created_at_ms=int(self._clock_ms()),
        )
        return self.replay(account)

    def record_risk_decision(
        self,
        account_id: str,
        *,
        request: RiskCheckRequestV2,
        response: RiskCheckResponseV2,
        side: str,
        occurred_at_ms: int | None = None,
    ) -> int:
        action = side.lower()
        if action not in {"buy", "sell"}:
            raise LedgerError("side must be buy or sell")
        if request.request_id != response.request_id:
            raise LedgerError("risk request/response IDs do not match")
        if request.schema_version != 2 or response.schema_version != 2:
            raise LedgerError("paper ledger requires risk contract V2")
        if request.intent.reduce_only != (action == "sell"):
            raise LedgerError("spot sells require reduce_only; buys cannot be reduce_only")
        event = self.store.append_paper_event(
            account_id=account_id,
            occurred_at_ms=int(occurred_at_ms if occurred_at_ms is not None else self._clock_ms()),
            event_type="risk_decision",
            payload={
                "side": action,
                "request_json": request.model_dump_json(),
                "response_json": response.model_dump_json(),
            },
        )
        return int(event["sequence"])

    def record_fill(
        self,
        account_id: str,
        *,
        risk_sequence: int,
        request_id: str,
        side: str,
        quantity: str | Decimal,
        price_quote: str | Decimal,
        fee_quote: str | Decimal = ZERO,
        gas_quote: str | Decimal = ZERO,
        occurred_at_ms: int | None = None,
    ) -> int:
        action = side.lower()
        if action not in {"buy", "sell"} or type(risk_sequence) is not int or risk_sequence <= 0:
            raise LedgerError("invalid fill side or risk sequence")
        qty = _decimal(quantity, "quantity", allow_zero=False)
        price = _decimal(price_quote, "price_quote", allow_zero=False)
        fee = _decimal(fee_quote, "fee_quote", allow_zero=True)
        gas = _decimal(gas_quote, "gas_quote", allow_zero=True)
        notional = qty * price
        if notional < fee + gas:
            raise LedgerError("fees and gas cannot exceed gross fill notional")

        state = self.replay(account_id)
        events = self.store.paper_events(account_id)
        risk_events = [
            event for event in events
            if int(event["sequence"]) == risk_sequence and event["event_type"] == "risk_decision"
        ]
        if not risk_events:
            raise LedgerError("fill must reference a preceding risk decision")
        if any(
            event["event_type"] == "order_filled"
            and json.loads(event["payload_json"]).get("risk_sequence") == risk_sequence
            for event in events
        ):
            raise LedgerError("one risk approval can authorize only one paper fill")
        risk_payload = json.loads(risk_events[0]["payload_json"])
        try:
            risk_request = RiskCheckRequestV2.model_validate_json(risk_payload["request_json"])
            risk_response = RiskCheckResponseV2.model_validate_json(risk_payload["response_json"])
        except (KeyError, ValueError) as exc:
            raise LedgerIntegrityError("stored risk decision failed contract validation") from exc
        if risk_payload.get("side") != action:
            raise LedgerError("fill side does not match approved risk decision")
        if (
            risk_request.request_id != request_id
            or risk_response.request_id != request_id
            or not risk_response.approved
            or risk_request.intent.reduce_only != (action == "sell")
            or notional > Decimal(str(risk_request.intent.notional))
        ):
            raise LedgerError("fill exceeds or does not match its approved risk decision")
        if action == "buy" and state.cash_quote < notional + fee + gas:
            raise LedgerError("paper account has insufficient quote cash")
        if action == "sell" and qty > state.position_quantity:
            raise LedgerError("paper sell quantity exceeds held position")

        event = self.store.append_paper_event(
            account_id=account_id,
            occurred_at_ms=int(occurred_at_ms if occurred_at_ms is not None else self._clock_ms()),
            event_type="order_filled",
            payload={
                "request_id": request_id,
                "risk_sequence": risk_sequence,
                "side": action,
                "quantity": format(qty, "f"),
                "price_quote": format(price, "f"),
                "notional_quote": format(notional, "f"),
                "fee_quote": format(fee, "f"),
                "gas_quote": format(gas, "f"),
            },
        )
        return int(event["sequence"])

    def record_mark(
        self, account_id: str, *, price_quote: str | Decimal, occurred_at_ms: int | None = None
    ) -> int:
        price = _decimal(price_quote, "price_quote", allow_zero=False)
        event = self.store.append_paper_event(
            account_id=account_id,
            occurred_at_ms=int(occurred_at_ms if occurred_at_ms is not None else self._clock_ms()),
            event_type="mark_to_market",
            payload={"price_quote": format(price, "f")},
        )
        return int(event["sequence"])

    def record_pause(
        self, account_id: str, *, paused: bool, reason: str, occurred_at_ms: int | None = None
    ) -> int:
        if type(paused) is not bool or not reason:
            raise LedgerError("paused boolean and reason are required")
        event = self.store.append_paper_event(
            account_id=account_id,
            occurred_at_ms=int(occurred_at_ms if occurred_at_ms is not None else self._clock_ms()),
            event_type="manual_pause",
            payload={"paused": paused, "reason": reason},
        )
        return int(event["sequence"])

    def replay(self, account_id: str) -> PaperAccountState:
        account = self.store.paper_account(account_id)
        if account is None:
            raise LedgerError("paper account does not exist")
        events = self.store.paper_events(account_id)
        if not events or events[0]["event_type"] != "account_opened":
            raise LedgerIntegrityError("paper account genesis event is missing")

        cash = _decimal(account["initial_cash_quote"], "initial_cash_quote", allow_zero=False)
        quantity = ZERO
        cost_basis = ZERO
        realized = ZERO
        fees = ZERO
        gas_total = ZERO
        mark: Decimal | None = None
        previous_hash = "0" * 64
        approved_risk: dict[int, tuple[str, str, Decimal]] = {}
        consumed_risk: set[int] = set()

        for expected_seq, event in enumerate(events, start=1):
            sequence = int(event["sequence"])
            if sequence != expected_seq:
                raise LedgerIntegrityError("paper ledger sequence is discontinuous")
            if event["previous_hash"] != previous_hash:
                raise LedgerIntegrityError("paper ledger previous hash mismatch")
            digest = _hash_event(
                account_id, sequence, int(event["occurred_at_ms"]),
                event["event_type"], event["payload_json"], previous_hash,
            )
            if digest != event["event_hash"]:
                raise LedgerIntegrityError("paper ledger event hash mismatch")
            previous_hash = digest
            try:
                payload = json.loads(event["payload_json"])
            except json.JSONDecodeError as exc:
                raise LedgerIntegrityError("paper event JSON is invalid") from exc

            kind = event["event_type"]
            if kind == "account_opened":
                if sequence != 1 or (
                    payload.get("quote_currency") != account["quote_currency"]
                    or payload.get("initial_cash_quote") != account["initial_cash_quote"]
                    or payload.get("config_hash") != account["config_hash"]
                ):
                    raise LedgerIntegrityError("paper genesis metadata mismatch")
            elif kind == "risk_decision":
                try:
                    req = RiskCheckRequestV2.model_validate_json(payload["request_json"])
                    resp = RiskCheckResponseV2.model_validate_json(payload["response_json"])
                    side = payload["side"]
                except (KeyError, ValueError) as exc:
                    raise LedgerIntegrityError("risk-decision event is malformed") from exc
                if (
                    req.request_id != resp.request_id or req.schema_version != 2
                    or resp.schema_version != 2 or side not in {"buy", "sell"}
                    or req.intent.reduce_only != (side == "sell")
                ):
                    raise LedgerIntegrityError("risk-decision event semantics are invalid")
                if resp.approved:
                    approved_risk[sequence] = (
                        req.request_id, side, Decimal(str(req.intent.notional))
                    )
            elif kind == "order_filled":
                risk_seq = payload.get("risk_sequence")
                request_id = payload.get("request_id")
                side = payload.get("side")
                if (
                    type(risk_seq) is not int or risk_seq not in approved_risk
                    or approved_risk[risk_seq][0] != request_id
                    or approved_risk[risk_seq][1] != side
                    or risk_seq in consumed_risk
                ):
                    raise LedgerIntegrityError("fill is not backed by a unique approved risk decision")
                qty = _decimal(payload["quantity"], "quantity", allow_zero=False)
                price = _decimal(payload["price_quote"], "price_quote", allow_zero=False)
                notional = _decimal(payload["notional_quote"], "notional_quote", allow_zero=False)
                fee = _decimal(payload["fee_quote"], "fee_quote", allow_zero=True)
                gas = _decimal(payload["gas_quote"], "gas_quote", allow_zero=True)
                if qty * price != notional or notional > approved_risk[risk_seq][2] or notional < fee + gas:
                    raise LedgerIntegrityError("paper fill arithmetic or approved size is invalid")
                if side == "buy":
                    cash -= notional + fee + gas
                    quantity += qty
                    cost_basis += notional + fee + gas
                elif side == "sell":
                    if qty > quantity:
                        raise LedgerIntegrityError("paper ledger oversells held position")
                    proceeds = notional - fee - gas
                    allocated_basis = cost_basis * qty / quantity
                    realized += proceeds - allocated_basis
                    cash += proceeds
                    quantity -= qty
                    cost_basis = max(ZERO, cost_basis - allocated_basis)
                else:
                    raise LedgerIntegrityError("unknown fill side")
                if cash < ZERO:
                    raise LedgerIntegrityError("paper cash became negative")
                fees += fee
                gas_total += gas
                consumed_risk.add(risk_seq)
            elif kind == "mark_to_market":
                mark = _decimal(payload["price_quote"], "mark price", allow_zero=False)
            elif kind == "manual_pause":
                if type(payload.get("paused")) is not bool or not payload.get("reason"):
                    raise LedgerIntegrityError("manual pause event is malformed")
            else:
                raise LedgerIntegrityError(f"unknown paper event type: {kind}")

        return PaperAccountState(
            account_id=account_id,
            quote_currency=account["quote_currency"],
            cash_quote=cash,
            position_quantity=quantity,
            position_cost_basis_quote=cost_basis,
            realized_pnl_quote=realized,
            total_fees_quote=fees,
            total_gas_quote=gas_total,
            last_mark_price_quote=mark,
            last_sequence=int(events[-1]["sequence"]),
            last_event_hash=str(events[-1]["event_hash"]),
        )
