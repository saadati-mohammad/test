from __future__ import annotations

import json
import stat
from decimal import Decimal

import pytest

from core.paper.backup import (
    export_paper_ledger,
    read_verified_export,
    restore_paper_ledger,
)
from core.paper.ledger import PaperLedger
from core.runtime_store import RuntimeStore


def _source_store(tmp_path):
    store = RuntimeStore(f"sqlite:///{tmp_path / 'source.sqlite3'}")
    ledger = PaperLedger(store, clock_ms=lambda: 1_800_000_000_000)
    ledger.open_account(
        initial_cash_quote="10000",
        config_hash="a" * 64,
        account_id="paper-backup-account",
    )
    ledger.record_mark("paper-backup-account", price_quote="12")
    ledger.record_pause(
        "paper-backup-account",
        paused=True,
        reason="backup regression test",
    )
    return store, ledger


def test_paper_ledger_export_and_restore_preserve_hash_chain(tmp_path) -> None:
    source, source_ledger = _source_store(tmp_path)
    backup_path = tmp_path / "private" / "paper-ledger.json"
    target = RuntimeStore(f"sqlite:///{tmp_path / 'restore.sqlite3'}")
    try:
        original = source_ledger.replay("paper-backup-account")
        summary = export_paper_ledger(
            source,
            account_id="paper-backup-account",
            output_path=backup_path,
            exported_at_ms=1_800_000_000_100,
        )
        assert stat.S_IMODE(backup_path.stat().st_mode) == 0o600
        assert summary["event_count"] == 3
        assert read_verified_export(backup_path)["export_sha256"] == summary["export_sha256"]

        restored = restore_paper_ledger(target, input_path=backup_path)
        assert restored == original
        assert PaperLedger(target).replay("paper-backup-account") == original
    finally:
        source.close()
        target.close()


def test_restore_refuses_tampered_export_before_touching_target(tmp_path) -> None:
    source, _ = _source_store(tmp_path)
    target = RuntimeStore(f"sqlite:///{tmp_path / 'tamper-target.sqlite3'}")
    backup_path = tmp_path / "paper-ledger.json"
    try:
        export_paper_ledger(
            source,
            account_id="paper-backup-account",
            output_path=backup_path,
            exported_at_ms=1_800_000_000_100,
        )
        document = json.loads(backup_path.read_text(encoding="utf-8"))
        document["events"][1]["payload_json"] = '{"price_quote":"999"}'
        backup_path.write_text(json.dumps(document), encoding="utf-8")

        with pytest.raises(ValueError, match="checksum mismatch"):
            restore_paper_ledger(target, input_path=backup_path)
        assert target.paper_account("paper-backup-account") is None
        assert target.paper_events("paper-backup-account") == []
    finally:
        source.close()
        target.close()


def test_restore_refuses_existing_account_without_mutating_it(tmp_path) -> None:
    source, _ = _source_store(tmp_path)
    target = RuntimeStore(f"sqlite:///{tmp_path / 'existing-target.sqlite3'}")
    backup_path = tmp_path / "existing-paper-ledger.json"
    try:
        export_paper_ledger(
            source,
            account_id="paper-backup-account",
            output_path=backup_path,
            exported_at_ms=1_800_000_000_100,
        )
        PaperLedger(target, clock_ms=lambda: 1_800_000_000_200).open_account(
            initial_cash_quote="5000",
            config_hash="b" * 64,
            account_id="paper-backup-account",
        )
        before = target.paper_events("paper-backup-account")
        with pytest.raises(Exception, match="already exists"):
            restore_paper_ledger(target, input_path=backup_path)
        assert target.paper_events("paper-backup-account") == before
    finally:
        source.close()
        target.close()


def test_export_refuses_to_overwrite_an_existing_backup(tmp_path) -> None:
    source, _ = _source_store(tmp_path)
    backup_path = tmp_path / "paper-ledger.json"
    try:
        export_paper_ledger(
            source, account_id="paper-backup-account", output_path=backup_path,
            exported_at_ms=1_800_000_000_100,
        )
        with pytest.raises(FileExistsError, match="Refusing to overwrite"):
            export_paper_ledger(
                source, account_id="paper-backup-account", output_path=backup_path,
                exported_at_ms=1_800_000_000_200,
            )
    finally:
        source.close()
