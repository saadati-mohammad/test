.PHONY: install install-browsers lint typecheck test rust-format rust-lint rust-test check

install:
	python -m pip install -e ".[dev]"

install-browsers:
	python -m playwright install chromium

lint:
	ruff check .

typecheck:
	mypy core

test:
	pytest

rust-format:
	cargo fmt --all -- --check

rust-lint:
	cargo clippy --workspace --all-targets -- -D warnings

rust-test:
	cargo test --workspace

rust-build:
	cargo build --release -p risk-engine

check: lint typecheck test rust-format rust-lint rust-test rust-build
