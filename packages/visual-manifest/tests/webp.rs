mod common;
use common::*;
use visual_manifest::inspect_webp;

fn codes(b: &[u8]) -> Vec<&'static str> {
    inspect_webp(b).problems.iter().map(|p| p.code).collect()
}

fn exif(gps: bool) -> Vec<u8> {
    tiff(gps, false)
}

#[test]
fn lossy_lossless_and_extended_files_are_accepted() {
    let r = inspect_webp(&webp_lossy(800, 600));
    assert!(r.ok, "{:?}", r.problems);
    assert_eq!((r.width, r.height), (800, 600));
    let r = inspect_webp(&webp_lossless(640, 480));
    assert!(r.ok, "{:?}", r.problems);
    assert_eq!((r.width, r.height), (640, 480));
    let alpha = riff(&[
        (b"VP8X", vp8x(0x10, 320, 200)),
        (b"ALPH", vec![0, 1, 2]),
        (b"VP8 ", vp8(320, 200)),
    ]);
    assert!(inspect_webp(&alpha).ok);
    let lossless_ext = riff(&[(b"VP8X", vp8x(0x10, 32, 32)), (b"VP8L", vp8l(32, 32))]);
    assert!(inspect_webp(&lossless_ext).ok);
    assert!(inspect_webp(&webp_lossy(1414, 1414)).ok);
    assert!(inspect_webp(&webp_lossy(4096, 488)).ok);
}

#[test]
fn metadata_that_records_no_location_is_accepted() {
    let f = riff(&[
        (b"VP8X", vp8x(0x2c, 64, 64)),
        (b"ICCP", vec![1, 2, 3]),
        (b"VP8 ", vp8(64, 64)),
        (b"EXIF", exif(false)),
        (
            b"XMP ",
            b"<x:xmpmeta><dc:title>A swatch</dc:title></x:xmpmeta>".to_vec(),
        ),
    ]);
    let r = inspect_webp(&f);
    assert!(r.ok, "{:?}", r.problems);
}

#[test]
fn a_recorded_location_is_refused() {
    let with_exif = riff(&[
        (b"VP8X", vp8x(0x08, 64, 64)),
        (b"VP8 ", vp8(64, 64)),
        (b"EXIF", exif(true)),
    ]);
    assert_eq!(codes(&with_exif), vec!["PICTURE_HAS_LOCATION"]);
    let mut prefixed = b"Exif\0\0".to_vec();
    prefixed.extend_from_slice(&exif(true));
    let with_prefix = riff(&[
        (b"VP8X", vp8x(0x08, 64, 64)),
        (b"VP8 ", vp8(64, 64)),
        (b"EXIF", prefixed),
    ]);
    assert_eq!(codes(&with_prefix), vec!["PICTURE_HAS_LOCATION"]);
    let with_xmp = riff(&[
        (b"VP8X", vp8x(0x04, 64, 64)),
        (b"VP8 ", vp8(64, 64)),
        (b"XMP ", b"<exif:GPSLatitude>1</exif:GPSLatitude>".to_vec()),
    ]);
    assert_eq!(codes(&with_xmp), vec!["PICTURE_HAS_LOCATION"]);
}

#[test]
fn animation_is_refused() {
    let flagged = riff(&[(b"VP8X", vp8x(0x02, 64, 64)), (b"VP8 ", vp8(64, 64))]);
    assert!(codes(&flagged).contains(&"VISUAL_WEBP_INVALID"));
    let anim = riff(&[
        (b"VP8X", vp8x(0x02, 64, 64)),
        (b"ANIM", vec![0; 6]),
        (b"ANMF", vec![0; 16]),
    ]);
    assert!(codes(&anim).contains(&"VISUAL_WEBP_INVALID"));
    let hidden = riff(&[
        (b"VP8X", vp8x(0x00, 64, 64)),
        (b"ANIM", vec![0; 6]),
        (b"VP8 ", vp8(64, 64)),
    ]);
    assert!(codes(&hidden).contains(&"VISUAL_WEBP_INVALID"));
}

#[test]
fn bounds_are_pixels_not_only_file_size() {
    assert!(codes(&webp_lossy(4097, 10)).contains(&"VISUAL_WEBP_INVALID"));
    assert!(codes(&webp_lossy(1500, 1400)).contains(&"VISUAL_WEBP_INVALID"));
    assert!(codes(&webp_lossy(0, 10)).contains(&"VISUAL_WEBP_INVALID"));
    assert!(codes(&webp_lossless(4097, 10)).contains(&"VISUAL_WEBP_INVALID"));
    let mut big = webp_lossy(10, 10);
    big.extend(std::iter::repeat_n(0u8, 2 * 1024 * 1024));
    assert!(codes(&big).contains(&"VISUAL_ASSET_TOO_LARGE"));
}

#[test]
fn damaged_files_are_refused() {
    let ok = webp_lossy(10, 10);
    let mut cut = ok.clone();
    cut.truncate(cut.len() - 1);
    assert!(codes(&cut).contains(&"VISUAL_WEBP_INVALID"));
    let mut trailing = ok.clone();
    trailing.push(0);
    assert!(codes(&trailing).contains(&"VISUAL_WEBP_INVALID"));
    let mut wrong_size = ok.clone();
    wrong_size[4] = wrong_size[4].wrapping_add(2);
    assert!(codes(&wrong_size).contains(&"VISUAL_WEBP_INVALID"));
    let mut wrong_form = ok.clone();
    wrong_form[8..12].copy_from_slice(b"WAVE");
    assert!(codes(&wrong_form).contains(&"VISUAL_WEBP_INVALID"));
    let mut bad_start = ok.clone();
    bad_start[23] = 0; // the start code of the lossy bitstream
    assert!(codes(&bad_start).contains(&"VISUAL_WEBP_INVALID"));
    let mut bad_sig = webp_lossless(10, 10);
    bad_sig[20] = 0;
    assert!(codes(&bad_sig).contains(&"VISUAL_WEBP_INVALID"));
    let mismatch = riff(&[(b"VP8X", vp8x(0x00, 64, 64)), (b"VP8 ", vp8(32, 32))]);
    assert!(codes(&mismatch).contains(&"VISUAL_WEBP_INVALID"));
    let two = riff(&[(b"VP8 ", vp8(10, 10)), (b"VP8 ", vp8(10, 10))]);
    assert!(codes(&two).contains(&"VISUAL_WEBP_INVALID"));
    let none = riff(&[(b"EXIF", exif(false))]);
    assert!(codes(&none).contains(&"VISUAL_WEBP_INVALID"));
    let long_chunk = {
        let mut f = webp_lossy(10, 10);
        f[16] = 0xff;
        f[17] = 0xff;
        f
    };
    assert!(codes(&long_chunk).contains(&"VISUAL_WEBP_INVALID"));
    assert!(codes(b"RIFF").contains(&"VISUAL_WEBP_INVALID"));
    assert!(codes(&[]).contains(&"VISUAL_WEBP_INVALID"));
    assert!(codes(b"GIF89a").contains(&"VISUAL_WEBP_INVALID"));
}

/// A part that claims 2^32 - 1 or 2^32 - 2 bytes is refused. On wasm32 the padded length used to wrap round to 0 and the slice
/// after it panicked (the Admin UI and the npm package run this crate there).
#[test]
fn a_part_with_the_largest_length_is_refused() {
    for len in [u32::MAX, u32::MAX - 1, u32::MAX - 20] {
        let mut f = webp_lossy(800, 600);
        f[16..20].copy_from_slice(&len.to_le_bytes());
        assert_eq!(codes(&f), ["VISUAL_WEBP_INVALID"]);
    }
}
