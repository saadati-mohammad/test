use serde_json::Value;
use std::io::Write;
use std::process::{Command, Stdio};

const REQUEST_FIXTURE: &str =
    include_str!("../../../contracts/v2/fixtures/risk-check-request.json");

fn run_cli(input: &str) -> std::process::Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_risk-engine"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("risk-engine binary must start");
    let mut stdin = child.stdin.take().expect("stdin must be piped");
    stdin
        .write_all(input.as_bytes())
        .expect("request must be written to stdin");
    drop(stdin);
    child.wait_with_output().expect("child must finish")
}

#[test]
fn cli_returns_versioned_decision_for_shared_fixture() {
    let output = run_cli(REQUEST_FIXTURE);
    assert!(output.status.success());
    let response: Value =
        serde_json::from_slice(&output.stdout).expect("stdout must contain JSON only");
    assert_eq!(response["schema_version"], 2);
    assert_eq!(response["request_id"], "risk-check-v2-fixture-001");
    assert!(!response["approved"].as_bool().unwrap_or(true));
    assert_eq!(response["reject_reason"], "stale_market_data");
    assert!(response["evaluated_at_ms"].as_u64().unwrap_or_default() > 0);
    assert!(output.stderr.is_empty());
}

#[test]
fn cli_rejects_malformed_or_unsupported_contract() {
    let unsupported = REQUEST_FIXTURE.replace("\"schema_version\": 2", "\"schema_version\": 3");
    let output = run_cli(&unsupported);
    assert!(!output.status.success());
    assert!(output.stdout.is_empty());
    assert!(!output.stderr.is_empty());
}
