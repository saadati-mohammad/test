"""Fail-closed Python client for the independent Rust risk-engine process."""

from __future__ import annotations

import subprocess
import time
from collections.abc import Callable
from pathlib import Path

from pydantic import ValidationError

from core.contracts.v1 import (
    RejectReason,
    RiskCheckRequestV2,
    RiskCheckResponseV2,
)


class RustRiskEngineClient:
    """Invoke Rust without a shell; never fall back to Python authorization."""

    def __init__(
        self,
        executable: str | Path,
        *,
        timeout_seconds: float = 1.0,
        clock_ms: Callable[[], int] | None = None,
    ) -> None:
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self.executable = str(executable)
        self.timeout_seconds = timeout_seconds
        self._clock_ms = clock_ms or (lambda: time.time_ns() // 1_000_000)

    def evaluate(self, request: RiskCheckRequestV2) -> RiskCheckResponseV2:
        """Return Rust's validated decision, or RISK_ENGINE_ERROR on any fault."""
        try:
            completed = subprocess.run(
                [self.executable],
                input=request.model_dump_json(),
                text=True,
                encoding="utf-8",
                capture_output=True,
                check=True,
                shell=False,
                timeout=self.timeout_seconds,
            )
            response = RiskCheckResponseV2.model_validate_json(completed.stdout)
            if response.request_id != request.request_id:
                raise ValueError("risk engine response request_id mismatch")
            return response
        except (
            OSError,
            subprocess.SubprocessError,
            ValidationError,
            ValueError,
            UnicodeError,
        ):
            return RiskCheckResponseV2(
                schema_version=2,
                request_id=request.request_id,
                approved=False,
                reject_reason=RejectReason.RISK_ENGINE_ERROR,
                evaluated_at_ms=max(1, int(self._clock_ms())),
            )
