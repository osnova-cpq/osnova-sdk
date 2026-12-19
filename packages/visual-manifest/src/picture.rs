//! Option pictures (feature 018): the kind is decided from the content, never from an address or an author's word, and the file is
//! inspected with the checks of that kind. Accepted: PNG, JPEG, WebP and the safe drawings of `svg`. Anything else is refused.

use crate::model::*;
use crate::{inspect_jpeg, inspect_png, inspect_svg, inspect_webp};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PictureKind {
    Png,
    Jpeg,
    Webp,
    Svg,
}

impl PictureKind {
    pub fn as_str(self) -> &'static str {
        match self {
            PictureKind::Png => "png",
            PictureKind::Jpeg => "jpeg",
            PictureKind::Webp => "webp",
            PictureKind::Svg => "svg",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PictureInspection {
    pub kind: Option<PictureKind>,
    pub inspection: Inspection,
}

/// The kind a file is, by its first bytes. A drawing is anything that starts (after a byte order mark and white space) with `<`.
pub fn sniff(bytes: &[u8]) -> Option<PictureKind> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some(PictureKind::Png)
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some(PictureKind::Jpeg)
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(PictureKind::Webp)
    } else {
        let t = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
        let first = t.iter().find(|b| !b.is_ascii_whitespace());
        if first == Some(&b'<') && t.windows(4).any(|w| w.eq_ignore_ascii_case(b"<svg")) {
            Some(PictureKind::Svg)
        } else {
            None
        }
    }
}

pub fn inspect_picture(bytes: &[u8]) -> PictureInspection {
    let kind = sniff(bytes);
    let inspection = match kind {
        Some(PictureKind::Png) => inspect_png(bytes),
        Some(PictureKind::Jpeg) => inspect_jpeg(bytes),
        Some(PictureKind::Webp) => inspect_webp(bytes),
        Some(PictureKind::Svg) => inspect_svg(bytes),
        None => {
            let mut r = Inspection {
                bytes: bytes.len() as u64,
                ..Default::default()
            };
            r.problems.push(Problem::new(
                "PICTURE_KIND_NOT_ACCEPTED",
                "file",
                "The file is not a PNG, JPEG, WebP or SVG picture.",
            ));
            r.finish()
        }
    };
    PictureInspection { kind, inspection }
}
