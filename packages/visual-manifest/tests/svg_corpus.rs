//! The safe SVG subset: accepted drawings and one refused drawing per refusal code.
use visual_manifest::inspect_svg;

fn codes(svg: &str) -> Vec<&'static str> {
    inspect_svg(svg.as_bytes())
        .problems
        .iter()
        .map(|p| p.code)
        .collect()
}

fn wrap(inner: &str) -> String {
    format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 100 100\">{inner}</svg>")
}

#[test]
fn a_plain_layered_drawing_is_accepted_and_its_targets_are_listed() {
    let r = inspect_svg(
        wrap("<g id=\"frame-small\"><rect id=\"r1\" x=\"1\" y=\"2\" width=\"3\" height=\"4\" fill=\"#ff0000\"/></g><g id=\"frame-large\" display=\"none\"/><text id=\"label\" x=\"5\" y=\"6\">1000 mm</text>").as_bytes(),
    );
    assert!(r.ok, "{:?}", r.problems);
    let ids: Vec<(&str, &str)> = r
        .targets
        .iter()
        .map(|t| (t.id.as_str(), t.kind.as_str()))
        .collect();
    assert_eq!(
        ids,
        [
            ("frame-large", "group"),
            ("frame-small", "group"),
            ("label", "text"),
            ("r1", "shape")
        ]
    );
    assert_eq!(r.elements, 5);
    assert!(r.notes.iter().any(|n| n.code == "VISUAL_SVG_STYLE_HIDDEN"));
}

#[test]
fn an_editor_export_with_inert_namespaces_and_metadata_is_accepted() {
    let svg = r##"<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" width="100mm" height="50mm" viewBox="0 0 100 50" version="1.1">
  <sodipodi:namedview id="nv" inkscape:zoom="1.2"><inkscape:grid id="g1"/></sodipodi:namedview>
  <metadata id="m"><rdf:RDF><rdf:Description about=""/></rdf:RDF></metadata>
  <defs><linearGradient id="grad"><stop offset="0" stop-color="#000"/></linearGradient></defs>
  <g inkscape:groupmode="layer" inkscape:label="Frame" id="layer1" style="display:inline;fill:url(#grad)">
    <use xlink:href="#p" id="u"/><path id="p" d="M0 0 L10 10 Z" style="stroke:#000000;stroke-width:0.5"/>
  </g>
</svg>"##;
    let r = inspect_svg(svg.as_bytes());
    assert!(r.ok, "{:?}", r.problems);
    assert!(r.targets.iter().any(|t| t.id == "layer1"));
}

#[test]
fn every_allowed_element_is_accepted() {
    let inner = "<defs><symbol id=\"s\"><circle cx=\"1\" cy=\"1\" r=\"1\"/></symbol><clipPath id=\"c\"><rect width=\"5\" height=\"5\"/></clipPath><mask id=\"mk\"><rect width=\"5\" height=\"5\"/></mask>\
        <marker id=\"mr\" markerWidth=\"3\" markerHeight=\"3\" refX=\"1\" refY=\"1\"><path d=\"M0 0 L1 1\"/></marker><pattern id=\"pt\" width=\"4\" height=\"4\" patternUnits=\"userSpaceOnUse\"><rect width=\"2\" height=\"2\"/></pattern>\
        <radialGradient id=\"rg\" cx=\"0.5\" cy=\"0.5\" r=\"0.5\"><stop offset=\"0\" stop-color=\"#fff\"/></radialGradient></defs>\
        <title>t</title><desc>d</desc><ellipse cx=\"1\" cy=\"1\" rx=\"2\" ry=\"3\"/><line x1=\"0\" y1=\"0\" x2=\"5\" y2=\"5\" stroke=\"red\"/><polyline points=\"0,0 1,1\"/><polygon points=\"0,0 1,1 2,0\"/>\
        <text x=\"1\" y=\"1\"><tspan dx=\"1\" id=\"ts\">hi</tspan></text><use href=\"#s\"/>";
    let r = inspect_svg(wrap(inner).as_bytes());
    assert!(r.ok, "{:?}", r.problems);
}

#[test]
fn text_in_a_font_the_quote_does_not_carry_is_noted() {
    let r =
        inspect_svg(wrap("<text id=\"t\" font-family=\"Helvetica, Arial\">x</text>").as_bytes());
    assert!(r.ok);
    assert!(r
        .notes
        .iter()
        .any(|n| n.code == "VISUAL_SVG_FONT_FALLBACK" && n.detail.contains("helvetica")));
}

