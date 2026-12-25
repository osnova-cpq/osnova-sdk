//! The checks of the media library and the combination views (feature 030).
use visual_manifest::*;

fn option(idx: u32, feature_idx: u32) -> OptionInfo {
    OptionInfo {
        idx,
        feature_idx,
        feature_kind: "single_choice".into(),
        code: Some(format!("o{idx}")),
        name: Some(format!("Option {idx}")),
    }
}

fn view(idx: u32, slots: Vec<CombinationSlot>) -> CombinationView {
    CombinationView {
        idx,
        title: format!("v{idx}"),
        on_screen: true,
        on_quote: true,
        alt_template: None,
        allow_blank: false,
        depends_on: vec![0],
        slots,
    }
}

fn slot(base: Option<u32>, rules: &[(u32, u32)]) -> CombinationSlot {
    CombinationSlot {
        base,
        combinations: rules
            .iter()
            .map(|&(opt, media)| CombinationRule {
                when: vec![vec![0, opt]],
                media,
                alt: None,
            })
            .collect(),
    }
}

fn input(views: Vec<CombinationView>, media: usize) -> CheckInput {
    CheckInput {
        visuals: Visuals {
            schema: SCHEMA,
            media: vec![MediaEntry::default(); media],
            combination_views: views,
        },
        options: vec![option(1, 0), option(2, 0)],
    }
}

fn codes(i: &CheckInput) -> Vec<&'static str> {
    check_manifest(i).problems.iter().map(|p| p.code).collect()
}

#[test]
fn a_consistent_manifest_has_no_problems() {
    let i = input(vec![view(0, vec![slot(Some(0), &[(1, 1), (2, 2)])])], 3);
    let out = check_manifest(&i);
    assert!(out.problems.is_empty(), "{:?}", out.problems);
    assert!(out.notes.is_empty());
}

#[test]
fn an_empty_manifest_is_consistent() {
    assert!(codes(&input(vec![], 0)).is_empty());
}

#[test]
fn a_missing_media_item_is_refused() {
    let i = input(vec![view(0, vec![slot(Some(5), &[(1, 1)])])], 3);
    assert_eq!(codes(&i), vec!["VISUAL_COMBO_MEDIA_MISSING"]);
    let i = input(vec![view(0, vec![slot(None, &[(1, 9)])])], 3);
    assert_eq!(codes(&i), vec!["VISUAL_COMBO_MEDIA_MISSING"]);
}

#[test]
fn a_rule_naming_an_unknown_option_is_refused() {
    let i = input(vec![view(0, vec![slot(Some(0), &[(77, 1)])])], 3);
    assert_eq!(codes(&i), vec!["VISUAL_OPTION_MISSING"]);
}

#[test]
fn the_limits_are_enforced() {
    // five dependent features are accepted, a sixth is not
    let mut v = view(0, vec![slot(Some(0), &[])]);
    v.depends_on = vec![0, 1, 2, 3, 4];
    assert!(codes(&input(vec![v.clone()], 1)).is_empty());
    v.depends_on = vec![0, 1, 2, 3, 4, 5];
    assert_eq!(codes(&input(vec![v], 1)), vec!["VISUAL_LIMIT_EXCEEDED"]);
    // more than 500 pictures in one view
    let rules: Vec<(u32, u32)> = (0..501).map(|_| (1, 0)).collect();
    let v = view(0, vec![slot(None, &rules)]);
    assert!(codes(&input(vec![v], 1)).contains(&"VISUAL_LIMIT_EXCEEDED"));
    // more than 50 views, more than 2000 media items
    let many: Vec<CombinationView> = (0..51).map(|i| view(i, vec![])).collect();
    assert_eq!(codes(&input(many, 0)), vec!["VISUAL_LIMIT_EXCEEDED"]);
    assert_eq!(codes(&input(vec![], 2001)), vec!["VISUAL_LIMIT_EXCEEDED"]);
}
