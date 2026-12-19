//! Dynamic alt text expansion and template validation (feature 025).
//! Pure: no clock, no randomness, no floating point, minimal allocations for Wasm size.

use serde::Deserialize;

pub const MAX_ALT_CHARS: usize = 250;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AltFeatureKind {
    SingleChoice,
    MultiChoice,
    Boolean,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AltOption {
    pub idx: u32,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AltFeature {
    pub code: String,
    pub name: String,
    pub kind: AltFeatureKind,
    pub options: Vec<AltOption>,
}

/// Validates an alt template's syntax, length, control characters, and referenced feature codes.
pub fn validate_alt_template(template: &str, features: &[AltFeature]) -> Result<(), String> {
    if template.is_empty() || template.chars().count() > MAX_ALT_CHARS {
        return Err("The alt template must be 1 to 250 characters long.".into());
    }
    if template.chars().any(|c| c.is_control()) {
        return Err("The alt template cannot contain control characters.".into());
    }
    let bytes = template.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'{' {
            let Some(rel_end) = template[i + 1..].find('}') else {
                return Err("The alt template has an unclosed placeholder '{'.".into());
            };
            let inner = &template[i + 1..i + 1 + rel_end];
            if inner.is_empty() {
                return Err("The alt template has an empty placeholder '{}'.".into());
            }
            if inner.contains('{') {
                return Err("The alt template has a nested '{' inside a placeholder.".into());
            }
            let code = match inner.find('|') {
                Some(pipe) => {
                    if inner[pipe + 1..].contains('|') {
                        return Err("The alt template placeholder has more than one '|'.".into());
                    }
                    &inner[..pipe]
                }
                None => inner,
            };
            if code.is_empty() {
                return Err("The alt template has a placeholder without a feature code.".into());
            }
            if !features.iter().any(|f| f.code == code) {
                let mut msg =
                    String::from("The alt template names an unknown or unsupported feature '");
                msg.push_str(code);
                msg.push_str("'.");
                return Err(msg);
            }
            i = i + 1 + rel_end + 1;
        } else if bytes[i] == b'}' {
            return Err("The alt template has an unmatched '}'.".into());
        } else {
            i += 1;
        }
    }
    Ok(())
}

fn feature_value_into(f: &AltFeature, selected: &[u32], out: &mut String) -> bool {
    match f.kind {
        AltFeatureKind::SingleChoice => {
            if let Some(o) = f.options.iter().find(|o| selected.contains(&o.idx)) {
                out.push_str(&o.name);
                return true;
            }
            false
        }
        AltFeatureKind::Boolean => {
            if f.options.len() >= 2 && selected.contains(&f.options[1].idx) {
                out.push_str(&f.name);
                return true;
            }
            false
        }
        AltFeatureKind::MultiChoice => {
            let mut count = 0usize;
            for o in &f.options {
                if selected.contains(&o.idx) {
                    count += 1;
                }
            }
            if count == 0 {
                return false;
            }
            let mut seen = 0usize;
            for o in &f.options {
                if selected.contains(&o.idx) {
                    if seen > 0 {
                        out.push_str(if seen + 1 == count { " and " } else { ", " });
                    }
                    out.push_str(&o.name);
                    seen += 1;
                }
            }
            true
        }
    }
}

fn byte_pos(s: &str, needle: u8) -> Option<usize> {
    s.as_bytes().iter().position(|&b| b == needle)
}

fn expand_fragment(
    frag: &str,
    selected: &[u32],
    features: &[AltFeature],
    out: &mut String,
) -> bool {
    let bytes = frag.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'{' {
            let Some(rel_end) = byte_pos(&frag[i + 1..], b'}') else {
                out.push_str(&frag[i..]);
                break;
            };
            let inner = &frag[i + 1..i + 1 + rel_end];
            let (code, fallback) = match byte_pos(inner, b'|') {
                Some(p) => (&inner[..p], Some(&inner[p + 1..])),
                None => (inner, None),
            };
            let matched = features
                .iter()
                .find(|f| f.code == code)
                .is_some_and(|f| feature_value_into(f, selected, out));
            if !matched {
                match fallback {
                    Some(fb) => out.push_str(fb),
                    None => return false,
                }
            }
            i += 2 + rel_end;
        } else {
            let next = byte_pos(&frag[i..], b'{').map_or(frag.len(), |p| i + p);
            out.push_str(&frag[i..next]);
            i = next;
        }
    }
    true
}

fn clean_spaces_into(s: &str, out: &mut String) {
    out.clear();
    let mut prev_space = true;
    for ch in s.chars() {
        if ch.is_control() {
            continue;
        }
        if ch == ' ' {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
}

fn trim_end(s: &mut String, a: char, b: char) {
    while s.ends_with(a) || s.ends_with(b) {
        s.pop();
    }
}

/// Expands `template` against `selected` option indexes using `features`.
pub fn alt_text(template: &str, selected: &[u32], features: &[AltFeature]) -> String {
    let mut res = String::new();
    let mut raw = String::new();
    let mut clean = String::new();
    let mut prev_colon = false;

    let bytes = template.as_bytes();
    let mut start = 0;
    let mut last_colon = None;
    let mut in_brace = false;
    for i in 0..=bytes.len() {
        let is_sep = if i == bytes.len() {
            true
        } else {
            match bytes[i] {
                b'{' => {
                    in_brace = true;
                    false
                }
                b'}' => {
                    in_brace = false;
                    false
                }
                b':' if !in_brace => {
                    last_colon = Some(i);
                    false
                }
                b',' => !in_brace,
                _ => false,
            }
        };
        if !is_sep {
            continue;
        }
        let seg_colon = last_colon.take();
        let seg = &template[start..i];
        let seg_start = start;
        start = i + 1;

        raw.clear();
        let (first, rest) = match seg_colon {
            Some(c) => {
                let rel = c - seg_start;
                (&seg[..=rel], Some(&seg[rel + 1..]))
            }
            None => (seg, None),
        };
        if !expand_fragment(first, selected, features, &mut raw) {
            continue;
        }
        let is_colon_prefix =
            rest.is_some_and(|b| !expand_fragment(b, selected, features, &mut raw));

        clean_spaces_into(&raw, &mut clean);
        if clean.is_empty() {
            continue;
        }
        if !res.is_empty() {
            res.push_str(if prev_colon { " " } else { ", " });
        }
        res.push_str(&clean);
        prev_colon = is_colon_prefix;
    }

    if prev_colon {
        trim_end(&mut res, ':', ' ');
    }
    trim_end(&mut res, ',', ' ');
    let b = res.as_bytes();
    let mut lead = 0;
    while lead < b.len() && (b[lead] == b',' || b[lead] == b' ') {
        lead += 1;
    }
    if lead > 0 {
        res = res[lead..].to_string();
    }
    if let Some((byte_end, _)) = res.char_indices().nth(MAX_ALT_CHARS) {
        let mut cut = byte_end;
        while cut > 0 && res.as_bytes()[cut - 1] != b' ' {
            cut -= 1;
        }
        res.truncate(if cut > 1 { cut - 1 } else { byte_end });
        trim_end(&mut res, ' ', ',');
    }
    res
}
