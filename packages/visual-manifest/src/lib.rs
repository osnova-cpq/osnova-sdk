//! The visual manifest of a catalog: inspection of SVG and raster pictures against a safe subset (features 009, 018),
//! consistency checks of the media library and combination views, and deterministic resolution of a configuration to
//! the picture of each combination view (feature 030). Layered pictures and their operations were removed by feature 087.
//! Pure: no clock, no randomness, no network, no floating point.

pub mod alt;
pub mod check;
pub mod error;
pub mod jpeg;
pub mod location;
pub mod model;
pub mod picture;
pub mod png;
pub mod resolve;
pub mod svg;
pub mod webp;

pub use alt::{alt_text, validate_alt_template, AltFeature, AltFeatureKind, AltOption};
pub use check::{check_manifest, CheckInput, CheckOutput, OptionInfo};
pub use error::VisualError;
pub use jpeg::inspect_jpeg;
pub use model::*;
pub use picture::{inspect_picture, sniff, PictureInspection, PictureKind};
pub use png::inspect_png;
pub use resolve::{resolve, resolve_with_alt};
pub use svg::inspect_svg;
pub use webp::inspect_webp;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(feature = "wasm")]
mod wasm;
