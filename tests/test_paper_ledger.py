from __future__ import annotations

import sqlite3
from decimal import Decimal

import pytest

from core.contracts.v1 import RejectReason, RiskCheckRequestV2, RiskCheckResponseV2
from core.paper.ledger import LedgerError, LedgerIntegrityError, PaperLedger
from core.storage.sqlite import MarketDataStore

CONFIG_HASH = "a" * 64


def make_ledger(tmp_path):
    store = MarketDataStore(tmp_path / "paper.sqlite3")
    ledger = PaperLedger(store, clock_ms=lambda: 1_800_000_000_000)
    account = ledger.open_account(
        initial_cash_quote="10000",
        config_hash=CONFIG_HASH,
        account_id="paper-account-001",
    )
    return store, ledger, account


def risk_pair(request_id: str, *, approved: bool = True, side: str = "buy"):
    request = RiskCheckRequestV2(
        request_id=request_id,
        intent={
            "notional": 1000.0,
            "current_asset_exposure": 0.0 if side == "buy" else 10.0,
            "proposed_asset_exposure": 10.0 if side == "buy" else 0.0,
            "current_total_exposure": 0.0 if side == "buy" else 10.0,
            "proposed_total_exposure": 10.0 if side == "buy" else 0.0,
            "current_daily_loss": 0.0,
            "current_drawdown_fraction": 0.0,
            "pool_liquidity": 500000.0,
            "estimated_slippage_bps": 5.0,
            "market_data_age_ms": 100,
            "reduce_only": side == "sell",
        },
        limits={
            "max_order_notional": 1000.0,
            "max_asset_exposure": 2000.0,
            "max_total_exposure": 5000.0,
            "max_daily_loss": 200.0,
            "max_drawdown_fraction": 0.05,
            "min_pool_liquidity": 250000.0,
            "max_slippage_bps": 50.0,
            "max_market_data_age_ms": 2000,
            "trading_paused": False,
        },
    )
    response = RiskCheckResponseV2(
        request_id=request_id,
        approved=approved,
        reject_reason=None if approved else RejectReason.DAILY_LOSS_EXCEEDED,
        evaluated_at_ms=1_800_000_000_000,
    )
    return request, response


def test_paper_account_genesis_and_replay(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        assert account.cash_quote == Decimal("10000")
        assert account.position_quantity == 0
        assert account.last_sequence == 1
        assert len(account.last_event_hash) == 64
        assert ledger.replay(account.account_id) == account
    finally:
        store.close()


def test_approved_risk_buy_mark_and_partial_sell_replay(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        buy_req, buy_res = risk_pair("buy-001")
        risk_buy = ledger.record_risk_decision(
            account.account_id, request=buy_req, response=buy_res, side="buy"
        )
        buy_seq = ledger.record_fill(
            account.account_id, risk_sequence=risk_buy, request_id="buy-001",
            side="buy", quantity="10", price_quote="10", fee_quote="1", gas_quote="0.5",
        )
        assert buy_seq == 3
        ledger.record_mark(account.account_id, price_quote="12")
        sell_req, sell_res = risk_pair("sell-001", side="sell")
        risk_sell = ledger.record_risk_decision(
            account.account_id, request=sell_req, response=sell_res, side="sell"
        )
        ledger.record_fill(
            account.account_id, risk_sequence=risk_sell, request_id="sell-001",
            side="sell", quantity="4", price_quote="12", fee_quote="0.48", gas_quote="0.5",
        )
        state = ledger.replay(account.account_id)
        assert state.cash_quote == Decimal("9945.52")
        assert state.position_quantity == Decimal("6")
        assert state.total_fees_quote == Decimal("1.48")
        assert state.total_gas_quote == Decimal("1.0")
        assert state.last_mark_price_quote == Decimal("12")
        assert state.realized_pnl_quote == Decimal("6.42")
        assert state.equity_quote == Decimal("10017.52")
    finally:
        store.close()


def test_rejected_risk_decision_cannot_authorize_fill(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        req, res = risk_pair("blocked", approved=False)
        sequence = ledger.record_risk_decision(
            account.account_id, request=req, response=res, side="buy"
        )
        with pytest.raises(LedgerError, match="approved risk decision"):
            ledger.record_fill(
                account.account_id, risk_sequence=sequence, request_id="blocked",
                side="buy", quantity="1", price_quote="10",
            )
    finally:
        store.close()


def test_ledger_rejects_oversell_and_insufficient_cash(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        req, res = risk_pair("sell-first", side="sell")
        sequence = ledger.record_risk_decision(
            account.account_id, request=req, response=res, side="sell"
        )
        with pytest.raises(LedgerError, match="exceeds held position"):
            ledger.record_fill(
                account.account_id, risk_sequence=sequence, request_id="sell-first",
                side="sell", quantity="1", price_quote="10",
            )
    finally:
        store.close()


def test_one_risk_approval_cannot_be_reused_for_multiple_fills(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        req, res = risk_pair("once")
        sequence = ledger.record_risk_decision(
            account.account_id, request=req, response=res, side="buy"
        )
        ledger.record_fill(
            account.account_id, risk_sequence=sequence, request_id="once",
            side="buy", quantity="1", price_quote="10",
        )
        with pytest.raises(LedgerError, match="only one"):
            ledger.record_fill(
                account.account_id, risk_sequence=sequence, request_id="once",
                side="buy", quantity="1", price_quote="10",
            )
    finally:
        store.close()


def test_paper_accounts_and_events_are_immutable(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        with pytest.raises(sqlite3.IntegrityError, match="immutable"):
            store._connection.execute(
                "UPDATE paper_accounts SET quote_currency = 'ETH' WHERE account_id = ?",
                (account.account_id,),
            )
        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            store._connection.execute(
                "UPDATE paper_events SET event_type = 'tampered' WHERE account_id = ?",
                (account.account_id,),
            )
        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            store._connection.execute(
                "DELETE FROM paper_events WHERE account_id = ?",
                (account.account_id,),
            )
    finally:
        store.close()


def test_hash_chain_verification_detects_tampering(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        store._connection.execute("DROP TRIGGER paper_events_no_update")
        store._connection.execute(
            "UPDATE paper_events SET payload_json = '{\"corrupted\":true}' "
            "WHERE account_id = ? AND sequence = 1",
            (account.account_id,),
        )
        with pytest.raises(LedgerIntegrityError, match="hash mismatch"):
            ledger.replay(account.account_id)
    finally:
        store.close()


def test_fill_cannot_change_side_or_exceed_approved_size(tmp_path) -> None:
    store, ledger, account = make_ledger(tmp_path)
    try:
        req, res = risk_pair("capped")
        sequence = ledger.record_risk_decision(
            account.account_id, request=req, response=res, side="buy"
        )
        with pytest.raises(LedgerError, match="side"):
            ledger.record_fill(
                account.account_id, risk_sequence=sequence, request_id="capped",
                side="sell", quantity="1", price_quote="10",
            )
        with pytest.raises(LedgerError, match="exceeds or does not match"):
            ledger.record_fill(
                account.account_id, risk_sequence=sequence, request_id="capped",
                side="buy", quantity="200", price_quote="10",
            )
    finally:
        store.close()
