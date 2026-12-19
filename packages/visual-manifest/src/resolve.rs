//! Resolution: the selected options to the picture of each combination view (feature 030).
//! Pure: no clock, no randomness, no network, no floating point.

use crate::alt::{alt_text, AltFeature};
use crate::error::*;
use crate::model::*;
use std::collections::BTreeSet;

pub fn resolve(v: &Visuals, selected: &[u32]) -> Result<Resolution, VisualError> {
    resolve_with_alt(v, selected, None)
}

pub fn resolve_with_alt(
    v: &Visuals,
    selected: &[u32],
    alt_features: Option<&[AltFeature]>,
) -> Result<Resolution, VisualError> {
    let chosen: BTreeSet<u32> = selected.iter().copied().collect();
    let mut combo_ordered: Vec<&CombinationView> = v.combination_views.iter().collect();
    for i in 1..combo_ordered.len() {
        let mut j = i;
        while j > 0 && combo_ordered[j - 1].idx > combo_ordered[j].idx {
            combo_ordered.swap(j - 1, j);
            j -= 1;
        }
    }
    let mut combination_views = Vec::with_capacity(combo_ordered.len());
    for cv in combo_ordered {
        let mut slots = Vec::with_capacity(cv.slots.len());
        for slot in &cv.slots {
            slots.push(resolve_slot(slot, &cv.depends_on, &chosen));
        }
        let rule_alt = slots
            .first()
            .and_then(|s| s.as_ref())
            .and_then(|s| s.alt.clone());
        let alt = rule_alt.or_else(|| match (&cv.alt_template, alt_features) {
            (Some(tmpl), Some(feats)) => Some(alt_text(tmpl, selected, feats)),
            _ => None,
        });
        combination_views.push(ResolvedCombinationView {
            view: cv.idx,
            slots,
            alt,
        });
    }
    Ok(Resolution { combination_views })
}

fn rule_key(when: &[Vec<u32>], depends_on: &[u32]) -> Vec<u64> {
    let mut keys: Vec<u64> = when
        .iter()
        .filter_map(|p| {
            if p.len() == 2 {
                let pos = depends_on
                    .iter()
                    .position(|&d| d == p[0])
                    .unwrap_or(u32::MAX as usize) as u64;
                Some((pos << 32) | (p[1] as u64))
            } else {
                None
            }
        })
        .collect();
    for i in 1..keys.len() {
        let mut j = i;
        while j > 0 && keys[j - 1] > keys[j] {
            keys.swap(j - 1, j);
            j -= 1;
        }
    }
    keys
}

fn resolve_slot(
    slot: &CombinationSlot,
    depends_on: &[u32],
    chosen: &BTreeSet<u32>,
) -> Option<ResolvedSlotPicture> {
    let mut best: Option<(&CombinationRule, Vec<u64>)> = None;
    for rule in &slot.combinations {
        if !rule
            .when
            .iter()
            .all(|p| p.len() == 2 && chosen.contains(&p[1]))
        {
            continue;
        }
        let key = rule_key(&rule.when, depends_on);
        let wins = match &best {
            None => true,
            Some((b_rule, b_key)) => {
                rule.when.len() > b_rule.when.len()
                    || (rule.when.len() == b_rule.when.len() && key < *b_key)
            }
        };
        if wins {
            best = Some((rule, key));
        }
    }
    if let Some((rule, _)) = best {
        Some(ResolvedSlotPicture {
            media: rule.media,
            alt: rule.alt.clone(),
        })
    } else {
        slot.base
            .map(|media| ResolvedSlotPicture { media, alt: None })
    }
}
