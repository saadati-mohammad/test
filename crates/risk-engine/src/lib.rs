//! Deterministic risk validation core.
//! No network, wallet, signing, or transaction-broadcast capability is included.

use serde::{de, Deserialize, Deserializer, Serialize};

fn deserialize_schema_version_v1<'de, D>(deserializer: D) -> Result<u16, D::Error>
where
    D: Deserializer<'de>,
{
    let version = u16::deserialize(deserializer)?;
    if version != 1 {
        return Err(de::Error::custom("unsupported contract schema version"));
    }
    Ok(version)
}

fn deserialize_schema_version_v2<'de, D>(deserializer: D) -> Result<u16, D::Error>
where
    D: Deserializer<'de>,
{
    let version = u16::deserialize(deserializer)?;
    if version != 2 {
        return Err(de::Error::custom("unsupported contract schema version"));
    }
    Ok(version)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OrderIntent {
    pub notional: f64,
    pub proposed_asset_exposure: f64,
    pub estimated_slippage_bps: f64,
    pub market_data_age_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RiskLimits {
    pub max_order_notional: f64,
    pub max_asset_exposure: f64,
    pub max_slippage_bps: f64,
    pub max_market_data_age_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RejectReason {
    InvalidInput,
    OrderNotionalExceeded,
    AssetExposureExceeded,
    TotalExposureExceeded,
    DailyLossExceeded,
    DrawdownExceeded,
    InsufficientLiquidity,
    SlippageExceeded,
    StaleMarketData,
    TradingPaused,
    RiskEngineError,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum RiskDecision {
    Approved,
    Rejected(RejectReason),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RiskCheckRequestV1 {
    #[serde(deserialize_with = "deserialize_schema_version_v1")]
    pub schema_version: u16,
    pub request_id: String,
    pub intent: OrderIntent,
    pub limits: RiskLimits,
}

impl RiskCheckRequestV1 {
    pub fn validate_contract(&self) -> Result<(), &'static str> {
        if self.request_id.trim().is_empty() {
            return Err("request_id must not be empty");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RiskCheckResponseV1 {
    #[serde(deserialize_with = "deserialize_schema_version_v1")]
    pub schema_version: u16,
    pub request_id: String,
    pub approved: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reject_reason: Option<RejectReason>,
    pub evaluated_at_ms: u64,
}

impl RiskCheckResponseV1 {
    pub fn validate_contract(&self) -> Result<(), &'static str> {
        if self.request_id.trim().is_empty() {
            return Err("request_id must not be empty");
        }
        if self.approved && self.reject_reason.is_some() {
            return Err("approved response cannot include reject_reason");
        }
        if !self.approved && self.reject_reason.is_none() {
            return Err("rejected response requires reject_reason");
        }
        if self.evaluated_at_ms == 0 {
            return Err("evaluated_at_ms must be positive");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RiskEngineIntentV2 {
    pub notional: f64,
    pub current_asset_exposure: f64,
    pub proposed_asset_exposure: f64,
    pub current_total_exposure: f64,
    pub proposed_total_exposure: f64,
    pub current_daily_loss: f64,
    pub current_drawdown_fraction: f64,
    pub pool_liquidity: f64,
    pub estimated_slippage_bps: f64,
    pub market_data_age_ms: u64,
    #[serde(default)]
    pub reduce_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RiskEngineLimitsV2 {
    pub max_order_notional: f64,
    pub max_asset_exposure: f64,
    pub max_total_exposure: f64,
    pub max_daily_loss: f64,
    pub max_drawdown_fraction: f64,
    pub min_pool_liquidity: f64,
    pub max_slippage_bps: f64,
    pub max_market_data_age_ms: u64,
    pub trading_paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RiskCheckRequestV2 {
    #[serde(deserialize_with = "deserialize_schema_version_v2")]
    pub schema_version: u16,
    pub request_id: String,
    pub intent: RiskEngineIntentV2,
    pub limits: RiskEngineLimitsV2,
}

impl RiskCheckRequestV2 {
    pub fn validate_contract(&self) -> Result<(), &'static str> {
        if self.request_id.trim().is_empty() {
            return Err("request_id must not be empty");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RiskCheckResponseV2 {
    #[serde(deserialize_with = "deserialize_schema_version_v2")]
    pub schema_version: u16,
    pub request_id: String,
    pub approved: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reject_reason: Option<RejectReason>,
    pub evaluated_at_ms: u64,
}

impl RiskCheckResponseV2 {
    pub fn validate_contract(&self) -> Result<(), &'static str> {
        if self.request_id.trim().is_empty() {
            return Err("request_id must not be empty");
        }
        if self.approved && self.reject_reason.is_some() {
            return Err("approved response cannot include reject_reason");
        }
        if !self.approved && self.reject_reason.is_none() {
            return Err("rejected response requires reject_reason");
        }
        if self.evaluated_at_ms == 0 {
            return Err("evaluated_at_ms must be positive");
        }
        Ok(())
    }
}

/// Validate an order intent with the original v1 limit set.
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

/// Full MVP risk gate. All malformed inputs and invalid policies fail closed.
pub fn validate_v2(intent: &RiskEngineIntentV2, limits: &RiskEngineLimitsV2) -> RiskDecision {
    let intent_values = [
        intent.notional,
        intent.current_asset_exposure,
        intent.proposed_asset_exposure,
        intent.current_total_exposure,
        intent.proposed_total_exposure,
        intent.current_daily_loss,
        intent.current_drawdown_fraction,
        intent.pool_liquidity,
        intent.estimated_slippage_bps,
    ];
    let limit_values = [
        limits.max_order_notional,
        limits.max_asset_exposure,
        limits.max_total_exposure,
        limits.max_daily_loss,
        limits.max_drawdown_fraction,
        limits.min_pool_liquidity,
        limits.max_slippage_bps,
    ];

    if intent_values
        .iter()
        .chain(limit_values.iter())
        .any(|value| !value.is_finite() || *value < 0.0)
    {
        return RiskDecision::Rejected(RejectReason::InvalidInput);
    }
    if intent.notional <= 0.0
        || intent.current_drawdown_fraction > 1.0
        || intent.proposed_total_exposure < intent.proposed_asset_exposure
        || intent.current_total_exposure < intent.current_asset_exposure
        || (intent.reduce_only
            && (intent.proposed_asset_exposure > intent.current_asset_exposure
                || intent.proposed_total_exposure > intent.current_total_exposure
                || (intent.proposed_asset_exposure == intent.current_asset_exposure
                    && intent.proposed_total_exposure == intent.current_total_exposure)))
        || limits.max_order_notional <= 0.0
        || limits.max_asset_exposure <= 0.0
        || limits.max_total_exposure <= 0.0
        || limits.max_daily_loss <= 0.0
        || limits.max_drawdown_fraction <= 0.0
        || limits.max_drawdown_fraction > 1.0
        || limits.max_market_data_age_ms == 0
    {
        return RiskDecision::Rejected(RejectReason::InvalidInput);
    }

    if intent.reduce_only {
        if intent.market_data_age_ms > limits.max_market_data_age_ms {
            return RiskDecision::Rejected(RejectReason::StaleMarketData);
        }
        if intent.notional > limits.max_order_notional {
            return RiskDecision::Rejected(RejectReason::OrderNotionalExceeded);
        }
        if intent.pool_liquidity < limits.min_pool_liquidity {
            return RiskDecision::Rejected(RejectReason::InsufficientLiquidity);
        }
        if intent.estimated_slippage_bps > limits.max_slippage_bps {
            return RiskDecision::Rejected(RejectReason::SlippageExceeded);
        }
        return RiskDecision::Approved;
    }

    if limits.trading_paused {
        return RiskDecision::Rejected(RejectReason::TradingPaused);
    }
    if intent.market_data_age_ms > limits.max_market_data_age_ms {
        return RiskDecision::Rejected(RejectReason::StaleMarketData);
    }
    if intent.notional > limits.max_order_notional {
        return RiskDecision::Rejected(RejectReason::OrderNotionalExceeded);
    }
    if intent.proposed_asset_exposure > limits.max_asset_exposure {
        return RiskDecision::Rejected(RejectReason::AssetExposureExceeded);
    }
    if intent.proposed_total_exposure > limits.max_total_exposure {
        return RiskDecision::Rejected(RejectReason::TotalExposureExceeded);
    }
    if intent.current_daily_loss >= limits.max_daily_loss {
        return RiskDecision::Rejected(RejectReason::DailyLossExceeded);
    }
    if intent.current_drawdown_fraction >= limits.max_drawdown_fraction {
        return RiskDecision::Rejected(RejectReason::DrawdownExceeded);
    }
    if intent.pool_liquidity < limits.min_pool_liquidity {
        return RiskDecision::Rejected(RejectReason::InsufficientLiquidity);
    }
    if intent.estimated_slippage_bps > limits.max_slippage_bps {
        return RiskDecision::Rejected(RejectReason::SlippageExceeded);
    }
    RiskDecision::Approved
}

#[cfg(test)]
mod tests {
    use super::*;

    const REQUEST_FIXTURE: &str =
        include_str!("../../../contracts/v1/fixtures/risk-check-request.json");
    const RESPONSE_FIXTURE: &str =
        include_str!("../../../contracts/v1/fixtures/risk-check-response.json");
    const REQUEST_V2_FIXTURE: &str =
        include_str!("../../../contracts/v2/fixtures/risk-check-request.json");
    const RESPONSE_V2_FIXTURE: &str =
        include_str!("../../../contracts/v2/fixtures/risk-check-response.json");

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

    fn limits_v2() -> RiskEngineLimitsV2 {
        RiskEngineLimitsV2 {
            max_order_notional: 100.0,
            max_asset_exposure: 250.0,
            max_total_exposure: 500.0,
            max_daily_loss: 200.0,
            max_drawdown_fraction: 0.05,
            min_pool_liquidity: 250_000.0,
            max_slippage_bps: 50.0,
            max_market_data_age_ms: 2_000,
            trading_paused: false,
        }
    }

    fn intent_v2() -> RiskEngineIntentV2 {
        RiskEngineIntentV2 {
            notional: 25.0,
            current_asset_exposure: 40.0,
            proposed_asset_exposure: 50.0,
            current_total_exposure: 80.0,
            proposed_total_exposure: 100.0,
            current_daily_loss: 10.0,
            current_drawdown_fraction: 0.02,
            pool_liquidity: 500_000.0,
            estimated_slippage_bps: 10.0,
            market_data_age_ms: 100,
            reduce_only: false,
        }
    }

    #[test]
    fn approves_order_within_v1_limits() {
        assert_eq!(validate(&intent(), &limits()), RiskDecision::Approved);
    }

    #[test]
    fn rejects_excessive_v1_notional() {
        let mut order = intent();
        order.notional = 101.0;
        assert_eq!(
            validate(&order, &limits()),
            RiskDecision::Rejected(RejectReason::OrderNotionalExceeded)
        );
    }

    #[test]
    fn approves_order_within_v2_limits() {
        assert_eq!(
            validate_v2(&intent_v2(), &limits_v2()),
            RiskDecision::Approved
        );
    }

    fn assert_v2_rejected(intent: RiskEngineIntentV2, expected: RejectReason) {
        assert_eq!(
            validate_v2(&intent, &limits_v2()),
            RiskDecision::Rejected(expected)
        );
    }

    #[test]
    fn rejects_v2_order_notional_limit() {
        let mut order = intent_v2();
        order.notional = 101.0;
        assert_v2_rejected(order, RejectReason::OrderNotionalExceeded);
    }

    #[test]
    fn rejects_v2_asset_exposure_limit() {
        let mut order = intent_v2();
        order.proposed_asset_exposure = 251.0;
        order.proposed_total_exposure = 300.0;
        assert_v2_rejected(order, RejectReason::AssetExposureExceeded);
    }

    #[test]
    fn rejects_v2_total_exposure_limit() {
        let mut order = intent_v2();
        order.proposed_total_exposure = 501.0;
        assert_v2_rejected(order, RejectReason::TotalExposureExceeded);
    }

    #[test]
    fn rejects_v2_daily_loss_limit() {
        let mut order = intent_v2();
        order.current_daily_loss = 200.0;
        assert_v2_rejected(order, RejectReason::DailyLossExceeded);
    }

    #[test]
    fn rejects_v2_drawdown_limit() {
        let mut order = intent_v2();
        order.current_drawdown_fraction = 0.05;
        assert_v2_rejected(order, RejectReason::DrawdownExceeded);
    }

    #[test]
    fn rejects_v2_minimum_liquidity_limit() {
        let mut order = intent_v2();
        order.pool_liquidity = 1.0;
        assert_v2_rejected(order, RejectReason::InsufficientLiquidity);
    }

    #[test]
    fn rejects_v2_slippage_limit() {
        let mut order = intent_v2();
        order.estimated_slippage_bps = 51.0;
        assert_v2_rejected(order, RejectReason::SlippageExceeded);
    }

    #[test]
    fn rejects_v2_stale_market_data() {
        let mut order = intent_v2();
        order.market_data_age_ms = 2_001;
        assert_v2_rejected(order, RejectReason::StaleMarketData);
    }

    #[test]
    fn reduce_only_exit_is_allowed_during_risk_stop() {
        let mut order = intent_v2();
        order.proposed_asset_exposure = 20.0;
        order.proposed_total_exposure = 60.0;
        order.current_daily_loss = 200.0;
        order.current_drawdown_fraction = 0.05;
        order.reduce_only = true;
        let mut policy = limits_v2();
        policy.trading_paused = true;
        assert_eq!(validate_v2(&order, &policy), RiskDecision::Approved);
    }

    #[test]
    fn reduce_only_order_must_strictly_reduce_exposure() {
        let mut order = intent_v2();
        order.reduce_only = true;
        assert_eq!(
            validate_v2(&order, &limits_v2()),
            RiskDecision::Rejected(RejectReason::InvalidInput)
        );
    }

    #[test]
    fn paused_configuration_rejects_before_other_thresholds() {
        let mut limits = limits_v2();
        limits.trading_paused = true;
        let mut order = intent_v2();
        order.notional = 10_000.0;
        order.market_data_age_ms = 99_999;
        assert_eq!(
            validate_v2(&order, &limits),
            RiskDecision::Rejected(RejectReason::TradingPaused)
        );
    }

    #[test]
    fn invalid_numbers_and_configuration_fail_closed() {
        let mut order = intent_v2();
        order.notional = f64::NAN;
        assert_eq!(
            validate_v2(&order, &limits_v2()),
            RiskDecision::Rejected(RejectReason::InvalidInput)
        );

        let mut policy = limits_v2();
        policy.max_drawdown_fraction = 1.1;
        assert_eq!(
            validate_v2(&intent_v2(), &policy),
            RiskDecision::Rejected(RejectReason::InvalidInput)
        );
    }

    #[test]
    fn shared_v1_request_fixture_deserializes_and_round_trips() {
        let request: RiskCheckRequestV1 =
            serde_json::from_str(REQUEST_FIXTURE).expect("v1 request fixture must parse");
        assert_eq!(request.schema_version, 1);
        request
            .validate_contract()
            .expect("v1 request must validate");
        assert_eq!(
            validate(&request.intent, &request.limits),
            RiskDecision::Rejected(RejectReason::StaleMarketData)
        );
        let actual = serde_json::to_value(request).expect("v1 request must serialize");
        let expected: serde_json::Value =
            serde_json::from_str(REQUEST_FIXTURE).expect("v1 JSON must be valid");
        assert_eq!(actual, expected);
    }

    #[test]
    fn shared_v1_response_fixture_deserializes_and_round_trips() {
        let response: RiskCheckResponseV1 =
            serde_json::from_str(RESPONSE_FIXTURE).expect("v1 response fixture must parse");
        assert!(!response.approved);
        response
            .validate_contract()
            .expect("v1 response must validate");
        let actual = serde_json::to_value(response).expect("v1 response must serialize");
        let expected: serde_json::Value =
            serde_json::from_str(RESPONSE_FIXTURE).expect("v1 JSON must be valid");
        assert_eq!(actual, expected);
    }

    #[test]
    fn shared_v2_fixtures_round_trip_and_match_risk_result() {
        let request: RiskCheckRequestV2 =
            serde_json::from_str(REQUEST_V2_FIXTURE).expect("v2 request fixture must parse");
        assert_eq!(request.schema_version, 2);
        request
            .validate_contract()
            .expect("v2 request must validate");
        assert_eq!(
            validate_v2(&request.intent, &request.limits),
            RiskDecision::Rejected(RejectReason::StaleMarketData)
        );
        let actual = serde_json::to_value(request).expect("v2 request must serialize");
        let expected: serde_json::Value =
            serde_json::from_str(REQUEST_V2_FIXTURE).expect("v2 JSON must be valid");
        assert_eq!(actual, expected);

        let response: RiskCheckResponseV2 =
            serde_json::from_str(RESPONSE_V2_FIXTURE).expect("v2 response fixture must parse");
        assert_eq!(response.reject_reason, Some(RejectReason::StaleMarketData));
        response
            .validate_contract()
            .expect("v2 response must validate");
        let actual = serde_json::to_value(response).expect("v2 response must serialize");
        let expected: serde_json::Value =
            serde_json::from_str(RESPONSE_V2_FIXTURE).expect("v2 JSON must be valid");
        assert_eq!(actual, expected);
    }

    #[test]
    fn rejects_unsupported_v2_schema_version() {
        let request = REQUEST_V2_FIXTURE.replace("\"schema_version\": 2", "\"schema_version\": 3");
        assert!(serde_json::from_str::<RiskCheckRequestV2>(&request).is_err());
    }
}
