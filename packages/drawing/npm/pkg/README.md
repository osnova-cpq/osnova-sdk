# @osnova-cpq/drawing

Shared deterministic parametric drawing engine for Osnova CPQ (feature 072).

- Pure integer (`i64`) geometry, zero floating-point arithmetic, custom deterministic sorting.
- Byte-identical SVG, structured metadata, and alt text between native Rust and WebAssembly.
- Embedded `Osnova Technical Sans` glyph outlines (subset of IBM Plex Sans under SIL OFL 1.1; see `LICENSE-FONT.txt`).
- Every generated SVG adheres to the safe SVG subset (`packages/visual-manifest/src/svg.rs`).
