//! `wasm-bindgen` surface: thin wrappers over JSON strings and byte arrays. Errors are thrown as the JSON of a `VisualError`.

use crate::error::{VisualError, MALFORMED};
use wasm_bindgen::prelude::*;

fn js(e: VisualError) -> JsError {
    JsError::new(&e.to_json())
}

fn malformed(what: &str) -> JsError {
    js(VisualError::new(
        MALFORMED,
        Some(what),
        "The input could not be read.",
    ))
}

fn parse<T: serde::de::DeserializeOwned>(json: &str, what: &str) -> Result<T, JsError> {
    serde_json::from_str(json).map_err(|_| malformed(what))
}

fn out<T: serde::Serialize>(v: &T) -> Result<String, JsError> {
    serde_json::to_string(v).map_err(|_| {
        js(VisualError::new(
            MALFORMED,
            None,
            "The result could not be written.",
        ))
    })
}

#[inline(never)]
fn resolve_inner(
    visuals_json: &str,
    selected: &[u32],
    features: Option<&[crate::AltFeature]>,
) -> Result<String, JsError> {
    let v: crate::Visuals = parse(visuals_json, "visuals")?;
    out(&crate::resolve_with_alt(&v, selected, features).map_err(js)?)
}

#[wasm_bindgen]
pub fn resolve(visuals_json: &str, selected: &[u32]) -> Result<String, JsError> {
    resolve_inner(visuals_json, selected, None)
}

fn hex_val(b: u8) -> Option<u32> {
    match b {
        b'0'..=b'9' => Some((b - b'0') as u32),
        b'a'..=b'f' => Some((b - b'a' + 10) as u32),
        b'A'..=b'F' => Some((b - b'A' + 10) as u32),
        _ => None,
    }
}

fn ws(b: &[u8], i: &mut usize) {
    while *i < b.len() && matches!(b[*i], b' ' | b'\t' | b'\n' | b'\r') {
        *i += 1;
    }
}

fn jstr_into(s: &str, i: &mut usize, out: &mut String) -> Option<()> {
    out.clear();
    let b = s.as_bytes();
    expect_byte(b, i, b'"')?;
    let mut start = *i;
    while *i < b.len() {
        let c = b[*i];
        if c == b'"' {
            out.push_str(&s[start..*i]);
            *i += 1;
            return Some(());
        }
        if c == b'\\' {
            out.push_str(&s[start..*i]);
            *i += 1;
            let ch = match *b.get(*i)? {
                b'"' => '"',
                b'\\' => '\\',
                b'/' => '/',
                b'n' => '\n',
                b'r' => '\r',
                b't' => '\t',
                b'u' if *i + 4 < b.len() => {
                    let mut cp = 0u32;
                    for _ in 0..4 {
                        *i += 1;
                        cp = (cp << 4) | hex_val(b[*i])?;
                    }
                    char::from_u32(cp)?
                }
                _ => return None,
            };
            out.push(ch);
            *i += 1;
            start = *i;
        } else {
            *i += 1;
        }
    }
    None
}

fn expect_byte(b: &[u8], i: &mut usize, ch: u8) -> Option<()> {
    ws(b, i);
    if *b.get(*i)? != ch {
        return None;
    }
    *i += 1;
    Some(())
}

fn next_item(b: &[u8], i: &mut usize, first: &mut bool, end: u8) -> Option<bool> {
    ws(b, i);
    if *b.get(*i)? == end {
        *i += 1;
        return Some(false);
    }
    if !*first {
        if b[*i] != b',' {
            return None;
        }
        *i += 1;
    }
    *first = false;
    Some(true)
}

fn ju32(b: &[u8], i: &mut usize) -> Option<u32> {
    ws(b, i);
    let mut n = 0u32;
    let mut any = false;
    while *i < b.len() && b[*i].is_ascii_digit() {
        n = n.checked_mul(10)?.checked_add((b[*i] - b'0') as u32)?;
        *i += 1;
        any = true;
    }
    any.then_some(n)
}

