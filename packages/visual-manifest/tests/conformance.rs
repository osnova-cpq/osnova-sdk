//! The shared conformance table (tests/conformance.json): replayed here, by Node against the npm package and by the Admin UI.
use serde_json::Value;
use visual_manifest::*;

fn table() -> Value {
    serde_json::from_str(include_str!("conformance.json")).unwrap()
}

#[test]
fn every_resolution_case_matches_the_independent_reference() {
    let t = table();
    let cases = t["resolve"].as_array().unwrap();
    assert!(cases.len() >= 10, "{} cases", cases.len());
    for c in cases {
        let v: Visuals = serde_json::from_value(c["visuals"].clone()).unwrap();
        let sel: Vec<u32> = c["selected"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_u64().unwrap() as u32)
            .collect();
        let got = resolve(&v, &sel).unwrap();
        assert_eq!(
            serde_json::to_value(&got).unwrap(),
            c["expected"],
            "{}",
            c["name"]
        );
    }
}

#[test]
fn every_picture_case_gets_the_recorded_kind_and_verdict() {
    use base64_lite::decode;
    let t = table();
    let cases = t["pictures"].as_array().unwrap();
    assert!(cases.len() >= 30, "{} cases", cases.len());
    for c in cases {
        let bytes = decode(c["bytes_b64"].as_str().unwrap());
        let r = inspect_picture(&bytes);
        let name = c["name"].as_str().unwrap();
        assert_eq!(r.kind.map(|k| k.as_str()), c["kind"].as_str(), "{name}");
        assert_eq!(
            r.inspection.ok,
            c["ok"].as_bool().unwrap(),
            "{name}: {:?}",
            r.inspection.problems
        );
        if let Some(code) = c["code"].as_str() {
            assert_eq!(
                r.inspection.problems.first().map(|p| p.code),
                Some(code),
                "{name}"
            );
        }
    }
}

#[test]
fn every_alt_case_matches_the_independent_reference() {
    let t = table();
    let cases = t["alt"].as_array().unwrap();
    assert!(cases.len() >= 60, "{} cases", cases.len());
    for c in cases {
        let template = c["template"].as_str().unwrap();
        let selected: Vec<u32> = c["selected"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_u64().unwrap() as u32)
            .collect();
        let features: Vec<AltFeature> = serde_json::from_value(c["features"].clone()).unwrap();
        let got = alt_text(template, &selected, &features);
        assert_eq!(got, c["expected"].as_str().unwrap(), "{}", c["name"]);
    }
}

mod base64_lite {
    pub fn decode(s: &str) -> Vec<u8> {
        let val = |c: u8| match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            _ => 63,
        };
        let mut out = Vec::new();
        let bytes: Vec<u8> = s.bytes().filter(|c| *c != b'=').collect();
        for chunk in bytes.chunks(4) {
            let v: Vec<u8> = chunk.iter().map(|c| val(*c)).collect();
            let n = v.iter().fold(0u32, |a, x| (a << 6) | *x as u32) << (6 * (4 - v.len()));
            let b = n.to_be_bytes();
            out.extend_from_slice(&b[1..v.len()]);
        }
        out
    }
}

fn assert_no_undocumented_visuals_members(val: &serde_json::Value) -> Result<(), String> {
    const ALLOWED: &[&str] = &["schema", "media", "combination_views"];
    let obj = val.as_object().ok_or("visuals must be an object")?;
    for k in obj.keys() {
        if !ALLOWED.contains(&k.as_str()) {
            return Err(format!("undocumented visuals member: {k}"));
        }
    }
    Ok(())
}

#[test]
fn unknown_member_on_visuals_is_accepted() {
    let raw = r#"{
        "schema": 2,
        "media": [],
        "combination_views": [],
        "future_feature": { "nested": [1, 2, 3] }
    }"#;
    let parsed: Visuals = serde_json::from_str(raw).expect("Visuals must accept unknown members");
    let resolved = resolve(&parsed, &[]).expect("resolve must succeed");
    assert!(resolved.combination_views.is_empty());
}

#[test]
fn strict_test_helper_rejects_undocumented_visuals_members() {
    let t = table();
    for c in t["resolve"].as_array().unwrap() {
        assert_no_undocumented_visuals_members(&c["visuals"])
            .unwrap_or_else(|e| panic!("{}: {e}", c["name"]));
    }
    let bad: serde_json::Value = serde_json::json!({
        "schema": 2,
        "media": [],
        "combination_views": [],
        "extra": 1
    });
    assert!(assert_no_undocumented_visuals_members(&bad).is_err());
}
