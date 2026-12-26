from __future__ import annotations

from decimal import Decimal

import pytest

from apps.worker.runner import calculate_paper_fill_quantity


def test_paper_sell_quantity_never_exceeds_available_spot_position() -> None:
    quantity = calculate_paper_fill_quantity(
        notional=Decimal("100"),
        fill_price=Decimal("99.5"),
        side="sell",
        position_quantity=Decimal("1"),
    )
    assert quantity == Decimal("1")
    assert quantity * Decimal("99.5") <= Decimal("100")


def test_paper_buy_quantity_uses_actual_fill_price() -> None:
    quantity = calculate_paper_fill_quantity(
        notional=Decimal("100"),
        fill_price=Decimal("101"),
        side="buy",
        position_quantity=Decimal("0"),
    )
    assert quantity == Decimal("100") / Decimal("101")


@pytest.mark.parametrize(
    ("notional", "fill_price", "side", "position"),
    [
        (Decimal("0"), Decimal("1"), "buy", Decimal("0")),
        (Decimal("1"), Decimal("0"), "buy", Decimal("0")),
        (Decimal("1"), Decimal("1"), "sell", Decimal("0")),
        (Decimal("1"), Decimal("1"), "hold", Decimal("1")),
    ],
)
def test_invalid_paper_fill_sizing_is_rejected(
    notional: Decimal,
    fill_price: Decimal,
    side: str,
    position: Decimal,
) -> None:
    with pytest.raises(ValueError):
        calculate_paper_fill_quantity(
            notional=notional,
            fill_price=fill_price,
            side=side,
            position_quantity=position,
        )
