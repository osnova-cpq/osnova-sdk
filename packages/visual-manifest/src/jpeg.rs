//! JPEG pictures (feature 018): marker structure, header bounds and metadata only. Nothing is decoded (the browser decodes when it
//! draws the picture as an image), so the pixel budget is what bounds the work. Accepted: baseline, extended and progressive frames,
//! 8 bits, one or three components. Refused: lossless and arithmetic frames, other precisions, CMYK, a missing table, a missing end,
//! bytes after the end, a picture that records a location.

use crate::location::{exif_has_gps, xmp_has_gps};
use crate::model::*;

fn bad(detail: &str) -> Problem {
    Problem::new("VISUAL_JPEG_INVALID", "file", detail)
}

pub fn inspect_jpeg(bytes: &[u8]) -> Inspection {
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
    match walk(bytes, &mut r) {
        Ok(()) => {}
        Err(p) => r.problems.push(p),
    }
    r.finish()
}

fn location() -> Problem {
    Problem::new(
        "PICTURE_HAS_LOCATION",
        "file",
        "The picture records where it was taken.",
    )
}

fn walk(b: &[u8], r: &mut Inspection) -> Result<(), Problem> {
    if b.len() < 4 || b[0] != 0xff || b[1] != 0xd8 {
        return Err(bad("The file is not a JPEG."));
    }
    let mut pos = 2usize;
    let mut frame: Option<(u8, u8)> = None; // (marker, components)
    let mut dqt = false;
    let mut dht = false;
    let mut scans = 0usize;
    loop {
        // a marker: 0xff, optional fill 0xff bytes, then the code
        if pos >= b.len() || b[pos] != 0xff {
            return Err(bad("A marker is missing."));
        }
        while pos < b.len() && b[pos] == 0xff {
            pos += 1;
        }
        let Some(&code) = b.get(pos) else {
            return Err(bad("The file is cut short."));
        };
        pos += 1;
        match code {
            0xd9 => {
                if frame.is_none() || scans == 0 {
                    return Err(bad("The file ends before any picture data."));
                }
                if pos != b.len() {
                    return Err(bad("The file does not end where a JPEG ends."));
                }
                return Ok(());
            }
            0x00 | 0x01 | 0xd0..=0xd8 | 0xdc | 0xc8 | 0xcc => {
                return Err(bad("The file has a part this page does not accept."))
            }
            _ => {}
        }
        let len = match b.get(pos..pos + 2) {
            Some(l) => u16::from_be_bytes([l[0], l[1]]) as usize,
            None => return Err(bad("The file is cut short.")),
        };
        if len < 2 || pos + len > b.len() {
            return Err(bad("A part is longer than the file."));
        }
        let body = &b[pos + 2..pos + len];
        pos += len;
        match code {
            0xc0..=0xc2 => {
                if frame.is_some() {
                    return Err(bad("The file has two headers."));
                }
                if body.len() < 6 {
                    return Err(bad("The header is too short."));
                }
                let (precision, h, w, n) = (
                    body[0],
                    u16::from_be_bytes([body[1], body[2]]) as u32,
                    u16::from_be_bytes([body[3], body[4]]) as u32,
                    body[5],
                );
                if precision != 8 {
                    return Err(bad("Only 8-bit pictures are accepted."));
                }
                if n != 1 && n != 3 {
                    return Err(bad(
                        "Only grey or three-colour pictures are accepted (not CMYK).",
                    ));
                }
                if body.len() != 6 + 3 * n as usize {
                    return Err(bad("The header does not match its components."));
                }
                for c in body[6..].chunks(3) {
                    let (hs, vs) = (c[1] >> 4, c[1] & 0x0f);
                    if !(1..=4).contains(&hs) || !(1..=4).contains(&vs) || c[2] > 3 {
                        return Err(bad("A component is not valid."));
                    }
                }
                if w == 0
                    || h == 0
                    || w > MAX_PNG_SIDE
                    || h > MAX_PNG_SIDE
                    || (w as u64) * (h as u64) > MAX_PNG_PIXELS
                {
                    return Err(bad(
                        "The picture is larger than 4096 pixels on a side or 2,000,000 pixels in all.",
                    ));
                }
                r.width = w;
                r.height = h;
                frame = Some((code, n));
            }
            0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf => {
                return Err(bad("This kind of JPEG coding is not accepted."))
            }
            0xdb => {
                if body.is_empty() {
                    return Err(bad("A table is empty."));
                }
                dqt = true;
            }
            0xc4 => {
                if body.len() < 17 {
                    return Err(bad("A table is too short."));
                }
                dht = true;
            }
            0xda => {
                let Some((_, n)) = frame else {
                    return Err(bad("The picture data comes before the header."));
                };
                if !dqt || !dht {
                    return Err(bad("A table is missing."));
                }
                if body.is_empty()
                    || body[0] == 0
                    || body[0] > n
                    || body.len() != 4 + 2 * body[0] as usize
                {
                    return Err(bad("A scan header is not valid."));
                }
                scans += 1;
                // entropy-coded data: stuffed 0xff00 and restart markers belong to it; any other marker ends it
                while pos < b.len() {
                    if b[pos] != 0xff {
                        pos += 1;
                        continue;
                    }
                    match b.get(pos + 1) {
                        Some(0x00) | Some(0xd0..=0xd7) => pos += 2,
                        Some(_) => break,
                        None => return Err(bad("The file is cut short.")),
                    }
                }
            }
            0xe1 => {
                if body.starts_with(b"Exif\0\0") {
                    match exif_has_gps(body) {
                        Ok(true) => return Err(location()),
                        Ok(false) => {}
                        Err(_) => return Err(bad("The picture's metadata is damaged.")),
                    }
                } else if body.starts_with(b"http://ns.adobe.com/xap/1.0/\0") && xmp_has_gps(body) {
                    return Err(location());
                }
            }
            0xdd | 0xde..=0xdf | 0xe0 | 0xe2..=0xef | 0xfe => {}
            _ => return Err(bad("The file has a part this page does not accept.")),
        }
    }
}
