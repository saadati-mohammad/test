//! Single-request JSON process boundary for the independent risk engine.
//! This executable intentionally has no network, wallet, signing or broadcast
//! dependencies. It emits exactly one JSON response on stdout.

use risk_engine::{validate_v2, RiskCheckRequestV2, RiskCheckResponseV2, RiskDecision};
use std::io::{self, Read};
use std::process::ExitCode;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_REQUEST_BYTES: u64 = 1_048_576;

fn now_ms() -> u64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    u64::try_from(millis).unwrap_or(u64::MAX).max(1)
}

fn run() -> Result<(), String> {
    let mut input = String::new();
    io::stdin()
        .take(MAX_REQUEST_BYTES + 1)
        .read_to_string(&mut input)
        .map_err(|_| "failed to read request from stdin".to_owned())?;

    if input.len() as u64 > MAX_REQUEST_BYTES {
        return Err("request exceeds maximum size".to_owned());
    }

    let request: RiskCheckRequestV2 =
        serde_json::from_str(&input).map_err(|_| "invalid risk request JSON".to_owned())?;
    request
        .validate_contract()
        .map_err(|_| "risk request contract validation failed".to_owned())?;

    let decision = validate_v2(&request.intent, &request.limits);
    let (approved, reject_reason) = match decision {
        RiskDecision::Approved => (true, None),
        RiskDecision::Rejected(reason) => (false, Some(reason)),
    };
    let response = RiskCheckResponseV2 {
        schema_version: 2,
        request_id: request.request_id,
        approved,
        reject_reason,
        evaluated_at_ms: now_ms(),
    };
    let serialized = serde_json::to_string(&response)
        .map_err(|_| "failed to serialize risk response".to_owned())?;
    println!("{serialized}");
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
