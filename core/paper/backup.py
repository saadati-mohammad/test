"""Authenticated, atomic export and restore for the append-only Paper ledger."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
import time
from pathlib import Path
from typing import Any

from core.paper.ledger import PaperAccountState, PaperLedger
from core.runtime_store import RuntimeStore, RuntimeStoreError

EXPORT_FORMAT = "atlas-paper-ledger"
EXPORT_VERSION = 1
MAX_EXPORT_BYTES = 50 * 1024 * 1024


def _canonical_json(value: Any) -> bytes:
    return json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
    ).encode("utf-8")


def export_paper_ledger(
    store: RuntimeStore,
    *,
    account_id: str,
    output_path: str | Path,
    exported_at_ms: int | None = None,
) -> dict[str, Any]:
    """Verify a ledger, then write a private, non-overwriting, checksummed JSON export."""
    state = PaperLedger(store).replay(account_id)
    account = store.paper_account(account_id)
    events = store.paper_events(account_id)
    if account is None or not events:
        raise RuntimeStoreError("Paper account disappeared during export")

    payload = {
        "format": EXPORT_FORMAT,
        "version": EXPORT_VERSION,
        "exported_at_ms": (
            exported_at_ms if exported_at_ms is not None
            else time.time_ns() // 1_000_000
        ),
        "account": account,
        "events": events,
        "ledger_state": {
            "last_sequence": state.last_sequence,
            "last_event_hash": state.last_event_hash,
            "cash_quote": str(state.cash_quote),
            "position_quantity": str(state.position_quantity),
            "realized_pnl_quote": str(state.realized_pnl_quote),
            "total_fees_quote": str(state.total_fees_quote),
            "total_gas_quote": str(state.total_gas_quote),
        },
    }
    digest = hashlib.sha256(_canonical_json(payload)).hexdigest()
    document = {**payload, "export_sha256": digest}
    serialized = _canonical_json(document) + b"\n"
    if len(serialized) > MAX_EXPORT_BYTES:
        raise ValueError("Paper ledger export exceeds the 50 MiB safety limit")

    destination = Path(output_path).expanduser().absolute()
    destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    file_descriptor, temporary_name = tempfile.mkstemp(
        prefix=".paper-ledger-", suffix=".tmp", dir=destination.parent
    )
    try:
        os.fchmod(file_descriptor, 0o600)
        with os.fdopen(file_descriptor, "wb") as stream:
            stream.write(serialized)
            stream.flush()
            os.fsync(stream.fileno())
        # Linking is atomic and refuses to overwrite an existing backup.
        os.link(temporary_name, destination)
        os.unlink(temporary_name)
        directory_fd = os.open(destination.parent, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    except FileExistsError:
        raise FileExistsError(f"Refusing to overwrite existing backup: {destination}") from None
    finally:
        if os.path.exists(temporary_name):
            os.unlink(temporary_name)

    return {
        "path": str(destination),
        "bytes": len(serialized),
        "event_count": state.last_sequence,
        "last_event_hash": state.last_event_hash,
        "export_sha256": digest,
    }


def read_verified_export(path: str | Path) -> dict[str, Any]:
    source = Path(path).expanduser()
    raw = source.read_bytes()
    if not raw or len(raw) > MAX_EXPORT_BYTES:
        raise ValueError("Paper ledger export is empty or exceeds 50 MiB")
    try:
        document = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("Paper ledger export is not valid UTF-8 JSON") from exc
    if not isinstance(document, dict):
        raise ValueError("Paper ledger export must be a JSON object")

    expected_fields = {
        "format", "version", "exported_at_ms", "account",
        "events", "ledger_state", "export_sha256",
    }
    if set(document) != expected_fields:
        raise ValueError("Paper ledger export fields do not match the supported schema")
    if document["format"] != EXPORT_FORMAT or document["version"] != EXPORT_VERSION:
        raise ValueError("Unsupported Paper ledger export format or version")
    if type(document["exported_at_ms"]) is not int or document["exported_at_ms"] <= 0:
        raise ValueError("Paper ledger export timestamp is invalid")
    digest = document["export_sha256"]
    if (
        not isinstance(digest, str)
        or len(digest) != 64
        or any(char not in "0123456789abcdef" for char in digest)
    ):
        raise ValueError("Paper ledger export digest is malformed")
    payload = {key: value for key, value in document.items() if key != "export_sha256"}
    actual_digest = hashlib.sha256(_canonical_json(payload)).hexdigest()
    if actual_digest != digest:
        raise ValueError("Paper ledger export checksum mismatch")

    account = document["account"]
    events = document["events"]
    state = document["ledger_state"]
    if (
        not isinstance(account, dict)
        or not isinstance(events, list)
        or not events
        or any(not isinstance(event, dict) for event in events)
    ):
        raise ValueError("Paper ledger export account or events are invalid")
    if not isinstance(state, dict):
        raise ValueError("Paper ledger export state manifest is invalid")
    if (
        type(state.get("last_sequence")) is not int
        or state["last_sequence"] != len(events)
        or not isinstance(state.get("last_event_hash"), str)
        or events[-1].get("event_hash") != state["last_event_hash"]
    ):
        raise ValueError("Paper ledger export manifest does not match the event chain")
    return document


def restore_paper_ledger(
    target_store: RuntimeStore,
    *,
    input_path: str | Path,
) -> PaperAccountState:
    """Validate in a disposable database first, then atomically restore to the target."""
    document = read_verified_export(input_path)
    account = document["account"]
    events = document["events"]

    # Exercise the complete semantic replay before the target DB is touched.
    with tempfile.TemporaryDirectory(prefix="atlas-paper-restore-") as directory:
        validation_path = Path(directory) / "validation.sqlite3"
        validation_store = RuntimeStore(f"sqlite:///{validation_path}")
        try:
            validation_store.restore_paper_account(account=account, events=events)
            validation_state = PaperLedger(validation_store).replay(account["account_id"])
            manifest = document["ledger_state"]
            if (
                validation_state.last_sequence != manifest["last_sequence"]
                or validation_state.last_event_hash != manifest["last_event_hash"]
                or str(validation_state.cash_quote) != manifest["cash_quote"]
                or str(validation_state.position_quantity) != manifest["position_quantity"]
                or str(validation_state.realized_pnl_quote) != manifest["realized_pnl_quote"]
                or str(validation_state.total_fees_quote) != manifest["total_fees_quote"]
                or str(validation_state.total_gas_quote) != manifest["total_gas_quote"]
            ):
                raise ValueError("Paper ledger replay does not match the export manifest")
        finally:
            validation_store.close()

    target_store.restore_paper_account(account=account, events=events)
    restored = PaperLedger(target_store).replay(account["account_id"])
    if (
        restored.last_sequence != document["ledger_state"]["last_sequence"]
        or restored.last_event_hash != document["ledger_state"]["last_event_hash"]
    ):
        raise RuntimeStoreError("Restored Paper ledger did not match its verified manifest")
    return restored
