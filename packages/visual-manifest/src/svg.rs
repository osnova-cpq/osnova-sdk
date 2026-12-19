//! The safe SVG subset (contracts/svg-safe-subset.md): an allow-list of elements, attributes and `style` declarations,
//! same-file references only, bounded size. A file is accepted or refused, never rewritten.

use crate::model::*;
use roxmltree::{Document, Node, NodeId, NodeType, ParsingOptions};
use std::collections::{BTreeMap, BTreeSet};

pub const SVG_NS: &str = "http://www.w3.org/2000/svg";
const XLINK_NS: &str = "http://www.w3.org/1999/xlink";
const XML_NS: &str = "http://www.w3.org/XML/1998/namespace";
const INKSCAPE_NS: &str = "http://www.inkscape.org/namespaces/inkscape";
const SODIPODI_NS: &str = "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd";

const ELEMENTS: &[&str] = &[
    "svg",
    "g",
    "defs",
    "title",
    "desc",
    "symbol",
    "use",
    "path",
    "rect",
    "circle",
    "ellipse",
    "line",
    "polyline",
    "polygon",
    "text",
    "tspan",
    "linearGradient",
    "radialGradient",
    "stop",
    "clipPath",
    "mask",
    "marker",
    "pattern",
    "metadata",
];

const PRESENTATION: &[&str] = &[
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-dasharray",
    "stroke-dashoffset",
    "opacity",
    "display",
    "visibility",
    "stop-color",
    "stop-opacity",
    "clip-path",
    "clip-rule",
    "mask",
    "marker-start",
    "marker-mid",
    "marker-end",
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "text-anchor",
    "dominant-baseline",
    "letter-spacing",
    "vector-effect",
];

const OTHER_ATTRIBUTES: &[&str] = &[
    "id",
    "class",
    "version",
    "viewBox",
    "width",
    "height",
    "preserveAspectRatio",
    "x",
    "y",
    "x1",
    "y1",
    "x2",
    "y2",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "fx",
    "fy",
    "d",
    "points",
    "dx",
    "dy",
    "transform",
    "gradientTransform",
    "gradientUnits",
    "patternTransform",
    "patternUnits",
    "patternContentUnits",
    "clipPathUnits",
    "maskUnits",
    "maskContentUnits",
    "markerWidth",
    "markerHeight",
    "markerUnits",
    "refX",
    "refY",
    "orient",
    "offset",
    "spreadMethod",
    "textLength",
    "lengthAdjust",
    "style",
];

/// Elements that may carry a same-file `href`.
const HREF_ELEMENTS: &[&str] = &["use", "linearGradient", "radialGradient", "pattern"];

fn p(code: &'static str, location: &str, detail: impl Into<String>) -> Problem {
    Problem::new(code, location, detail)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_TARGET
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':'))
}

/// Every `url(` in a value must be `url(#id)` (quotes tolerated).
fn urls_are_local(value: &str) -> bool {
    let mut rest = value;
    while let Some(i) = rest.to_ascii_lowercase().find("url(") {
        let after = &rest[i + 4..];
        let Some(end) = after.find(')') else {
            return false;
        };
        let inner = after[..end].trim().trim_matches(|c| c == '"' || c == '\'');
        if !inner.starts_with('#') || inner.len() < 2 {
            return false;
        }
        rest = &after[end + 1..];
    }
    true
}

fn forbidden_scheme(value: &str) -> bool {
    let v = value.to_ascii_lowercase();
    [
        "javascript:",
        "data:",
        "http:",
        "https:",
        "file:",
        "vbscript:",
        "@import",
        "expression(",
    ]
    .iter()
    .any(|s| v.contains(s))
}

/// Split a `style` attribute into `(property, value)` declarations; `None` if it cannot be read safely.
pub(crate) fn style_declarations(style: &str) -> Option<Vec<(String, String)>> {
    let mut out = Vec::new();
    for part in style.split(';') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let (k, v) = part.split_once(':')?;
        out.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
    }
    Some(out)
}

fn kind_of(tag: &str) -> &'static str {
    match tag {
        "g" => "group",
        "text" | "tspan" => "text",
        _ => "shape",
    }
}

fn is_editor_ns(ns: Option<&str>) -> bool {
    matches!(ns, Some(INKSCAPE_NS) | Some(SODIPODI_NS))
}

