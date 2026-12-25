//! Deterministic risk validation core.
//! No network, wallet, signing, or transaction-broadcast capability is included.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrderIntent {
    pub notional: f64,
    pub proposed_asset_exposure: f64,
    pub estimated_slippage_bps: f64,
    pub market_data_age_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RiskLimits {
    pub max_order_notional: f64,
    pub max_asset_exposure: f64,
    pub max_slippage_bps: f64,
    pub max_market_data_age_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum RejectReason {
    InvalidInput,
    OrderNotionalExceeded,
    AssetExposureExceeded,
    SlippageExceeded,
    StaleMarketData,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum RiskDecision {
    Approved,
    Rejected(RejectReason),
}

/// Validate an order intent. Invalid or non-finite numeric values fail closed.
pub fn validate(intent: &OrderIntent, limits: &RiskLimits) -> RiskDecision {
    let values = [
        intent.notional,
        intent.proposed_asset_exposure,
        intent.estimated_slippage_bps,
        limits.max_order_notional,
        limits.max_asset_exposure,
        limits.max_slippage_bps,
    ];

    if values
        .iter()
        .any(|value| !value.is_finite() || *value < 0.0)
    {
        return RiskDecision::Rejected(RejectReason::InvalidInput);
    }
    if intent.notional > limits.max_order_notional {
        return RiskDecision::Rejected(RejectReason::OrderNotionalExceeded);
    }
    if intent.proposed_asset_exposure > limits.max_asset_exposure {
        return RiskDecision::Rejected(RejectReason::AssetExposureExceeded);
    }
    if intent.estimated_slippage_bps > limits.max_slippage_bps {
        return RiskDecision::Rejected(RejectReason::SlippageExceeded);
    }
    if intent.market_data_age_ms > limits.max_market_data_age_ms {
        return RiskDecision::Rejected(RejectReason::StaleMarketData);
    }
    RiskDecision::Approved
}

#[cfg(test)]
mod tests {
    use super::*;

    fn limits() -> RiskLimits {
        RiskLimits {
            max_order_notional: 100.0,
            max_asset_exposure: 250.0,
            max_slippage_bps: 50.0,
            max_market_data_age_ms: 2_000,
        }
    }

    fn intent() -> OrderIntent {
        OrderIntent {
            notional: 25.0,
            proposed_asset_exposure: 50.0,
            estimated_slippage_bps: 10.0,
            market_data_age_ms: 100,
        }
    }

    #[test]
    fn approves_order_within_limits() {
        assert_eq!(validate(&intent(), &limits()), RiskDecision::Approved);
    }

    #[test]
    fn rejects_excessive_notional() {
        let mut order = intent();
        order.notional = 101.0;
        assert_eq!(
            validate(&order, &limits()),
            RiskDecision::Rejected(RejectReason::OrderNotionalExceeded)
        );
    }

    #[test]
    fn rejects_stale_data() {
        let mut order = intent();
        order.market_data_age_ms = 2_001;
        assert_eq!(
            validate(&order, &limits()),
            RiskDecision::Rejected(RejectReason::StaleMarketData)
        );
    }

    #[test]
    fn rejects_nan_input() {
        let mut order = intent();
        order.notional = f64::NAN;
        assert_eq!(
            validate(&order, &limits()),
            RiskDecision::Rejected(RejectReason::InvalidInput)
        );
    }
}
