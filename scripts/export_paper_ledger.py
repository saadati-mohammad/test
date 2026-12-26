"""Export a verified Paper ledger without exporting credentials or runtime secrets."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

from core.paper.backup import export_paper_ledger
from core.runtime_store import RuntimeStore


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--account", default="default")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    database_url = os.getenv("DATABASE_URL", "sqlite:///./data/crypto_agent.db")
    store = RuntimeStore(database_url)
    try:
        result = export_paper_ledger(
            store,
            account_id=args.account,
            output_path=args.output,
        )
        print(
            "Verified Paper ledger export: "
            f"{result['event_count']} events, "
            f"last hash {result['last_event_hash']}, "
            f"SHA-256 {result['export_sha256']}, "
            f"bytes {result['bytes']}"
        )
        print(f"Output: {result['path']}")
    finally:
        store.close()


if __name__ == "__main__":
    main()
