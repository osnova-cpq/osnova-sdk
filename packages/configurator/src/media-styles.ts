// The panel's own CSS, added beside the element's when media.js loads (rule 280: inside the shadow root, no inline style).
export const MEDIA_CSS = `
.panel.media{padding:0;gap:0;overflow:hidden}
.media-head{display:flex;align-items:center;justify-content:space-between;min-width:0;padding-inline-end:4px}
.media-head:has(+*){border-bottom:1px solid var(--_border)}
.media-head>:first-child{flex:1;min-width:0}
.media-head>.btn{flex:none;color:var(--_muted)}
.media-title{margin:0;padding:10px 12px;font-size:.9em;font-weight:600}
.media>.hint{margin:8px 12px}
.media svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.media .btn:has(>svg){display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:999px;list-style:none;cursor:pointer}
.media-stage{position:relative}
.tools{position:absolute;right:8px;bottom:8px;display:grid;gap:6px}
.files{position:relative}
.media-stage .btn:has(>svg){background:var(--_bg);background:color-mix(in srgb,var(--_bg) 88%,transparent);box-shadow:0 1px 4px rgba(0,0,0,.25);transition:opacity .15s}
.media-stage .btn[disabled]{transition-delay:.3s}
.files>.btn::-webkit-details-marker{display:none}
.files-menu{position:absolute;top:50%;right:calc(100% + 6px);transform:translateY(-50%);display:flex;gap:4px;padding:4px;background:var(--_bg);border-radius:var(--_radius);box-shadow:0 2px 12px rgba(0,0,0,.25)}
.files-menu .btn{padding:4px 12px;font-size:.9em}
.tabs{display:flex;gap:20px;padding:0 12px;overflow-x:auto;scrollbar-width:none;animation:osnova-more linear;animation-timeline:scroll(self inline)}
@keyframes osnova-more{0%{mask-image:linear-gradient(to left,transparent,#000 32px)}2%,98%{mask-image:linear-gradient(to right,transparent,#000 32px calc(100% - 32px),transparent)}100%{mask-image:linear-gradient(to right,transparent,#000 32px)}}
.tabs .tab{flex:none;padding:11px 0 9px;border:0;border-bottom:2px solid transparent;border-radius:0;font-size:.9em;font-weight:500;color:var(--_muted);white-space:nowrap}
.tabs .tab,.tabs .tab:hover{background:none!important}
.tabs .tab[aria-pressed=true]{color:inherit}
@media (hover:hover){.tabs .tab:hover{color:inherit}}
@media (prefers-reduced-motion:no-preference){.tabs{scroll-behavior:smooth}}
.tabs .tab[aria-pressed=true]{border-color:var(--_accent)}
.tabs .tab:focus-visible{outline-offset:-2px}
.media figure{margin:0;display:grid;place-items:center;aspect-ratio:4/3;overflow:hidden;background:var(--_bg);background:color-mix(in srgb,var(--_border) 18%,var(--_bg))}
.media figure img{display:block;width:100%;height:100%;min-height:0;object-fit:contain;transition:opacity .15s}
.media figure:has(img){cursor:zoom-in}
.media .fill img{object-fit:cover}
.media .drawing img{box-sizing:border-box;padding-right:44px}
.media figure p{padding:0 12px;text-align:center}
.media figure[aria-busy=true] img{opacity:.6;transition-delay:.3s}
.media figure.drawing:has(img),.sheet{background:#fff}
.media-strip{display:flex;gap:8px;align-items:center;padding:4px 12px;font-size:.9em}
.media-strip img{width:44px;height:32px;object-fit:contain;background:#fff;border-radius:4px;flex:none}
.media-strip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.narrow>.panel.media{z-index:2;max-height:none}
.narrow .media figure{aspect-ratio:auto;height:30vh;height:30dvh;min-height:7rem}
@media (pointer:coarse){.media .btn:has(>svg){width:44px;height:44px}.tabs .tab{min-height:44px}.media .drawing img{padding-right:52px}.narrow:has(input:not([type=radio],[type=checkbox]):focus,textarea:focus)>.panel.media{position:static}}
@media (max-height:480px){.narrow>.panel.media{position:static}}
.zoom{width:min(72rem,calc(100vw - 16px));max-width:none;max-height:calc(100vh - 16px);max-height:calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 16px);padding:0;border:1px solid var(--_border);border-radius:var(--_radius);background:var(--_bg);color:inherit;font:inherit}
.zoom::backdrop{background:rgba(0,0,0,.6)}
.zoom-body{display:grid;gap:8px;padding:12px;padding:12px max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
.zoom-row{display:flex;gap:8px;align-items:center;justify-content:space-between}
.zoom-row.end{justify-content:flex-end}
.zoom-frame{height:70vh;height:70dvh;overflow:auto;display:grid;place-items:center;place-items:safe center;overscroll-behavior:contain;touch-action:none;border-radius:4px}
.zoom-btn{min-width:44px;min-height:44px}
.zoom-frame img{display:block;max-width:100%;max-height:70vh;max-height:70dvh}
.zoom-frame img.zoomed{max-width:none;max-height:none;cursor:grab}
`