/// Parse with the project's limits. The error says why in the problem vocabulary.
pub(crate) fn parse(bytes: &[u8]) -> Result<(String, ()), Problem> {
    if bytes.len() as u64 > MAX_SVG_BYTES {
        return Err(p(
            "VISUAL_ASSET_TOO_LARGE",
            "file",
            "The drawing is larger than 5 MB.",
        ));
    }
    let text = std::str::from_utf8(bytes).map_err(|_| {
        p(
            "VISUAL_SVG_INVALID",
            "file",
            "The file is not valid UTF-8 text.",
        )
    })?;
    Ok((text.trim_start_matches('\u{feff}').to_string(), ()))
}

pub(crate) fn options<'a>() -> ParsingOptions<'a> {
    ParsingOptions {
        allow_dtd: false,
        nodes_limit: (MAX_SVG_ELEMENTS as u32) * 4,
        ..ParsingOptions::default()
    }
}

const MAX_SVG_ATTRS: usize = 64;
const MAX_USE_DEPTH: u8 = 8;
const MAX_SVG_PATTERNS: usize = 64;
const MAX_PATTERN_DIM: u64 = 4096;

fn valid_pattern_dim(raw: &str) -> bool {
    let mut s = raw.trim();
    for unit in ["px", "pt", "pc", "mm", "cm", "in", "em", "ex", "%"] {
        if let Some(stripped) = s.strip_suffix(unit) {
            s = stripped.trim_end();
            break;
        }
    }
    if s.is_empty() || s.starts_with('+') || s.starts_with('-') {
        return false;
    }
    let (int_s, frac_s) = match s.split_once('.') {
        Some((i, f)) => (i, f),
        None => (s, ""),
    };
    if (int_s.is_empty() && frac_s.is_empty())
        || !int_s.bytes().all(|b| b.is_ascii_digit())
        || !frac_s.bytes().all(|b| b.is_ascii_digit())
    {
        return false;
    }
    if !int_s.bytes().any(|b| b != b'0') && !frac_s.bytes().any(|b| b != b'0') {
        return false;
    }
    let int_val = if int_s.is_empty() {
        0u64
    } else {
        match int_s.parse::<u64>() {
            Ok(v) => v,
            Err(_) => return false,
        }
    };
    int_val < MAX_PATTERN_DIM || (int_val == MAX_PATTERN_DIM && frac_s.bytes().all(|b| b == b'0'))
}

fn use_target<'a>(node: &'a Node<'a, 'a>) -> Option<&'a str> {
    node.attribute("href")
        .or_else(|| node.attribute((XLINK_NS, "href")))
        .and_then(|v| v.strip_prefix('#'))
        .filter(|s| !s.is_empty())
}

fn eval_use(
    node: &Node,
    id_nodes: &BTreeMap<&str, NodeId>,
    visiting: &mut Vec<NodeId>,
    memo: &mut BTreeMap<u32, (usize, u8)>,
) -> Result<(usize, u8), Problem> {
    let Some(target_id) = use_target(node).and_then(|t| id_nodes.get(t).copied()) else {
        return Ok((0, 1));
    };
    if visiting.contains(&target_id) || node.ancestors().any(|a| a.id() == target_id) {
        return Err(p(
            "VISUAL_SVG_INVALID",
            "element use",
            "A use element forms a cycle.",
        ));
    }
    let (c, d) = if let Some(&cached) = memo.get(&target_id.get()) {
        cached
    } else {
        visiting.push(target_id);
        let target_node = node.document().get_node(target_id).unwrap();
        let res = eval_node(target_node, id_nodes, visiting, memo);
        visiting.pop();
        res?
    };
    let depth = 1u8.saturating_add(d);
    if depth > MAX_USE_DEPTH {
        return Err(p(
            "VISUAL_SVG_TOO_COMPLEX",
            "element use",
            "Use elements are nested too deeply.",
        ));
    }
    Ok((c, depth))
}

fn eval_node(
    node: Node,
    id_nodes: &BTreeMap<&str, NodeId>,
    visiting: &mut Vec<NodeId>,
    memo: &mut BTreeMap<u32, (usize, u8)>,
) -> Result<(usize, u8), Problem> {
    let ns = node.tag_name().namespace();
    let name = node.tag_name().name();
    if !node.is_element() || is_editor_ns(ns) || ns != Some(SVG_NS) || name == "metadata" {
        return Ok((0, 0));
    }
    if name == "use" {
        let (sub_count, sub_depth) = eval_use(&node, id_nodes, visiting, memo)?;
        return Ok((1usize.saturating_add(sub_count), sub_depth));
    }
    if let Some(&cached) = memo.get(&node.id().get()) {
        return Ok(cached);
    }
    let mut count = 1usize;
    let mut max_depth = 0u8;
    for child in node.children() {
        let (c, d) = eval_node(child, id_nodes, visiting, memo)?;
        count = count.saturating_add(c);
        if d > max_depth {
            max_depth = d;
        }
        if count > MAX_SVG_ELEMENTS {
            return Err(p(
                "VISUAL_SVG_TOO_COMPLEX",
                "file",
                "The drawing expands to too many elements.",
            ));
        }
    }
    memo.insert(node.id().get(), (count, max_depth));
    Ok((count, max_depth))
}

