use visual_manifest::*;

fn sample_features() -> Vec<AltFeature> {
    vec![
        AltFeature {
            code: "frame".into(),
            name: "Frame".into(),
            kind: AltFeatureKind::SingleChoice,
            options: vec![
                AltOption {
                    idx: 0,
                    name: "Wall-mounted".into(),
                },
                AltOption {
                    idx: 1,
                    name: "Freestanding".into(),
                },
            ],
        },
        AltFeature {
            code: "bell".into(),
            name: "Hook".into(),
            kind: AltFeatureKind::Boolean,
            options: vec![
                AltOption {
                    idx: 2,
                    name: "No".into(),
                },
                AltOption {
                    idx: 3,
                    name: "Yes".into(),
                },
            ],
        },
        AltFeature {
            code: "extras".into(),
            name: "Extras".into(),
            kind: AltFeatureKind::MultiChoice,
            options: vec![
                AltOption {
                    idx: 4,
                    name: "Lights".into(),
                },
                AltOption {
                    idx: 5,
                    name: "Heater".into(),
                },
                AltOption {
                    idx: 6,
                    name: "Rack".into(),
                },
            ],
        },
    ]
}

#[test]
fn validate_template_accepts_valid_and_rejects_bad() {
    let features = sample_features();
    assert!(
        validate_alt_template("Side view: {frame} frame, {bell}, {extras|none}", &features).is_ok()
    );
    assert!(validate_alt_template("", &features).is_err());
    assert!(validate_alt_template(&"a".repeat(251), &features).is_err());
    assert!(validate_alt_template("bad\nline", &features).is_err());
    assert!(validate_alt_template("unclosed {frame", &features).is_err());
    assert!(validate_alt_template("empty {}", &features).is_err());
    assert!(validate_alt_template("stray } brace", &features).is_err());
    assert!(validate_alt_template("extra {frame|a|b}", &features).is_err());
    assert!(validate_alt_template("unknown {weight}", &features).is_err());
}

#[test]
fn resolve_with_alt_populates_alt_only_when_template_and_features_given() {
    let features = sample_features();
    let view = |idx: u32, alt_template: Option<&str>, rule_alt: Option<&str>| CombinationView {
        idx,
        title: format!("v{idx}"),
        on_screen: true,
        on_quote: false,
        alt_template: alt_template.map(str::to_string),
        allow_blank: false,
        depends_on: vec![],
        slots: vec![CombinationSlot {
            base: Some(0),
            combinations: rule_alt
                .map(|a| {
                    vec![CombinationRule {
                        when: vec![vec![0, 3]],
                        media: 0,
                        alt: Some(a.to_string()),
                    }]
                })
                .unwrap_or_default(),
        }],
    };
    let v = Visuals {
        schema: SCHEMA,
        media: vec![MediaEntry::default()],
        combination_views: vec![
            view(0, Some("Side: {frame} frame, {bell}"), None),
            view(1, None, None),
            view(2, Some("Ignored: {frame}"), Some("Rule text")),
        ],
    };

    let res_plain = resolve(&v, &[0, 3]).unwrap();
    assert_eq!(res_plain.combination_views[0].alt, None);
    assert_eq!(res_plain.combination_views[1].alt, None);
    assert_eq!(
        res_plain.combination_views[2].alt.as_deref(),
        Some("Rule text")
    );

    let res_alt = resolve_with_alt(&v, &[0, 3], Some(&features)).unwrap();
    assert_eq!(
        res_alt.combination_views[0].alt.as_deref(),
        Some("Side: Wall-mounted frame, Hook")
    );
    assert_eq!(res_alt.combination_views[1].alt, None);
    // a rule's own text wins over the view's template
    assert_eq!(
        res_alt.combination_views[2].alt.as_deref(),
        Some("Rule text")
    );
}
