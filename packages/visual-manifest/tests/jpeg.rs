mod common;
use common::*;
use visual_manifest::inspect_jpeg;

fn codes(b: &[u8]) -> Vec<&'static str> {
    inspect_jpeg(b).problems.iter().map(|p| p.code).collect()
}

#[test]
fn baseline_extended_and_progressive_files_are_accepted() {
    for sof in [0xc0, 0xc1, 0xc2] {
        let mut j = Jpeg::new(800, 600);
        j.sof = sof;
        if sof == 0xc2 {
            j.scans = 3;
        }
        let r = inspect_jpeg(&j.bytes());
        assert!(r.ok, "sof {sof:x}: {:?}", r.problems);
        assert_eq!((r.width, r.height), (800, 600));
    }
    let mut gray = Jpeg::new(64, 64);
    gray.components = 1;
    assert!(inspect_jpeg(&gray.bytes()).ok);
    assert!(inspect_jpeg(&jpeg(1414, 1414)).ok);
    assert!(inspect_jpeg(&jpeg(4096, 488)).ok);
}

#[test]
fn metadata_that_records_no_location_is_accepted() {
    let mut j = Jpeg::new(100, 100);
    j.extra = vec![
        app1_exif(false),
        app1_xmp("<x:xmpmeta><dc:title>A swatch</dc:title></x:xmpmeta>"),
        seg(0xe2, b"ICC_PROFILE\0\x01\x01data"),
    ];
    let r = inspect_jpeg(&j.bytes());
    assert!(r.ok, "{:?}", r.problems);
}

#[test]
fn a_recorded_location_is_refused() {
    let mut j = Jpeg::new(100, 100);
    j.extra = vec![app1_exif(true)];
    assert_eq!(codes(&j.bytes()), vec!["PICTURE_HAS_LOCATION"]);
    let mut big = Jpeg::new(100, 100);
    let mut body = b"Exif\0\0".to_vec();
    body.extend_from_slice(&tiff(true, true));
    big.extra = vec![seg(0xe1, &body)];
    assert_eq!(codes(&big.bytes()), vec!["PICTURE_HAS_LOCATION"]);
    let mut xmp = Jpeg::new(100, 100);
    xmp.extra = vec![app1_xmp("<rdf:Description exif:GPSLatitude=\"50,27.1N\"/>")];
    assert_eq!(codes(&xmp.bytes()), vec!["PICTURE_HAS_LOCATION"]);
    let mut lon = Jpeg::new(100, 100);
    lon.extra = vec![app1_xmp("<exif:GPSLongitude>30,31E</exif:GPSLongitude>")];
    assert_eq!(codes(&lon.bytes()), vec!["PICTURE_HAS_LOCATION"]);
}

#[test]
fn bounds_are_pixels_not_only_file_size() {
    assert!(codes(&jpeg(4097, 10)).contains(&"VISUAL_JPEG_INVALID"));
    assert!(codes(&jpeg(1500, 1400)).contains(&"VISUAL_JPEG_INVALID")); // 2.1 MP
    assert!(codes(&jpeg(0, 10)).contains(&"VISUAL_JPEG_INVALID"));
    assert!(codes(&jpeg(10, 0)).contains(&"VISUAL_JPEG_INVALID"));
    let mut big = jpeg(100, 100);
    big.extend(std::iter::repeat_n(0u8, 2 * 1024 * 1024));
    assert!(codes(&big).contains(&"VISUAL_ASSET_TOO_LARGE"));
}

#[test]
fn damaged_and_unsupported_files_are_refused() {
    let ok = jpeg(10, 10);
    let mut cut = ok.clone();
    cut.truncate(cut.len() - 1);
    assert!(codes(&cut).contains(&"VISUAL_JPEG_INVALID"));
    let mut trailing = Jpeg::new(10, 10);
    trailing.trailing = vec![0];
    assert!(codes(&trailing.bytes()).contains(&"VISUAL_JPEG_INVALID"));
    let mut no_end = Jpeg::new(10, 10);
    no_end.eoi = false;
    assert!(codes(&no_end.bytes()).contains(&"VISUAL_JPEG_INVALID"));
    let mut no_q = Jpeg::new(10, 10);
    no_q.dqt = false;
    assert!(codes(&no_q.bytes()).contains(&"VISUAL_JPEG_INVALID"));
    let mut no_h = Jpeg::new(10, 10);
    no_h.dht = false;
    assert!(codes(&no_h.bytes()).contains(&"VISUAL_JPEG_INVALID"));
    for sof in [0xc3, 0xc9, 0xca, 0xc5] {
        let mut j = Jpeg::new(10, 10);
        j.sof = sof;
        assert!(
            codes(&j.bytes()).contains(&"VISUAL_JPEG_INVALID"),
            "sof {sof:x}"
        );
    }
    let mut twelve = Jpeg::new(10, 10);
    twelve.precision = 12;
    assert!(codes(&twelve.bytes()).contains(&"VISUAL_JPEG_INVALID"));
    let mut cmyk = Jpeg::new(10, 10);
    cmyk.components = 4;
    assert!(codes(&cmyk.bytes()).contains(&"VISUAL_JPEG_INVALID"));
    let mut two = Jpeg::new(10, 10);
    two.components = 2;
    assert!(codes(&two.bytes()).contains(&"VISUAL_JPEG_INVALID"));
    assert!(codes(b"GIF89a").contains(&"VISUAL_JPEG_INVALID"));
    assert!(codes(&[]).contains(&"VISUAL_JPEG_INVALID"));
    assert!(codes(&[0xff, 0xd8]).contains(&"VISUAL_JPEG_INVALID"));
}

#[test]
fn a_segment_longer_than_the_file_is_refused() {
    let mut j = jpeg(10, 10);
    j[4] = 0xff;
    j[5] = 0xff; // the first segment claims 65,535 bytes
    assert!(codes(&j).contains(&"VISUAL_JPEG_INVALID"));
}

#[test]
fn a_metadata_block_that_cannot_be_read_is_refused() {
    let mut body = b"Exif\0\0II*\0".to_vec();
    body.extend_from_slice(&0xffff_fff0u32.to_le_bytes()); // IFD0 far outside the block
    let mut j = Jpeg::new(10, 10);
    j.extra = vec![seg(0xe1, &body)];
    assert!(codes(&j.bytes()).contains(&"VISUAL_JPEG_INVALID"));
}
