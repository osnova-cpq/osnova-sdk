// The element's stylesheet. It lives inside the shadow root, so nothing leaks out and the page's CSS does not reach in (rule 280).
// The page themes it through CSS custom properties (inherited into the shadow tree) and ::part. It is applied as a constructable
// stylesheet, which a strict `style-src` without 'unsafe-inline' allows; a <style> element is the fallback for old browsers only.
export const CSS = `
:host{display:block;--_text:var(--osnova-color-text,#1a1a1a);color:var(--_text);font:var(--osnova-font,16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);--_bg:var(--osnova-color-bg,#fff);--_accent:var(--osnova-color-accent,#1f5fbf);--_accent-text:var(--osnova-color-accent-text,#fff);--_border:var(--osnova-color-border,#c9ced6);--_muted:var(--osnova-color-muted,#5b6472);--_danger:var(--osnova-color-danger,#b3261e);--_warn:var(--osnova-color-warning,#8a5a00);--_radius:var(--osnova-radius,8px);--_gap:var(--osnova-gap,16px)}
:host([hidden]){display:none}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
.root{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--_gap);background:var(--_bg);border-radius:var(--_radius);container-type:inline-size}
.root,.basket-dialog{padding:var(--_gap);padding:max(var(--_gap),env(safe-area-inset-top)) max(var(--_gap),env(safe-area-inset-right)) max(var(--_gap),env(safe-area-inset-bottom)) max(var(--_gap),env(safe-area-inset-left))}
.layout{display:grid;gap:var(--_gap);grid-template-columns:minmax(0,1fr);min-width:0}
.main,.aside{min-width:0}
.layout.wide{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:start}
.aside{display:grid;gap:var(--_gap);position:sticky;top:calc(var(--osnova-sticky-top,0px) + 8px)}
.narrow{display:flex;flex-direction:column;align-items:stretch}
.narrow>.nav{position:sticky;bottom:0;z-index:2;align-items:center;flex-wrap:nowrap;background:var(--_bg);padding:8px 0;padding-bottom:max(8px,env(safe-area-inset-bottom));border-top:1px solid var(--_border)}
.root[data-kbd-open] .narrow>.nav{position:static}
.root[data-kbd-open] .narrow>.panel.media{position:static}
.narrow>.panel.media{position:sticky;top:calc(var(--osnova-sticky-top,0px) + var(--_vv-top,0px));z-index:1;max-height:38vh;overflow:auto;background:var(--_bg)}
.wide h2{scroll-margin-top:calc(var(--osnova-sticky-top,0px) + 5rem)}
.narrow>.main *,.narrow>.panel:not(.media) *{scroll-margin-block:calc(38vh + 4rem) 5.5rem}
.root[data-kbd-open] .narrow *{scroll-margin-block:8px}
.main>.nav{margin-top:var(--_gap)}
.nav .sum{margin-inline:auto;text-align:center;overflow-wrap:anywhere;min-width:0;font-variant-numeric:tabular-nums}
.stepper-row{display:flex;align-items:center;gap:6px;min-width:0}
.stepper{display:flex;flex-wrap:nowrap;gap:8px;margin:0;padding:1px 1px 4px;list-style:none;overflow-x:auto;min-width:0;flex:1;scrollbar-width:thin}
.stepper li{flex:none}
.step-arrow{flex:none;padding:6px 10px;min-width:36px}
.step-arrow:not([hidden],[disabled])+.stepper{mask-image:linear-gradient(to right,transparent,#000 28px)}
.stepper:has(+.step-arrow:not([hidden],[disabled])){mask-image:linear-gradient(to left,transparent,#000 28px)}
.step-arrow:not([hidden],[disabled])+.stepper:has(+.step-arrow:not([hidden],[disabled])){mask-image:linear-gradient(to right,transparent,#000 28px calc(100% - 28px),transparent)}
.step{display:inline-flex;align-items:center;gap:6px;font:inherit;color:inherit;background:transparent;border:1px solid var(--_border);border-radius:var(--_radius);padding:8px 14px;cursor:pointer;white-space:nowrap}
.step[aria-current=step]{background:var(--_bg);background:color-mix(in srgb,var(--_accent) 9%,var(--_bg));border-color:var(--_accent);box-shadow:inset 0 0 0 1px var(--_accent)}
.step[data-status=problem]{border-color:var(--_danger)}
.step[data-status=done]::after{content:"✓";color:var(--_accent)}
.step[data-status=problem]::after{content:"!";color:var(--_danger);font-weight:700}
.stepper-mobile{position:sticky;top:calc(var(--osnova-sticky-top,0px) + var(--_vv-top,0px));z-index:3;background:var(--_bg);padding:6px 0;border-bottom:1px solid var(--_border);min-width:0}
.stepper-mobile-bar{height:3rem;display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.stepper-mobile-bar .btn{flex:none;padding:6px 12px;font-size:.9em}
.stepper-mobile-info{display:grid;min-width:0}
.stepper-mobile-info .help{margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stepper-mobile~.narrow>.panel.media{top:calc(var(--osnova-sticky-top,0px) + var(--_vv-top,0px) + 3rem + 13px)}
.stepper-sheet{display:grid;gap:6px;margin:8px 0 0;padding:8px 0 0;list-style:none;border-top:1px solid var(--_border)}
.stepper-sheet .step{width:100%;justify-content:flex-start;white-space:normal}
h2,h3,h4{margin:0 0 4px;font-size:1.1em;overflow-wrap:anywhere}
h2{font-size:1.25em;margin-bottom:12px}
.help,.hint,.why{color:var(--_muted);font-size:.9em;margin:2px 0}
.questions{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--_gap);min-width:0}
.questions section{min-width:0}
.waiting{min-height:60vh}
fieldset.question{margin:0;border:0;border-radius:4px;padding:0;min-width:0;max-width:100%}
fieldset.question[data-status=problem]{outline:1px solid var(--_danger);outline-offset:7px}
legend{font-weight:600;padding:0;overflow-wrap:anywhere}
.options{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-top:6px;min-width:0}
.options.segmented{display:flex;flex-wrap:wrap}
input[type=radio],input[type=checkbox]{width:16px;height:16px;margin:.2em 0 0;flex:none;accent-color:var(--_accent)}
.segmented input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:inherit}
.segmented .option:has(:focus-visible){outline:2px solid var(--_accent);outline-offset:2px}
.segmented .option[data-unavailable]{border-style:dashed}
.option-note{margin-top:6px}
.option{display:flex;gap:8px;align-items:flex-start;min-height:24px;min-width:0;cursor:pointer}
.option[aria-disabled=true],.option[data-unavailable]{color:var(--_muted);cursor:not-allowed}
.option .opt-box{display:inline-flex;flex:none;border-radius:4px;border:1px solid var(--_border);background:var(--_border);background:color-mix(in srgb,var(--_border) 25%,transparent)}
.option .opt-box.loaded{border-color:transparent;background:transparent}
.option .opt-swatch{width:48px;height:48px}
.option .opt-photo{width:80px;height:80px}
.option .opt-box img{width:100%;height:100%;object-fit:cover;border-radius:4px}
.unit{color:var(--_muted);flex:none}
.options.segmented .option{border:1px solid var(--_border);border-radius:var(--_radius);padding:8px 16px;align-items:center;position:relative}
.options.segmented .option:has(input:checked){background:var(--_accent);color:var(--_accent-text);border-color:var(--_accent)}
.option .text{display:grid;overflow-wrap:anywhere;min-width:0}
.option:has(.opt-box){align-items:center}
.option:has(.opt-box)>input{margin:0}
input[type=text],input[type=number],input[type=date],input[type=time],input[type=email],input[type=tel],select,textarea{font:inherit;color:inherit;background:var(--_bg);border:1px solid var(--_border);border-radius:6px;padding:8px 10px;width:100%;max-width:28rem}
textarea{min-height:5rem;resize:vertical}
label.field{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;font-weight:600;min-width:0;overflow-wrap:anywhere}
label.field :is(input,textarea,select,.unit){font-weight:400}
.row{display:flex;gap:8px;align-items:center;min-width:0}
.error{color:var(--_danger);margin:4px 0;font-size:.95em}
.notice{border-left:3px solid var(--_warn);padding:4px 10px;margin:4px 0}
.banner{border:1px solid var(--_danger);border-radius:var(--_radius);padding:8px 12px}
.banners{display:grid;gap:8px}
.banners .banner{border-color:var(--_border)}
.banners .banner-warning{border-color:var(--_warn)}
.banners .banner-error{border-color:var(--_danger)}
.nav{display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap}
button.btn{font:inherit;cursor:pointer;border:1px solid var(--_border);background:transparent;color:inherit;border-radius:var(--_radius);padding:8px 16px}
button.btn.primary{background:var(--_accent);color:var(--_accent-text);border-color:var(--_accent)}
button.btn[disabled]{opacity:.55;cursor:not-allowed;transition-delay:.3s}
:focus-visible{outline:2px solid var(--_accent);outline-offset:2px}
[data-focus=top]:focus-visible{outline:none}
.panel{border:1px solid var(--_border);border-radius:var(--_radius);padding:12px;display:grid;gap:8px;min-width:0}
.media:empty{padding:0}
.media:empty::before{content:"";aspect-ratio:4/3;margin-bottom:2.75rem}
.narrow>.media:empty::before{aspect-ratio:auto;height:30vh;height:30dvh;min-height:7rem}
.total{margin:0;font-size:1.5em;font-weight:700}
.vat{font-size:max(.75rem,.6em);font-weight:400;color:var(--_muted)}
.sum .vat{display:block}
.lines{margin:0;padding:0;list-style:none;display:grid;gap:2px}
.lines li{display:flex;justify-content:space-between;gap:12px}
dl.summary{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0}
dl.summary dt{color:var(--_muted)}
dl.summary dd{margin:0}
form.quote{display:grid;gap:12px}
.ok{border:1px solid var(--_accent);border-radius:var(--_radius);padding:12px}
[aria-busy]{transition:opacity .15s}
[aria-busy=true]{opacity:.55;transition-delay:.3s}
button.btn,.step,.segmented .option,.opt-box{transition:border-color .15s,opacity .15s}
@media (hover:hover){button.btn:not(.primary,[disabled],[aria-pressed=true]):hover,.step:not([aria-current]):hover{background:var(--_bg);background:color-mix(in srgb,var(--_border) 25%,transparent)}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important}}
.option-wrap{display:flex;flex-direction:column;gap:4px;min-width:0}
button.unblock-btn{align-self:flex-start;font-size:.85em;font-weight:400;color:var(--_muted)}
.option-wrap>.unblock-btn,.option-wrap>.unblock-box{margin-inline-start:24px}
.option-wrap:has(.opt-swatch)>.unblock-btn{margin-inline-start:80px}
.option-wrap:has(.opt-photo)>.unblock-btn{margin-inline-start:112px}
.unblock-box{border:1px solid var(--_border);border-radius:var(--_radius);padding:8px 10px;font-size:.85rem;display:grid;gap:6px;background:var(--_bg)}
.unblock-box ul{margin:0;padding-left:18px}
.unblock-actions{display:flex;gap:6px;flex-wrap:wrap}
.order-charges{margin:0;display:grid;gap:4px;font-size:.9em;color:var(--_muted)}
.order-charges .oc-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.order-charges dt{min-width:0;overflow-wrap:anywhere}
.order-charges dd{margin:0;text-align:right;font-variant-numeric:tabular-nums;flex:none}
.order-charges .oc-total{border-top:1px solid var(--_border);padding-top:4px;font-weight:600;color:var(--_text)}
.order-charges .vat{display:block;font-size:.75rem;font-weight:400;color:var(--_muted)}
.price-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.price-rec{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:.9em;color:var(--_muted)}
.price-rec .vat,.price-head .vat{display:block;text-align:right}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.recurring ul{margin:4px 0 0;padding-left:18px;font-size:.9em}
details.breakdown{border-top:1px solid var(--_border);padding:8px 0 0;font-size:.9em}
details.breakdown summary{cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;align-items:center}
details.breakdown summary::-webkit-details-marker{display:none}
details.breakdown summary::after{content:"";width:.5em;height:.5em;margin-inline-end:4px;border:solid var(--_muted);border-width:0 2px 2px 0;transform:translateY(-25%) rotate(45deg);transition:transform .15s}
details.breakdown[open] summary::after{transform:translateY(25%) rotate(225deg)}
.breakdown-body{padding-top:8px;display:grid;gap:10px}
.price-table{width:100%;border-collapse:collapse}
.price-table td{padding:4px 0;vertical-align:top;border-top:1px solid var(--_border)}
.price-table tr:first-child td{border-top:0}
.detail-note{display:block;font-size:.82em;color:var(--_muted)}
.values h4{font-size:.95em;margin:0 0 4px}
.trace-wrap{border-top:1px solid var(--_border);padding-top:8px}
.trace-toggle{background:transparent;border:0;padding:0;font:inherit;font-weight:600;color:var(--_muted);text-decoration:underline;text-underline-offset:3px;cursor:pointer;min-height:36px}
.trace-toggle:hover{color:var(--_text)}
.trace-list{margin:6px 0 0;padding:0;list-style:none;display:grid;gap:6px;font-size:.85em}
.trace-list li{display:flex;justify-content:space-between;align-items:baseline;gap:8px;border-bottom:1px solid var(--_border);padding-bottom:4px}
.trace-list li.trace-total{border-bottom:0;font-weight:700;padding-top:4px}
.trace-label,.trace-amt{font-weight:600}
.status-panel ul,.error-summary ul{margin:0;padding:0;list-style:none;display:grid;gap:6px;font-size:.9em}
.status-panel li,.error-summary li{display:grid;gap:2px}
.error-summary{border:1px solid var(--_danger);border-radius:var(--_radius);padding:10px 12px;display:grid;gap:6px;margin-bottom:8px}
.issue-links{display:flex;flex-wrap:wrap;gap:4px 12px}
.link-btn{background:transparent;border:0;padding:2px 0;font:inherit;font-size:.9em;font-weight:600;color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer;text-align:left}
.msg-problem{color:var(--_danger);margin:2px 0;font-size:.9em}
.msg-warning{color:var(--_warn);margin:2px 0;font-size:.9em}
.msg-attention{color:inherit;margin:2px 0;font-size:.9em}
.msg-note{color:var(--_muted);margin:2px 0;font-size:.9em}
.basket-summary-actions{display:grid;gap:8px;padding-top:12px;border-top:1px solid var(--_border)}
.basket-added{margin:0}
.error,.notice,.banner{overflow-wrap:anywhere}
.basket-dialog{max-width:min(40rem,96vw);width:100%;max-height:90vh;max-height:calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 1rem);overflow:auto;border:1px solid var(--_border);border-radius:var(--_radius);background:var(--_bg);color:var(--_text)}
.basket-dialog::backdrop{background:rgba(0,0,0,.45)}
.basket-dialog-body{margin-top:8px}
.basket-dialog-body>.panel{border:0;padding:0}
.basket-dialog-body h3,.basket-chars-left:empty{display:none}
.panel>.row{flex-wrap:wrap;align-items:end}
.panel>.row>.field{flex:1 1 8rem;align-self:start}
.panel>.row>.btn{min-height:42px}
.basket-list{gap:10px}
.basket-item{display:grid!important;justify-content:stretch!important;gap:6px;border-bottom:1px solid var(--_border);padding-bottom:10px}
.basket-item-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.basket-item-controls{flex-wrap:wrap}
.qty-stepper{display:inline-flex;align-items:center;border:1px solid var(--_border);border-radius:var(--_radius);overflow:hidden}
.qty-stepper input{width:3.5rem;border:0;border-inline:1px solid var(--_border);border-radius:0;text-align:center;padding:6px 4px}
.qty-stepper .qty-btn{border:0;border-radius:0;min-width:44px;min-height:44px;padding:0}
@media (pointer:coarse){button.unblock-btn{margin-block:-8px}}
@media (pointer:coarse){input,select,textarea{font-size:max(16px,1em)!important}button.btn,.step,.option,.segmented .option,.step-arrow,.unblock-btn,.qty-btn,details.breakdown summary,.trace-toggle,.link-btn{min-height:44px}.option{align-items:center}.step-arrow,.qty-btn{min-width:44px}}
`
