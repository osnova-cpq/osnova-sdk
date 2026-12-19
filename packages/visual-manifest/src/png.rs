//! PNG posters: signature, header bounds and chunk structure only. Nothing is decoded here (Typst decodes at render time),
//! so the pixel budget is what keeps the renderer inside its memory (renderer-spike.md).

use crate::location::{exif_has_gps, xmp_has_gps};
use crate::model::*;

const SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 {
                0xedb8_8320 ^ (c >> 1)
            } else {
                c >> 1
            };
        }
    }
    !c
}

fn bad(detail: &str) -> Problem {
    Problem::new("VISUAL_PNG_INVALID", "file", detail)
}

fn location() -> Problem {
    Problem::new(
        "PICTURE_HAS_LOCATION",
        "file",
        "The picture records where it was taken.",
    )
}

pub fn inspect_png(bytes: &[u8]) -> Inspection {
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
    if bytes.len() < 8 || bytes[..8] != SIGNATURE {
        r.problems.push(bad("The file is not a PNG."));
        return r.finish();
    }
    let mut pos = 8usize;
    let mut first = true;
    let mut ended = false;
    while pos + 12 <= bytes.len() {
        let len = u32::from_be_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]])
            as usize;
        let kind = &bytes[pos + 4..pos + 8];
        let Some(end) = pos.checked_add(12).and_then(|v| v.checked_add(len)) else {
            r.problems.push(bad("A chunk is too long."));
            return r.finish();
        };
        if end > bytes.len() {
            r.problems.push(bad("The file is cut short."));
            return r.finish();
        }
        let data = &bytes[pos + 8..pos + 8 + len];
        let stored = u32::from_be_bytes([
            bytes[end - 4],
            bytes[end - 3],
            bytes[end - 2],
            bytes[end - 1],
        ]);
        if crc32(&bytes[pos + 4..pos + 8 + len]) != stored {
            r.problems.push(bad("A chunk is damaged."));
            return r.finish();
        }
        if first {
            if kind != b"IHDR" || len != 13 {
                r.problems.push(bad("The header chunk is missing."));
                return r.finish();
            }
            let w = u32::from_be_bytes([data[0], data[1], data[2], data[3]]);
            let h = u32::from_be_bytes([data[4], data[5], data[6], data[7]]);
            if w == 0
                || h == 0
                || w > MAX_PNG_SIDE
                || h > MAX_PNG_SIDE
                || (w as u64) * (h as u64) > MAX_PNG_PIXELS
            {
                r.problems.push(bad(
                    "The picture is larger than 4096 pixels on a side or 2,000,000 pixels in all.",
                ));
                return r.finish();
            }
            if !matches!(data[8], 1 | 2 | 4 | 8 | 16) || !matches!(data[9], 0 | 2 | 3 | 4 | 6) {
                r.problems.push(bad("The colour format is not valid."));
                return r.finish();
            }
            r.width = w;
            r.height = h;
            first = false;
        }
        match kind {
            b"acTL" | b"fcTL" | b"fdAT" => {
                r.problems.push(bad("Animated pictures are not accepted."));
                return r.finish();
            }
            b"eXIf" => match exif_has_gps(data) {
                Ok(true) => {
                    r.problems.push(location());
                    return r.finish();
                }
                Ok(false) => {}
                Err(_) => {
                    r.problems.push(bad("The picture's metadata is damaged."));
                    return r.finish();
                }
            },
            b"tEXt" => {
                if let Some(xmp) = data.strip_prefix(b"XML:com.adobe.xmp\0") {
                    if xmp_has_gps(xmp) {
                        r.problems.push(location());
                        return r.finish();
                    }
                }
            }
            b"iTXt" => {
                if let Some(rest) = data.strip_prefix(b"XML:com.adobe.xmp\0") {
                    if rest.len() < 2 || rest[0] != 0 {
                        r.problems.push(bad("The picture's metadata is damaged."));
                        return r.finish();
                    }
                    if xmp_has_gps(&rest[2..]) {
                        r.problems.push(location());
                        return r.finish();
                    }
                }
            }
            b"zTXt" if data.starts_with(b"XML:com.adobe.xmp\0") => {
                r.problems.push(bad("The picture's metadata is damaged."));
                return r.finish();
            }
            b"IEND" => {
                ended = true;
                pos = end;
                break;
            }
            _ => {}
        }
        pos = end;
    }
    if !ended || pos != bytes.len() {
        r.problems
            .push(bad("The file does not end where a PNG ends."));
    }
    r.finish()
}