fn parse_alt_features(s: &str) -> Option<Vec<crate::AltFeature>> {
    let b = s.as_bytes();
    let mut i = 0;
    expect_byte(b, &mut i, b'[')?;
    let mut out = Vec::new();
    let mut buf = String::new();
    let mut first_feat = true;
    while next_item(b, &mut i, &mut first_feat, b']')? {
        expect_byte(b, &mut i, b'{')?;
        let mut feat = crate::AltFeature {
            code: String::new(),
            name: String::new(),
            kind: crate::AltFeatureKind::SingleChoice,
            options: Vec::new(),
        };
        let mut seen = 0u8;
        let mut first_field = true;
        while next_item(b, &mut i, &mut first_field, b'}')? {
            jstr_into(s, &mut i, &mut buf)?;
            expect_byte(b, &mut i, b':')?;
            match buf.as_str() {
                "code" => {
                    jstr_into(s, &mut i, &mut feat.code)?;
                    seen |= 1;
                }
                "name" => {
                    jstr_into(s, &mut i, &mut feat.name)?;
                    seen |= 2;
                }
                "kind" => {
                    jstr_into(s, &mut i, &mut buf)?;
                    feat.kind = match buf.as_str() {
                        "single_choice" => crate::AltFeatureKind::SingleChoice,
                        "multi_choice" => crate::AltFeatureKind::MultiChoice,
                        "boolean" => crate::AltFeatureKind::Boolean,
                        _ => return None,
                    };
                    seen |= 4;
                }
                "options" => {
                    expect_byte(b, &mut i, b'[')?;
                    let mut first_opt = true;
                    while next_item(b, &mut i, &mut first_opt, b']')? {
                        expect_byte(b, &mut i, b'{')?;
                        let mut opt = crate::AltOption {
                            idx: 0,
                            name: String::new(),
                        };
                        let mut oseen = 0u8;
                        let mut first_of = true;
                        while next_item(b, &mut i, &mut first_of, b'}')? {
                            jstr_into(s, &mut i, &mut buf)?;
                            expect_byte(b, &mut i, b':')?;
                            match buf.as_str() {
                                "idx" => {
                                    opt.idx = ju32(b, &mut i)?;
                                    oseen |= 1;
                                }
                                "name" => {
                                    jstr_into(s, &mut i, &mut opt.name)?;
                                    oseen |= 2;
                                }
                                _ => return None,
                            }
                        }
                        if oseen != 3 {
                            return None;
                        }
                        feat.options.push(opt);
                    }
                    seen |= 8;
                }
                _ => return None,
            }
        }
        if seen != 15 {
            return None;
        }
        out.push(feat);
    }
    Some(out)
}

#[wasm_bindgen]
pub fn resolve_with_alt(
    visuals_json: &str,
    selected: &[u32],
    features_json: &str,
) -> Result<String, JsError> {
    let features = parse_alt_features(features_json).ok_or_else(|| malformed("features"))?;
    resolve_inner(visuals_json, selected, Some(&features))
}

#[wasm_bindgen]
pub fn inspect_svg(bytes: &[u8]) -> Result<String, JsError> {
    out(&crate::inspect_svg(bytes))
}

#[wasm_bindgen]
pub fn inspect_png(bytes: &[u8]) -> Result<String, JsError> {
    out(&crate::inspect_png(bytes))
}

#[wasm_bindgen]
pub fn inspect_jpeg(bytes: &[u8]) -> Result<String, JsError> {
    out(&crate::inspect_jpeg(bytes))
}

#[wasm_bindgen]
pub fn inspect_webp(bytes: &[u8]) -> Result<String, JsError> {
    out(&crate::inspect_webp(bytes))
}

#[wasm_bindgen]
pub fn inspect_picture(bytes: &[u8]) -> Result<String, JsError> {
    out(&crate::inspect_picture(bytes))
}

#[wasm_bindgen]
pub fn check_manifest(input_json: &str) -> Result<String, JsError> {
    let i: crate::CheckInput = parse(input_json, "input")?;
    out(&crate::check_manifest(&i))
}

#[wasm_bindgen]
pub fn version() -> String {
    crate::VERSION.to_string()
}
