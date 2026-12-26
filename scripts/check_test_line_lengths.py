"""Reject overlong Python test-source lines independently of Ruff formatting."""

from __future__ import annotations

import sys
from pathlib import Path

MAX_LINE_LENGTH = 100
ROOT = Path(__file__).resolve().parents[1]
TESTS = ROOT / "tests"


def main() -> int:
    violations: list[str] = []
    for path in sorted(TESTS.rglob("*.py")):
        for line_number, line in enumerate(
            path.read_text(encoding="utf-8").splitlines(), start=1
        ):
            if len(line) > MAX_LINE_LENGTH:
                violations.append(
                    f"{path.relative_to(ROOT)}:{line_number}: "
                    f"{len(line)} characters (limit {MAX_LINE_LENGTH})"
                )
    if violations:
        print("\n".join(violations), file=sys.stderr)
        return 1
    print(f"All Python test source lines are <= {MAX_LINE_LENGTH} characters.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