/// Reject elements with excessive attributes before roxmltree builds its DOM.
fn check_attr_cap(text: &str) -> Result<(), Problem> {
    let b = text.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'<' {
            i += 1;
            continue;
        }
        if b[i..].starts_with(b"<!--") {
            i = match b[i + 4..].windows(3).position(|w| w == b"-->") {
                Some(p) => i + 4 + p + 3,
                None => return Ok(()),
            };
            continue;
        }
        if b[i..].starts_with(b"<![CDATA[") {
            i = match b[i + 9..].windows(3).position(|w| w == b"]]>") {
                Some(p) => i + 9 + p + 3,
                None => return Ok(()),
            };
            continue;
        }
        i += 1;
        if i >= b.len() {
            break;
        }
        if matches!(b[i], b'/' | b'!' | b'?') {
            while i < b.len() && b[i] != b'>' {
                if matches!(b[i], b'"' | b'\'') {
                    let q = b[i];
                    i += 1;
                    while i < b.len() && b[i] != q {
                        i += 1;
                    }
                }
                i += 1;
            }
            i += 1;
            continue;
        }
        let mut attrs = 0usize;
        while i < b.len() && b[i] != b'>' {
            if matches!(b[i], b'"' | b'\'') {
                let q = b[i];
                i += 1;
                while i < b.len() && b[i] != q {
                    i += 1;
                }
            } else if b[i] == b'=' {
                attrs += 1;
                if attrs > MAX_SVG_ATTRS {
                    return Err(p(
                        "VISUAL_SVG_TOO_COMPLEX",
                        "file",
                        "An element has too many attributes.",
                    ));
                }
            }
            i += 1;
        }
        i += 1;
    }
    Ok(())
}

