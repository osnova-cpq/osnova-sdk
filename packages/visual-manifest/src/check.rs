//! Consistency checks of a visuals section against the catalog's options and the inspections of its files
//! (contracts/problems.md). Pure; the compiler fetches the files and calls this, the Admin UI calls it live.

use crate::model::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Deserialize)]
pub struct OptionInfo {
    pub idx: u32,
    pub feature_idx: u32,
    /// `single_choice`, `multi_choice` or `boolean`.
    pub feature_kind: String,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CheckInput {
    pub visuals: Visuals,
    pub options: Vec<OptionInfo>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct CheckOutput {
    pub problems: Vec<Problem>,
    pub notes: Vec<Problem>,
}

fn cat(a: &str, b: &str) -> String {
    let mut s = String::with_capacity(a.len() + b.len());
    s.push_str(a);
    s.push_str(b);
    s
}

pub fn check_manifest(input: &CheckInput) -> CheckOutput {
    let v = &input.visuals;
    let mut out = CheckOutput::default();
    macro_rules! bad {
        ($code:expr, $loc:expr, $detail:expr) => {
            out.problems.push(Problem::new($code, $loc, $detail))
        };
    }

    if v.combination_views.len() > MAX_VIEWS || v.media.len() > MAX_MEDIA_ITEMS {
        bad!(
            "VISUAL_LIMIT_EXCEEDED",
            "visuals",
            "There are more combination views or media items than the limits allow."
        );
    }
    let options: BTreeMap<u32, &OptionInfo> = input.options.iter().map(|o| (o.idx, o)).collect();

    for cv in &v.combination_views {
        let loc = cat("combination view ", &cv.title);
        if cv.depends_on.len() > MAX_COMBO_DEPENDENCIES {
            bad!(
                "VISUAL_LIMIT_EXCEEDED",
                loc.clone(),
                "A combination view depends on more than 4 features."
            );
        }
        let mut pic_count = 0usize;
        for slot in &cv.slots {
            for &m in slot
                .base
                .iter()
                .chain(slot.combinations.iter().map(|r| &r.media))
            {
                pic_count += 1;
                if (m as usize) >= v.media.len() {
                    bad!(
                        "VISUAL_COMBO_MEDIA_MISSING",
                        loc.clone(),
                        "A combination picture references a media item that does not exist."
                    );
                }
            }
            for rule in &slot.combinations {
                for pair in &rule.when {
                    if pair.len() == 2 && !options.contains_key(&pair[1]) {
                        bad!(
                            "VISUAL_OPTION_MISSING",
                            loc.clone(),
                            "A combination rule names an option that does not exist."
                        );
                    }
                }
            }
        }
        if pic_count > MAX_COMBO_PICTURES {
            bad!(
                "VISUAL_LIMIT_EXCEEDED",
                loc,
                "A combination view has more than 500 pictures."
            );
        }
    }
    out
}
