//! Where a picture was taken (feature 018). The stored copy of an option picture is served unchanged to every buyer, so a picture that
//! records a location is refused rather than published. Two places are looked at: the GPS pointer of the first EXIF directory, and the
//! GPS names inside an XMP packet. Nothing else of the metadata is judged. The reading is bounded: every offset is checked, no loop runs
//! longer than the block it reads, nothing recurses.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unreadable;

/// `Err` when the TIFF block cannot be read as EXIF; `Ok(true)` when its first directory points at a GPS directory.
pub fn exif_has_gps(block: &[u8]) -> Result<bool, Unreadable> {
    // an EXIF segment starts with "Exif\0\0"; a WebP EXIF chunk may or may not
    let t = block.strip_prefix(b"Exif\0\0").unwrap_or(block);
    let big = match t.get(..4) {
        Some(b"II*\0") => false,
        Some(b"MM\0*") => true,
        _ => return Err(Unreadable),
    };
    let u16_at = |at: usize| -> Result<u16, Unreadable> {
        let b = t
            .get(at..at.checked_add(2).ok_or(Unreadable)?)
            .ok_or(Unreadable)?;
        Ok(if big {
            u16::from_be_bytes([b[0], b[1]])
        } else {
            u16::from_le_bytes([b[0], b[1]])
        })
    };
    let u32_at = |at: usize| -> Result<u32, Unreadable> {
        let b = t
            .get(at..at.checked_add(4).ok_or(Unreadable)?)
            .ok_or(Unreadable)?;
        Ok(if big {
            u32::from_be_bytes([b[0], b[1], b[2], b[3]])
        } else {
            u32::from_le_bytes([b[0], b[1], b[2], b[3]])
        })
    };
    let ifd = u32_at(4)? as usize;
    let count = u16_at(ifd)? as usize;
    let entries = ifd.checked_add(2).ok_or(Unreadable)?;
    let end = count
        .checked_mul(12)
        .and_then(|n| n.checked_add(entries))
        .ok_or(Unreadable)?;
    if end > t.len() {
        return Err(Unreadable);
    }
    for i in 0..count {
        if u16_at(entries + i * 12)? == 0x8825 {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Whether an XMP packet names a GPS position.
pub fn xmp_has_gps(packet: &[u8]) -> bool {
    contains(packet, b"GPSLatitude") || contains(packet, b"GPSLongitude")
}

fn contains(hay: &[u8], needle: &[u8]) -> bool {
    hay.len() >= needle.len() && hay.windows(needle.len()).any(|w| w == needle)
}