#[test]
fn each_unsafe_construct_is_refused_with_its_own_code() {
    let cases: Vec<(&str, String, &str)> = vec![
        ("script element", wrap("<script>alert(1)</script>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("style element", wrap("<style>.a{fill:red}</style>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("foreignObject", wrap("<foreignObject><div xmlns=\"http://www.w3.org/1999/xhtml\"/></foreignObject>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("image", wrap("<image href=\"https://example.com/a.png\"/>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("filter", wrap("<filter id=\"f\"/>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("anchor", wrap("<a href=\"https://x\"><rect width=\"1\" height=\"1\"/></a>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("animation", wrap("<rect width=\"1\" height=\"1\"><animate attributeName=\"x\" to=\"5\"/></rect>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("switch", wrap("<switch><g/></switch>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("html element", wrap("<iframe xmlns=\"http://www.w3.org/1999/xhtml\"/>"), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("processing instruction", format!("<?xml-stylesheet href=\"https://x/a.css\"?>{}", wrap("")), "VISUAL_SVG_ELEMENT_NOT_ALLOWED"),
        ("event attribute", wrap("<rect width=\"1\" height=\"1\" onclick=\"alert(1)\"/>"), "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"),
        ("unknown attribute", wrap("<rect width=\"1\" height=\"1\" data-x=\"1\"/>"), "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"),
        ("href on a shape", wrap("<rect width=\"1\" height=\"1\" href=\"#x\"/>"), "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"),
        ("style property", wrap("<rect width=\"1\" height=\"1\" style=\"behavior:url(#x)\"/>"), "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"),
        ("style escape", wrap("<rect width=\"1\" height=\"1\" style=\"fill:\\72 ed\"/>"), "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"),
        ("external use", wrap("<use href=\"other.svg#a\"/>"), "VISUAL_SVG_EXTERNAL_REFERENCE"),
        ("external url in fill", wrap("<rect width=\"1\" height=\"1\" fill=\"url(https://x/y)\"/>"), "VISUAL_SVG_EXTERNAL_REFERENCE"),
        ("external url in style", wrap("<rect width=\"1\" height=\"1\" style=\"fill:url(http://x/y)\"/>"), "VISUAL_SVG_EXTERNAL_REFERENCE"),
        ("data uri", wrap("<rect width=\"1\" height=\"1\" fill=\"data:text/plain,x\"/>"), "VISUAL_SVG_EXTERNAL_REFERENCE"),
        ("javascript uri", wrap("<use href=\"javascript:alert(1)\"/>"), "VISUAL_SVG_EXTERNAL_REFERENCE"),
        ("duplicate id", wrap("<g id=\"a\"/><g id=\"a\"/>"), "VISUAL_SVG_DUPLICATE_ID"),
        ("bad id", wrap("<g id=\"a b\"/>"), "VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"),
        ("not xml", "<svg><g></svg>".to_string(), "VISUAL_SVG_INVALID"),
        ("wrong root", "<html xmlns=\"http://www.w3.org/1999/xhtml\"/>".to_string(), "VISUAL_SVG_INVALID"),
        ("wrong namespace", "<svg viewBox=\"0 0 1 1\"/>".to_string(), "VISUAL_SVG_INVALID"),
        ("no size", "<svg xmlns=\"http://www.w3.org/2000/svg\"/>".to_string(), "VISUAL_SVG_INVALID"),
        ("dtd with entity", "<!DOCTYPE svg [<!ENTITY a \"aaaa\">]><svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1 1\"><text>&a;</text></svg>".to_string(), "VISUAL_SVG_INVALID"),
    ];
    for (name, svg, code) in cases {
        let got = codes(&svg);
        assert!(got.contains(&code), "{name}: expected {code}, got {got:?}");
    }
}

#[test]
fn a_drawing_nested_too_deeply_or_too_large_is_refused() {
    let deep = format!("{}{}", "<g>".repeat(80), "</g>".repeat(80));
    assert!(codes(&wrap(&deep)).contains(&"VISUAL_SVG_INVALID"));
    let many = "<g/>".repeat(100_001);
    assert!(codes(&wrap(&many)).contains(&"VISUAL_SVG_TOO_COMPLEX"));
    let big = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1 1\"><desc>{}</desc></svg>",
        "a".repeat(5 * 1024 * 1024)
    );
    assert!(codes(&big).contains(&"VISUAL_ASSET_TOO_LARGE"));
}

#[test]
fn a_tolerated_namespace_does_not_hide_a_script_next_to_it() {
    let svg = r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" viewBox="0 0 1 1"><sodipodi:namedview id="n"/><script>x</script></svg>"#;
    assert!(codes(svg).contains(&"VISUAL_SVG_ELEMENT_NOT_ALLOWED"));
}

#[test]
fn an_element_with_five_thousand_attributes_is_refused() {
    let attrs: String = (0..5_000).map(|i| format!(" a{i}=\"1\"")).collect();
    let svg = wrap(&format!("<g{attrs}/>"));
    assert!(codes(&svg).contains(&"VISUAL_SVG_TOO_COMPLEX"));

    let ed_attrs: String = (0..5_000)
        .map(|i| format!(" inkscape:a{i}=\"1\""))
        .collect();
    let ed_svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:inkscape=\"http://www.inkscape.org/namespaces/inkscape\" viewBox=\"0 0 1 1\"><g{ed_attrs}/></svg>"
    );
    assert!(codes(&ed_svg).contains(&"VISUAL_SVG_TOO_COMPLEX"));
}

#[test]
fn use_bombs_cycles_and_deep_nesting_are_refused() {
    // Billion laughs: 5 levels of 10x <use> => 10^5 expanded elements > MAX_SVG_ELEMENTS
    let mut defs = String::from("<defs><g id=\"l0\"><rect width=\"1\" height=\"1\"/></g>");
    for level in 1..=5 {
        let uses = format!("<use href=\"#l{}\"/>", level - 1).repeat(10);
        defs.push_str(&format!("<g id=\"l{level}\">{uses}</g>"));
    }
    defs.push_str("</defs><use href=\"#l5\"/>");
    assert!(codes(&wrap(&defs)).contains(&"VISUAL_SVG_TOO_COMPLEX"));

    // Direct self-cycle, ancestor cycle, and mutual cycle
    assert!(codes(&wrap("<use id=\"u\" href=\"#u\"/>")).contains(&"VISUAL_SVG_INVALID"));
    assert!(codes(&wrap("<g id=\"g\"><use href=\"#g\"/></g>")).contains(&"VISUAL_SVG_INVALID"));
    assert!(codes(&wrap(
        "<defs><g id=\"a\"><use href=\"#b\"/></g><g id=\"b\"><use href=\"#a\"/></g></defs><use href=\"#a\"/>"
    ))
    .contains(&"VISUAL_SVG_INVALID"));

    // Depth 8 is accepted, depth 9 is refused
    let mut chain = String::from("<defs><rect id=\"d0\" width=\"1\" height=\"1\"/>");
    for d in 1..=8 {
        chain.push_str(&format!(
            "<g id=\"d{d}\"><use xlink:href=\"#d{}\"/></g>",
            d - 1
        ));
    }
    let ok_svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" viewBox=\"0 0 100 100\">{chain}</defs><use href=\"#d7\"/></svg>"
    );
    assert!(inspect_svg(ok_svg.as_bytes()).ok);
    let deep_svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" viewBox=\"0 0 100 100\">{chain}</defs><use href=\"#d8\"/></svg>"
    );
    assert!(codes(&deep_svg).contains(&"VISUAL_SVG_TOO_COMPLEX"));
}

#[test]
fn pattern_bounds_and_style_comments_are_enforced() {
    assert!(inspect_svg(wrap("<defs><pattern id=\"p\" width=\"0.5\" height=\"2mm\"><rect width=\"1\" height=\"1\"/></pattern></defs>").as_bytes()).ok);
    for bad in [
        "<defs><pattern id=\"p\" width=\"4\"/></defs>",
        "<defs><pattern id=\"p\" width=\"0\" height=\"4\"/></defs>",
        "<defs><pattern id=\"p\" width=\"-1\" height=\"4\"/></defs>",
        "<defs><pattern id=\"p\" width=\"10000\" height=\"4\"/></defs>",
        "<defs><pattern id=\"p\" width=\"4096.1\" height=\"4\"/></defs>",
    ] {
        assert!(codes(&wrap(bad)).contains(&"VISUAL_SVG_INVALID"), "{bad}");
    }
    let many_patterns = "<pattern width=\"1\" height=\"1\"/>".repeat(65);
    assert!(
        codes(&wrap(&format!("<defs>{many_patterns}</defs>"))).contains(&"VISUAL_SVG_TOO_COMPLEX")
    );

    assert!(codes(&wrap(
        "<rect width=\"1\" height=\"1\" style=\"fill:u/**/rl(https://x/y)\"/>"
    ))
    .contains(&"VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"));
    assert!(codes(&wrap(
        "<rect width=\"1\" height=\"1\" style=\"/*comment*/fill:red\"/>"
    ))
    .contains(&"VISUAL_SVG_ATTRIBUTE_NOT_ALLOWED"));
}
