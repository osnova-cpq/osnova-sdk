mod common;
use common::{crc32, png, png_with_chunks, tiff};
use visual_manifest::inspect_png;

fn codes(b: &[u8]) -> Vec<&'static str> {
    inspect_png(b).problems.iter().map(|p| p.code).collect()
}

#[test]
fn a_well_formed_png_within_bounds_is_accepted() {
    let r = inspect_png(&png(800, 600));
    assert!(r.ok, "{:?}", r.problems);
    assert_eq!((r.width, r.height), (800, 600));
    assert!(inspect_png(&png(1414, 1414)).ok);
    assert!(inspect_png(&png(4096, 488)).ok); // a wide banner within the pixel budget
}

#[test]
fn bounds_are_pixels_not_only_file_size() {
    assert!(codes(&png(4097, 10)).contains(&"VISUAL_PNG_INVALID"));
    assert!(codes(&png(1500, 1400)).contains(&"VISUAL_PNG_INVALID")); // 2.1 MP
    assert!(codes(&png(0, 10)).contains(&"VISUAL_PNG_INVALID"));
}

#[test]
fn damaged_files_are_refused() {
    assert!(codes(b"GIF89a").contains(&"VISUAL_PNG_INVALID"));
    let mut cut = png(10, 10);
    cut.truncate(cut.len() - 5);
    assert!(codes(&cut).contains(&"VISUAL_PNG_INVALID"));
    let mut bad_crc = png(10, 10);
    bad_crc[29] ^= 1; // inside IHDR data
    assert!(codes(&bad_crc).contains(&"VISUAL_PNG_INVALID"));
    let mut trailing = png(10, 10);
    trailing.extend_from_slice(b"junk");
    assert!(codes(&trailing).contains(&"VISUAL_PNG_INVALID"));
    let big = vec![0u8; 3 * 1024 * 1024];
    assert!(codes(&big).contains(&"VISUAL_ASSET_TOO_LARGE"));
    let _ = crc32(b"");
}

#[test]
fn apng_chunks_are_refused() {
    assert_eq!(
        codes(&png_with_chunks(10, 10, &[(b"acTL", &[0; 8])])),
        vec!["VISUAL_PNG_INVALID"]
    );
    assert_eq!(
        codes(&png_with_chunks(10, 10, &[(b"fcTL", &[0; 26])])),
        vec!["VISUAL_PNG_INVALID"]
    );
    assert_eq!(
        codes(&png_with_chunks(10, 10, &[(b"fdAT", &[0; 8])])),
        vec!["VISUAL_PNG_INVALID"]
    );
}

#[test]
fn exif_and_xmp_location_and_safe_metadata_are_handled() {
    // Non-GPS EXIF + ICC profile + non-GPS XMP are accepted
    let mut safe_itxt =
        b"XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta><dc:title>Chair</dc:title></x:xmpmeta>".to_vec();
    let safe = png_with_chunks(
        32,
        32,
        &[
            (b"eXIf", &tiff(false, true)),
            (b"iCCP", b"sRGB\0\0\x78\x9c\x03\x00\x00\x00\x00\x01"),
            (b"iTXt", &safe_itxt),
        ],
    );
    let r = inspect_png(&safe);
    assert!(r.ok, "{:?}", r.problems);

    // eXIf with GPS is refused with PICTURE_HAS_LOCATION
    let exif_gps = png_with_chunks(32, 32, &[(b"eXIf", &tiff(true, false))]);
    assert_eq!(codes(&exif_gps), vec!["PICTURE_HAS_LOCATION"]);

    // Damaged eXIf is refused as invalid
    let bad_exif = png_with_chunks(32, 32, &[(b"eXIf", b"not-tiff")]);
    assert_eq!(codes(&bad_exif), vec!["VISUAL_PNG_INVALID"]);

    // iTXt XMP with GPS is refused with PICTURE_HAS_LOCATION
    safe_itxt.extend_from_slice(b"<exif:GPSLatitude>50,0N</exif:GPSLatitude>");
    let itxt_gps = png_with_chunks(32, 32, &[(b"iTXt", &safe_itxt)]);
    assert_eq!(codes(&itxt_gps), vec!["PICTURE_HAS_LOCATION"]);

    // tEXt XMP with GPS is refused with PICTURE_HAS_LOCATION
    let text_gps = png_with_chunks(
        32,
        32,
        &[(
            b"tEXt",
            b"XML:com.adobe.xmp\0<exif:GPSLongitude>30,0E</exif:GPSLongitude>",
        )],
    );
    assert_eq!(codes(&text_gps), vec!["PICTURE_HAS_LOCATION"]);

    // Compressed iTXt XMP cannot be inspected and is refused
    let compressed_itxt = png_with_chunks(
        32,
        32,
        &[(b"iTXt", b"XML:com.adobe.xmp\0\x01\x00\0\0\x78\x9c")],
    );
    assert_eq!(codes(&compressed_itxt), vec!["VISUAL_PNG_INVALID"]);
}
