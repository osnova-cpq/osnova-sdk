//! The visuals section of the catalog document: the media library and the combination pictures (feature 030). Layered
//! pictures (assets, palette, views, bindings, operations) were removed by feature 087.
//! The same types are read by the resolver and written by the compiler, so the field order here is the canonical order.

use serde::{Deserialize, Serialize};

pub const SCHEMA: u32 = 2;
pub const MAX_VIEWS: usize = 50;
/// The longest id an element of a drawing may have.
pub const MAX_TARGET: usize = 200;
pub const MAX_MEDIA_ITEMS: usize = 2_000;
pub const MAX_COMBO_DEPENDENCIES: usize = 5;
pub const MAX_COMBO_PICTURES: usize = 500;
pub const MAX_SVG_BYTES: u64 = 5 * 1024 * 1024;
pub const MAX_PNG_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_SVG_ELEMENTS: usize = 100_000;
pub const MAX_SVG_DEPTH: usize = 64;
pub const MAX_PNG_SIDE: u32 = 4096;
pub const MAX_PNG_PIXELS: u64 = 2_000_000;
/// Limits of a picture shown on a quote (renderer-spike.md).
pub const QUOTE_SVG_BYTES: u64 = 524_288;
pub const QUOTE_SVG_ELEMENTS: usize = 8_000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(not(feature = "wasm"), derive(Serialize))]
pub struct MediaEntry {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bytes: Option<u64>,
    #[serde(default, rename = "ref", skip_serializing_if = "Option::is_none")]
    pub reference: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(not(feature = "wasm"), derive(Serialize))]
pub struct CombinationRule {
    pub when: Vec<Vec<u32>>,
    pub media: u32,
    #[serde(default)]
    #[cfg_attr(not(feature = "wasm"), serde(skip_serializing_if = "Option::is_none"))]
    pub alt: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(not(feature = "wasm"), derive(Serialize))]
pub struct CombinationSlot {
    #[serde(default)]
    pub base: Option<u32>,
    #[serde(default)]
    pub combinations: Vec<CombinationRule>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(not(feature = "wasm"), derive(Serialize))]
pub struct CombinationView {
    pub idx: u32,
    pub title: String,
    pub on_screen: bool,
    pub on_quote: bool,
    #[serde(default)]
    pub alt_template: Option<String>,
    #[serde(default)]
    #[cfg_attr(feature = "wasm", serde(skip_deserializing))]
    pub allow_blank: bool,
    #[serde(default)]
    pub depends_on: Vec<u32>,
    #[serde(default)]
    pub slots: Vec<CombinationSlot>,
}

#[cfg(feature = "wasm")]
fn deserialize_media_wasm<'de, D>(de: D) -> Result<Vec<MediaEntry>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    struct CountVisitor;
    impl<'de> serde::de::Visitor<'de> for CountVisitor {
        type Value = usize;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("a media sequence")
        }
        fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut seq: A) -> Result<usize, A::Error> {
            let mut n = 0usize;
            while seq.next_element::<serde::de::IgnoredAny>()?.is_some() {
                n += 1;
            }
            Ok(n)
        }
    }
    let n = de.deserialize_seq(CountVisitor)?;
    Ok(vec![MediaEntry::default(); n])
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(not(feature = "wasm"), derive(Serialize))]
pub struct Visuals {
    pub schema: u32,
    #[serde(default)]
    #[cfg_attr(feature = "wasm", serde(deserialize_with = "deserialize_media_wasm"))]
    #[cfg_attr(not(feature = "wasm"), serde(skip_serializing_if = "Vec::is_empty"))]
    pub media: Vec<MediaEntry>,
    #[serde(default)]
    #[cfg_attr(not(feature = "wasm"), serde(skip_serializing_if = "Vec::is_empty"))]
    pub combination_views: Vec<CombinationView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(not(feature = "wasm"), derive(Deserialize))]
pub struct ResolvedSlotPicture {
    pub media: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(not(feature = "wasm"), derive(Deserialize))]
pub struct ResolvedCombinationView {
    pub view: u32,
    pub slots: Vec<Option<ResolvedSlotPicture>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(not(feature = "wasm"), derive(Deserialize))]
#[serde(deny_unknown_fields)]
pub struct Resolution {
    pub combination_views: Vec<ResolvedCombinationView>,
}

/// A problem or note found in a file or in the manifest. `location` names the place in plain words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Problem {
    pub code: &'static str,
    pub location: String,
    pub detail: String,
}

impl Problem {
    pub fn new(code: &'static str, location: impl Into<String>, detail: impl Into<String>) -> Self {
        Problem {
            code,
            location: location.into(),
            detail: detail.into(),
        }
    }
}

/// A named place inside an asset.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Target {
    pub id: String,
    /// svg: `group`, `text`, `shape`; gltf: `node`, `material`, `variant`.
    pub kind: String,
}

/// What inspecting a file found.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Inspection {
    pub ok: bool,
    pub targets: Vec<Target>,
    pub bytes: u64,
    pub elements: u64,
    pub width: u32,
    pub height: u32,
    #[serde(skip_deserializing)]
    pub problems: Vec<Problem>,
    #[serde(skip_deserializing)]
    pub notes: Vec<Problem>,
}

impl Inspection {
    pub fn finish(mut self) -> Self {
        self.ok = self.problems.is_empty();
        self
    }
}
