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

    const REQUEST_FIXTURE: &str =
        include_str!("../../../contracts/v1/fixtures/risk-check-request.json");
    const RESPONSE_FIXTURE: &str =
        include_str!("../../../contracts/v1/fixtures/risk-check-response.json");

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

    #[test]
    fn shared_request_fixture_deserializes_and_round_trips() {
        let request: RiskCheckRequestV1 =
            serde_json::from_str(REQUEST_FIXTURE).expect("request fixture must parse");
        assert_eq!(request.schema_version, 1);
        assert_eq!(request.request_id, "risk-check-fixture-001");
        request
            .validate_contract()
            .expect("request contract must validate");
        assert_eq!(
            validate(&request.intent, &request.limits),
            RiskDecision::Approved
        );

        let actual = serde_json::to_value(request).expect("request must serialize");
        let expected: serde_json::Value =
            serde_json::from_str(REQUEST_FIXTURE).expect("fixture must be valid JSON");
        assert_eq!(actual, expected);
    }

    #[test]
    fn shared_response_fixture_deserializes_and_round_trips() {
        let response: RiskCheckResponseV1 =
            serde_json::from_str(RESPONSE_FIXTURE).expect("response fixture must parse");
        assert_eq!(response.schema_version, 1);
        assert_eq!(response.request_id, "risk-check-fixture-001");
        assert!(!response.approved);
        assert_eq!(response.reject_reason, Some(RejectReason::StaleMarketData));
        response
            .validate_contract()
            .expect("response contract must validate");

        let actual = serde_json::to_value(response).expect("response must serialize");
        let expected: serde_json::Value =
            serde_json::from_str(RESPONSE_FIXTURE).expect("fixture must be valid JSON");
        assert_eq!(actual, expected);
    }

    #[test]
    fn rejects_unknown_contract_schema_version() {
        let request = REQUEST_FIXTURE.replace("\"schema_version\": 1", "\"schema_version\": 2");
        assert!(serde_json::from_str::<RiskCheckRequestV1>(&request).is_err());
    }

    #[test]
    fn rejects_inconsistent_decision_response() {
        let response = RiskCheckResponseV1 {
            schema_version: 1,
            request_id: "bad-response".to_owned(),
            approved: true,
            reject_reason: Some(RejectReason::InvalidInput),
            evaluated_at_ms: 1,
        };
        assert!(response.validate_contract().is_err());
    }
}
