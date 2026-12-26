"""Execution-safety policy for changing a strategy on the shared Paper account."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from core.app_settings import RuntimeSettings


@dataclass(frozen=True, slots=True)
class StrategySwitchError(ValueError):
    """The shared Paper account is not in a safe state for changing strategy."""

    reason: str

    def __str__(self) -> str:
        return self.reason


def validate_strategy_switch(
    *,
    current: RuntimeSettings,
    requested: RuntimeSettings,
    current_position_quantity: Decimal,
) -> None:
    """Require an idle Paper worker and a flat Paper account before switching logic."""
    if current.strategy_id == requested.strategy_id:
        return
    if current.trading_mode != "paper" or requested.trading_mode != "paper":
        raise StrategySwitchError("strategy switches are only available in Paper mode")
    if current.automation_enabled:
        raise StrategySwitchError("stop Automation before changing strategy")
    if (
        not isinstance(current_position_quantity, Decimal)
        or not current_position_quantity.is_finite()
        or current_position_quantity < 0
    ):
        raise StrategySwitchError("Paper position state is invalid; strategy switch blocked")
    if current_position_quantity > 0:
        raise StrategySwitchError("close the Paper position before changing strategy")
