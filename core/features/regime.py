"""Deterministic, rule-based market regime labels for research and diagnostics."""

from __future__ import annotations

import math
from typing import Literal

from core.contracts.v1 import FeatureSnapshot

MarketRegime = Literal["high-volatility", "trending-up", "trending-down", "range"]


def classify_market_regime(
    features: FeatureSnapshot,
    *,
    high_volatility_threshold: float = 0.04,
    high_atr_threshold: float = 0.05,
    trend_spread_threshold: float = 0.003,
) -> MarketRegime:
    """Classify a completed-candle snapshot; this label never overrides risk controls."""
    required = {"realized_volatility", "atr_pct", "sma_spread", "momentum"}
    if not required.issubset(features.values):
        raise ValueError("feature snapshot is missing regime inputs")
    volatility = features.values["realized_volatility"]
    atr = features.values["atr_pct"]
    spread = features.values["sma_spread"]
    momentum = features.values["momentum"]
    values = (volatility, atr, spread, momentum)
    if any(not math.isfinite(value) for value in values):
        raise ValueError("regime inputs must be finite numbers")
    if volatility >= high_volatility_threshold or atr >= high_atr_threshold:
        return "high-volatility"
    if spread >= trend_spread_threshold and momentum > 0:
        return "trending-up"
    if spread <= -trend_spread_threshold and momentum < 0:
        return "trending-down"
    return "range"
