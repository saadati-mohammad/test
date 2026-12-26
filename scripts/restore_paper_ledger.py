"""Restore a verified Paper ledger into a fresh RuntimeStore database."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from core.paper.backup import restore_paper_ledger
from core.runtime_store import RuntimeStore


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    args = parser.parse_args()
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise RuntimeError(
            "Set DATABASE_URL to a fresh, owner-approved restore target before restoring"
        )
    store = RuntimeStore(database_url)
    try:
        state = restore_paper_ledger(store, input_path=args.input)
        print(
            f"Restored account {state.account_id}: {state.last_sequence} events, "
            f"last hash {state.last_event_hash}"
        )
    finally:
        store.close()


if __name__ == "__main__":
    main()