/// Inspect an SVG: refuse anything outside the safe subset, list the targets, count what the renderer must carry.
pub fn inspect_svg(bytes: &[u8]) -> Inspection {
    let mut r = Inspection {
        bytes: bytes.len() as u64,
        ..Default::default()
    };
    let (text, _) = match parse(bytes) {
        Ok(t) => t,
        Err(e) => {
            r.problems.push(e);
            return r.finish();
        }
    };
    if let Err(e) = check_attr_cap(&text) {
        r.problems.push(e);
        return r.finish();
    }
    let doc = match Document::parse_with_options(&text, options()) {
        Ok(d) => d,
        Err(roxmltree::Error::NodesLimitReached) => {
            r.problems.push(p(
                "VISUAL_SVG_TOO_COMPLEX",
                "file",
                "The drawing has too many elements.",
            ));
            return r.finish();
        }
        Err(roxmltree::Error::DtdDetected) => {
            r.problems.push(p(
                "VISUAL_SVG_INVALID",
                "file",
                "A document type declaration is not allowed.",
            ));
            return r.finish();
        }
        Err(_) => {
            r.problems.push(p(
                "VISUAL_SVG_INVALID",
                "file",
                "The file is not well-formed XML.",
            ));
            return r.finish();
        }
    };
    let root = doc.root_element();
    if root.tag_name().namespace() != Some(SVG_NS) || root.tag_name().name() != "svg" {
        r.problems.push(p(
            "VISUAL_SVG_INVALID",
            "svg",
            "The root element must be an svg element in the SVG namespace.",
        ));
        return r.finish();
    }
    if root.attribute("viewBox").is_none()
        && !(root.attribute("width").is_some() && root.attribute("height").is_some())
    {
        r.problems.push(p(
            "VISUAL_SVG_INVALID",
            "svg",
            "The drawing has no size: add a viewBox or a width and a height.",
        ));
    }

    let mut ids: BTreeSet<String> = BTreeSet::new();
    let mut seen_dup: BTreeSet<String> = BTreeSet::new();
    let mut hrefs: Vec<(String, String)> = Vec::new();
    let mut families: BTreeSet<String> = BTreeSet::new();
    let mut id_nodes: BTreeMap<&str, NodeId> = BTreeMap::new();
    let mut use_nodes: Vec<NodeId> = Vec::new();
    let mut elements = 0usize;
    let mut patterns = 0usize;
    let mut too_deep = false;

    for node in doc.descendants() {
        match node.node_type() {
            NodeType::Root | NodeType::Text => continue,
            NodeType::Comment => continue,
            NodeType::PI => {
                r.problems.push(p(
                    "VISUAL_SVG_ELEMENT_NOT_ALLOWED",
                    "file",
                    "A processing instruction is not allowed.",
                ));
                continue;
            }
            NodeType::Element => {}
        }
        if r.problems.len() >= 50 {
            break;
        }
        // metadata and editor namespaces are inert: skip them and everything inside
        let ns = node.tag_name().namespace();
        let name = node.tag_name().name();
        if node.ancestors().skip(1).any(|a| {
            a.is_element()
                && (a.has_tag_name((SVG_NS, "metadata")) || is_editor_ns(a.tag_name().namespace()))
        }) {
            continue;
        }
        if is_editor_ns(ns) {
            continue;
        }
        if ns != Some(SVG_NS) || !ELEMENTS.contains(&name) {
            let shown = if ns == Some(SVG_NS) {
                name.to_string()
            } else {
                node.tag_name().name().to_string()
            };
            r.problems.push(p(
                "VISUAL_SVG_ELEMENT_NOT_ALLOWED",
                &format!("element {shown}"),
                format!("The element {shown} is not allowed."),
            ));
            continue;
        }
        if name == "metadata" {
            continue;
        }
        elements += 1;
        if node.ancestors().count() > MAX_SVG_DEPTH + 1 {
            r.problems.push(p(
                "VISUAL_SVG_INVALID",
                &format!("element {name}"),
                "The drawing is nested too deeply.",
            ));
            too_deep = true;
            break;
        }
        if name == "use" {
            use_nodes.push(node.id());
        } else if name == "pattern" {
            patterns += 1;
            if patterns > MAX_SVG_PATTERNS {
                r.problems.push(p(
                    "VISUAL_SVG_TOO_COMPLEX",
                    "element pattern",
                    "The drawing has too many pattern elements.",
                ));
            }
            if !node.attribute("width").is_some_and(valid_pattern_dim)
                || !node.attribute("height").is_some_and(valid_pattern_dim)
            {
                r.problems.push(p(
                    "VISUAL_SVG_INVALID",
                    "element pattern",
                    "A pattern must have a positive, bounded width and height.",
                ));
            }
        }
        check_attributes(
            &node,
            name,
            &mut r,
            &mut ids,
            &mut seen_dup,
            &mut hrefs,
            &mut families,
        );
        if let Some(id) = node.attribute("id") {
            if !id.is_empty() {
                if valid_id(id) {
                    id_nodes.entry(id).or_insert(node.id());
                }
                let hidden_attr = node.attribute("display") == Some("none");
                let hidden_style = node
                    .attribute("style")
                    .and_then(style_declarations)
                    .is_some_and(|d| d.iter().any(|(k, v)| k == "display" && v == "none"));
                if hidden_attr || hidden_style {
                    r.notes.push(p(
                        "VISUAL_SVG_STYLE_HIDDEN",
                        &format!("element {id}"),
                        "The element starts hidden in the drawing itself.",
                    ));
                }
                r.targets.push(Target {
                    id: id.to_string(),
                    kind: kind_of(name).to_string(),
                });
            }
        }
    }
    if elements > MAX_SVG_ELEMENTS {
        r.problems.push(p(
            "VISUAL_SVG_TOO_COMPLEX",
            "file",
            "The drawing has too many elements.",
        ));
    } else if !too_deep && !use_nodes.is_empty() {
        let mut visiting = Vec::new();
        let mut memo = BTreeMap::new();
        let mut total_expanded = elements;
        for uid in use_nodes {
            let unode = doc.get_node(uid).unwrap();
            match eval_use(&unode, &id_nodes, &mut visiting, &mut memo) {
                Ok((c, _)) => {
                    total_expanded = total_expanded.saturating_add(c);
                    if total_expanded > MAX_SVG_ELEMENTS {
                        r.problems.push(p(
                            "VISUAL_SVG_TOO_COMPLEX",
                            "file",
                            "The drawing expands to too many elements.",
                        ));
                        break;
                    }
                }
                Err(prob) => {
                    r.problems.push(prob);
                    break;
                }
            }
        }
    }
    for (from, to) in &hrefs {
        if !to.starts_with('#') || to.len() < 2 {
            r.problems.push(p(
                "VISUAL_SVG_EXTERNAL_REFERENCE",
                &format!("element {from}"),
                "A reference must point to an element of the same file.",
            ));
        }
    }
    for fam in families {
        if !matches!(fam.as_str(), "libertinus serif" | "serif") {
            r.notes.push(p(
                "VISUAL_SVG_FONT_FALLBACK",
                "file",
                format!("Text in the font {fam} is drawn with the quote's own font."),
            ));
        }
    }
    r.elements = elements as u64;
    for i in 1..r.targets.len() {
        let mut j = i;
        while j > 0 && r.targets[j - 1].id > r.targets[j].id {
            r.targets.swap(j - 1, j);
            j -= 1;
        }
    }
    r.finish()
}

