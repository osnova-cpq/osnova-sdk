//! WebP pictures (feature 018): RIFF structure, header bounds and metadata only; nothing is decoded. Accepted: still pictures, lossy
//! (`VP8 `), lossless (`VP8L`) or extended (`VP8X`, with alpha, colour profile, EXIF, XMP). Refused: animation, a canvas that does not
//! match the bitstream, a wrong size or a cut file, bytes after the end, a picture that records a location.

use crate::location::{exif_has_gps, xmp_has_gps};
use crate::model::*;

fn bad(detail: &str) -> Problem {
    Problem::new("VISUAL_WEBP_INVALID", "file", detail)
}

pub fn inspect_webp(bytes: &[u8]) -> Inspection {
    let mut r = Inspection {
        bytes: bytes.len() as u64,
        ..Default::default()
    };
    if bytes.len() as u64 > MAX_PNG_BYTES {
        r.problems.push(Problem::new(
            "VISUAL_ASSET_TOO_LARGE",
            "file",
            "The picture is larger than 2 MB.",
        ));
        return r.finish();
    }
    if let Err(p) = walk(bytes, &mut r) {
        r.problems.push(p);
    }
    r.finish()
}

fn in_bounds(w: u32, h: u32) -> bool {
    w >= 1
        && h >= 1
        && w <= MAX_PNG_SIDE
        && h <= MAX_PNG_SIDE
        && (w as u64) * (h as u64) <= MAX_PNG_PIXELS
}

const TOO_BIG: &str =
    "The picture is larger than 4096 pixels on a side or 2,000,000 pixels in all.";

fn walk(b: &[u8], r: &mut Inspection) -> Result<(), Problem> {
    if b.len() < 20 || &b[..4] != b"RIFF" || &b[8..12] != b"WEBP" {
        return Err(bad("The file is not a WebP."));
    }
    let size = u32::from_le_bytes([b[4], b[5], b[6], b[7]]) as u64;
    if size + 8 != b.len() as u64 {
        return Err(bad("The file does not end where a WebP ends."));
    }
    let mut pos = 12usize;
    let mut canvas: Option<(u32, u32)> = None;
    let mut image: Option<(u32, u32)> = None;
    let mut first = true;
    while pos < b.len() {
        let Some(head) = b.get(pos..pos + 8) else {
            return Err(bad("The file is cut short."));
        };
        let id = &head[..4];
        let len = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
        // checked: on wasm32 a length of 2^32 - 1 leaves no room for its padding byte
        let Some(end) = len
            .checked_add(len & 1)
            .and_then(|padded| padded.checked_add(pos + 8))
        else {
            return Err(bad("A part is too long."));
        };
        if end > b.len() {
            return Err(bad("A part is longer than the file."));
        }
        let data = &b[pos + 8..pos + 8 + len];
        pos = end;
        match id {
            b"VP8X" => {
                if !first || len != 10 {
                    return Err(bad("The extended header is not valid."));
                }
                if data[0] & 0x02 != 0 {
                    return Err(bad("Animated pictures are not accepted."));
                }
                let w = u32::from_le_bytes([data[4], data[5], data[6], 0]) + 1;
                let h = u32::from_le_bytes([data[7], data[8], data[9], 0]) + 1;
                if !in_bounds(w, h) {
                    return Err(bad(TOO_BIG));
                }
                canvas = Some((w, h));
            }
            b"ANIM" | b"ANMF" => return Err(bad("Animated pictures are not accepted.")),
            b"VP8 " => {
                if image.is_some() {
                    return Err(bad("The file holds more than one picture."));
                }
                if data.len() < 10 || data[0] & 1 != 0 || data[3..6] != [0x9d, 0x01, 0x2a] {
                    return Err(bad("The picture data is not valid."));
                }
                let w = (u16::from_le_bytes([data[6], data[7]]) & 0x3fff) as u32;
                let h = (u16::from_le_bytes([data[8], data[9]]) & 0x3fff) as u32;
                if !in_bounds(w, h) {
                    return Err(bad(TOO_BIG));
                }
                image = Some((w, h));
            }
            b"VP8L" => {
                if image.is_some() {
                    return Err(bad("The file holds more than one picture."));
                }
                if data.len() < 5 || data[0] != 0x2f {
                    return Err(bad("The picture data is not valid."));
                }
                let bits = u32::from_le_bytes([data[1], data[2], data[3], data[4]]);
                let (w, h) = ((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
                if !in_bounds(w, h) {
                    return Err(bad(TOO_BIG));
                }
                image = Some((w, h));
            }
            b"EXIF" => match exif_has_gps(data) {
                Ok(true) => {
                    return Err(Problem::new(
                        "PICTURE_HAS_LOCATION",
                        "file",
                        "The picture records where it was taken.",
                    ))
                }
                Ok(false) => {}
                Err(_) => return Err(bad("The picture's metadata is damaged.")),
            },
            b"XMP " if xmp_has_gps(data) => {
                return Err(Problem::new(
                    "PICTURE_HAS_LOCATION",
                    "file",
                    "The picture records where it was taken.",
                ))
            }
            _ => {}
        }
        if first && !matches!(id, b"VP8X" | b"VP8 " | b"VP8L") {
            return Err(bad("The file does not start with picture data."));
        }
        first = false;
    }
    let Some((w, h)) = image else {
        return Err(bad("The file holds no picture."));
    };
    if let Some(c) = canvas {
        if c != (w, h) {
            return Err(bad("The picture is not the size its header says."));
        }
    }
    r.width = w;
    r.height = h;
    Ok(())
}
