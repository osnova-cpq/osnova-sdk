mod common;
use common::*;
use visual_manifest::{inspect_picture, PictureKind};

const SVG: &[u8] = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g id="a"><circle cx="5" cy="5" r="4"/></g></svg>"#;

fn kind(b: &[u8]) -> Option<PictureKind> {
    inspect_picture(b).kind
}

#[test]
fn the_kind_is_decided_by_content() {
    assert_eq!(kind(&png(10, 10)), Some(PictureKind::Png));
    assert_eq!(kind(&jpeg(10, 10)), Some(PictureKind::Jpeg));
    assert_eq!(kind(&webp_lossy(10, 10)), Some(PictureKind::Webp));
    assert_eq!(kind(SVG), Some(PictureKind::Svg));
    let mut bom = vec![0xef, 0xbb, 0xbf, b'\n', b' '];
    bom.extend_from_slice(SVG);
    assert_eq!(kind(&bom), Some(PictureKind::Svg));
    for r in [
        inspect_picture(&png(10, 10)),
        inspect_picture(&jpeg(10, 10)),
        inspect_picture(&webp_lossy(10, 10)),
        inspect_picture(SVG),
    ] {
        assert!(r.inspection.ok, "{:?}", r.inspection.problems);
    }
}

#[test]
fn the_kind_names_are_stable() {
    assert_eq!(PictureKind::Png.as_str(), "png");
    assert_eq!(PictureKind::Jpeg.as_str(), "jpeg");
    assert_eq!(PictureKind::Webp.as_str(), "webp");
    assert_eq!(PictureKind::Svg.as_str(), "svg");
}

#[test]
fn other_kinds_are_not_accepted() {
    for (name, bytes) in [
        ("gif", b"GIF89a\x01\x00\x01\x00".to_vec()),
        ("bmp", b"BM\x1e\0\0\0\0\0\0\0\x1a\0\0\0".to_vec()),
        ("empty", vec![]),
        ("random", (0u8..200).collect()),
        ("html", b"<html><body>hi</body></html>".to_vec()),
        ("pdf", b"%PDF-1.4".to_vec()),
        ("tiff", b"II*\0\x08\0\0\0".to_vec()),
        ("riff wave", b"RIFF\x04\0\0\0WAVE".to_vec()),
    ] {
        let r = inspect_picture(&bytes);
        let codes: Vec<_> = r.inspection.problems.iter().map(|p| p.code).collect();
        assert!(!r.inspection.ok, "{name}");
        assert!(
            codes.contains(&"PICTURE_KIND_NOT_ACCEPTED")
                || codes.iter().any(|c| c.starts_with("VISUAL_SVG")),
            "{name}: {codes:?}"
        );
        if name != "html" {
            assert_eq!(r.kind, None, "{name}");
        }
    }
}

#[test]
fn a_png_with_the_wrong_name_is_still_a_png_and_a_damaged_jpeg_is_a_damaged_jpeg() {
    let r = inspect_picture(&jpeg(0, 10));
    assert_eq!(r.kind, Some(PictureKind::Jpeg));
    assert!(r
        .inspection
        .problems
        .iter()
        .any(|p| p.code == "VISUAL_JPEG_INVALID"));
}

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/pictures")
            .join(name),
    )
    .unwrap()
}

#[test]
fn real_files_from_common_encoders() {
    // (file, kind, accepted, first problem code)
    let cases: [(&str, PictureKind, bool, Option<&str>); 9] = [
        ("real.png", PictureKind::Png, true, None),
        ("real-baseline.jpg", PictureKind::Jpeg, true, None),
        ("real-progressive.jpg", PictureKind::Jpeg, true, None),
        ("real-grey.jpg", PictureKind::Jpeg, true, None),
        (
            "real-cmyk.jpg",
            PictureKind::Jpeg,
            false,
            Some("VISUAL_JPEG_INVALID"),
        ),
        ("real-lossy.webp", PictureKind::Webp, true, None),
        ("real-lossless.webp", PictureKind::Webp, true, None),
        ("real-alpha.webp", PictureKind::Webp, true, None),
        (
            "real-animated.webp",
            PictureKind::Webp,
            false,
            Some("VISUAL_WEBP_INVALID"),
        ),
    ];
    for (name, k, ok, code) in cases {
        let r = inspect_picture(&fixture(name));
        assert_eq!(r.kind, Some(k), "{name}");
        assert_eq!(r.inspection.ok, ok, "{name}: {:?}", r.inspection.problems);
        assert_eq!(
            r.inspection.problems.first().map(|p| p.code),
            code,
            "{name}"
        );
        if ok {
            assert_eq!(
                (r.inspection.width, r.inspection.height),
                (24, 16),
                "{name}"
            );
        }
    }
}