fn check_attributes(
    node: &Node,
    name: &str,
    r: &mut Inspection,
    ids: &mut BTreeSet<String>,
    seen_dup: &mut BTreeSet<String>,
    hrefs: &mut Vec<(String, String)>,
    families: &mut BTreeSet<String>,
) {
    let place = format!("element {name}");
    for a in node.attributes() {
        let ans = a.namespace();
        let an = a.name();
        if is_editor_ns(ans) {
            continue;
        }
        let value = a.value();
        if ans == Some(XLINK_NS) && an == "href" || ans.is_none() && an == "href" {
            if !HREF_ELEMENTS.contains(&name) {
                r.problems.push(p(
                    "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                    &place,
                    format!("The attribute href is not allowed on {name}."),
                ));
            } else {
                hrefs.push((name.to_string(), value.to_string()));
            }
            continue;
        }
        if ans == Some(XML_NS) && an == "space" {
            continue;
        }
        if ans.is_some() {
            r.problems.push(p(
                "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                &place,
                format!("The attribute {an} in another namespace is not allowed."),
            ));
            continue;
        }
        if an.starts_with("on") && an.len() > 2 && an.chars().all(|c| c.is_ascii_lowercase()) {
            r.problems.push(p(
                "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                &place,
                format!("The event attribute {an} is not allowed."),
            ));
            continue;
        }
        if !PRESENTATION.contains(&an) && !OTHER_ATTRIBUTES.contains(&an) {
            r.problems.push(p(
                "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                &place,
                format!("The attribute {an} is not allowed."),
            ));
            continue;
        }
        if an == "id" {
            if !valid_id(value) {
                r.problems.push(p(
                    "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                    &place,
                    "An id uses letters, digits, - _ . : only.",
                ));
            } else if !ids.insert(value.to_string()) && seen_dup.insert(value.to_string()) {
                r.problems.push(p(
                    "VISUAL_SVG_DUPLICATE_ID",
                    &format!("id {value}"),
                    format!("The id {value} is used more than once."),
                ));
            }
            continue;
        }
        if an == "style" {
            if value.len() > 1_000 {
                r.problems.push(p(
                    "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                    &place,
                    "A style attribute is limited to 1,000 characters.",
                ));
                continue;
            }
            if value.contains('\\') {
                r.problems.push(p(
                    "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                    &place,
                    "Escapes in a style attribute are not allowed.",
                ));
                continue;
            }
            if value.contains("/*") {
                r.problems.push(p(
                    "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                    &place,
                    "Comments in a style attribute are not allowed.",
                ));
                continue;
            }
            if forbidden_scheme(value) || !urls_are_local(value) {
                r.problems.push(p(
                    "VISUAL_SVG_EXTERNAL_REFERENCE",
                    &place,
                    "A style refers to something outside the file.",
                ));
                continue;
            }
            match style_declarations(value) {
                None => r.problems.push(p(
                    "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                    &place,
                    "The style attribute cannot be read.",
                )),
                Some(decls) => {
                    for (k, v) in decls {
                        if !PRESENTATION.contains(&k.as_str()) {
                            r.problems.push(p(
                                "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED",
                                &place,
                                format!("The style property {k} is not allowed."),
                            ));
                        } else if k == "font-family" {
                            families.insert(first_family(&v));
                        }
                    }
                }
            }
            continue;
        }
        if forbidden_scheme(value) || !urls_are_local(value) {
            r.problems.push(p(
                "VISUAL_SVG_EXTERNAL_REFERENCE",
                &place,
                format!("The attribute {an} refers to something outside the file."),
            ));
            continue;
        }
        if an == "font-family" {
            families.insert(first_family(value));
        }
    }
}

fn first_family(v: &str) -> String {
    v.split(',')
        .next()
        .unwrap_or("")
        .trim()
        .trim_matches(|c| c == '"' || c == '\'')
        .to_ascii_lowercase()
}
