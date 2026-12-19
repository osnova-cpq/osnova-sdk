mod common;
use common::*;
use proptest::prelude::*;
use visual_manifest::*;

fn manifest(rules: Vec<(Vec<u32>, u32)>) -> Visuals {
    Visuals {
        schema: SCHEMA,
        media: vec![MediaEntry::default(); 6],
        combination_views: vec![CombinationView {
            idx: 0,
            title: "v".into(),
            on_screen: true,
            on_quote: true,
            alt_template: None,
            allow_blank: false,
            depends_on: vec![0, 1, 2],
            slots: vec![CombinationSlot {
                base: Some(0),
                combinations: rules
                    .into_iter()
                    .map(|(opts, media)| CombinationRule {
                        when: opts.into_iter().map(|o| vec![o / 10, o]).collect(),
                        media,
                        alt: None,
                    })
                    .collect(),
            }],
        }],
    }
}

fn arb_rules() -> impl Strategy<Value = Vec<(Vec<u32>, u32)>> {
    prop::collection::vec((prop::collection::vec(0u32..30, 1..4), 0u32..6), 0..12)
}

proptest! {
    #[test]
    fn resolution_does_not_depend_on_selection_order_or_repetition(rules in arb_rules(), sel in prop::collection::vec(0u32..30, 0..12)) {
        let v = manifest(rules);
        let mut shuffled = sel.clone();
        shuffled.reverse();
        shuffled.extend(sel.iter().copied());
        prop_assert_eq!(resolve(&v, &sel).unwrap(), resolve(&v, &shuffled).unwrap());
    }

    #[test]
    fn resolution_is_repeatable_and_names_a_declared_picture(rules in arb_rules(), sel in prop::collection::vec(0u32..30, 0..12)) {
        let v = manifest(rules);
        let a = resolve(&v, &sel).unwrap();
        prop_assert_eq!(&a, &resolve(&v, &sel).unwrap());
        for cv in &a.combination_views {
            for slot in cv.slots.iter().flatten() {
                prop_assert!((slot.media as usize) < v.media.len());
            }
        }
    }
}

// ---- pictures (feature 018) ----

fn samples() -> Vec<Vec<u8>> {
    let mut gps = Jpeg::new(40, 30);
    gps.extra = vec![app1_exif(true)];
    let mut prog = Jpeg::new(50, 50);
    prog.sof = 0xc2;
    prog.scans = 3;
    vec![
        jpeg(64, 48),
        gps.bytes(),
        prog.bytes(),
        webp_lossy(64, 48),
        webp_lossless(64, 48),
        riff(&[
            (b"VP8X", vp8x(0x1c, 8, 8)),
            (b"VP8 ", vp8(8, 8)),
            (b"EXIF", tiff(true, false)),
            (b"XMP ", b"<x/>".to_vec()),
        ]),
        png(64, 48),
    ]
}

proptest! {
    #[test]
    fn random_bytes_never_panic_and_are_never_accepted_as_jpeg_or_webp(bytes in proptest::collection::vec(any::<u8>(), 0..400)) {
        let _ = inspect_picture(&bytes);
        prop_assert!(!inspect_jpeg(&bytes).ok);
        prop_assert!(!inspect_webp(&bytes).ok);
    }

    #[test]
    fn every_truncation_and_every_flipped_byte_is_handled(which in 0usize..7, cut in 0usize..400, at in 0usize..400, flip in 1u8..=255) {
        let s = &samples()[which];
        let n = cut.min(s.len());
        if n < s.len() {
            let r = inspect_picture(&s[..n]);
            prop_assert!(!r.inspection.ok || r.kind == Some(PictureKind::Svg));
        }
        let mut m = s.clone();
        let i = at % m.len();
        m[i] ^= flip;
        let r = inspect_picture(&m);
        if r.inspection.ok {
            // anything accepted stays within the limits
            prop_assert!(r.inspection.width >= 1 && r.inspection.height >= 1);
            prop_assert!(r.inspection.width <= 4096 && r.inspection.height <= 4096);
            prop_assert!((r.inspection.width as u64) * (r.inspection.height as u64) <= 2_000_000);
        }
    }

    #[test]
    fn dimensions_are_what_decides(w in 0u16..6000, h in 0u16..6000) {
        let fits = w >= 1 && h >= 1 && w <= 4096 && h <= 4096 && (w as u64) * (h as u64) <= 2_000_000;
        prop_assert_eq!(inspect_jpeg(&jpeg(w, h)).ok, fits);
        prop_assert_eq!(inspect_webp(&webp_lossy(w, h)).ok, fits);
        if w >= 1 && h >= 1 && w <= 16384 && h <= 16384 {
            prop_assert_eq!(inspect_webp(&webp_lossless(w as u32, h as u32)).ok, fits);
        }
    }
}
