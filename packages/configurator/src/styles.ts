// The element's stylesheet. It lives inside the shadow root, so nothing leaks out and the page's CSS does not reach in (rule 280).
// The page themes it through CSS custom properties (inherited into the shadow tree) and ::part. It is applied as a constructable
// stylesheet, which a strict `style-src` without 'unsafe-inline' allows; a <style> element is the fallback for old browsers only.
export const CSS = `
:host{display:block;color:var(--osnova-color-text,#1a1a1a);font:var(--osnova-font,16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);--_bg:var(--osnova-color-bg,#fff);--_accent:var(--osnova-color-accent,#1f5fbf);--_accent-text:var(--osnova-color-accent-text,#fff);--_border:var(--osnova-color-border,#c9ced6);--_muted:var(--osnova-color-muted,#5b6472);--_danger:var(--osnova-color-danger,#b3261e);--_warn:var(--osnova-color-warning,#8a5a00);--_radius:var(--osnova-radius,8px);--_gap:var(--osnova-gap,16px)}
:host([hidden]){display:none}
*,*::before,*::after{box-sizing:border-box}
.root{display:grid;gap:var(--_gap);background:var(--_bg);padding:var(--_gap);border-radius:var(--_radius);container-type:inline-size}
.layout{display:grid;gap:var(--_gap);grid-template-columns:minmax(0,1fr)}
@container (min-width:720px){.layout.has-aside{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:start}.aside{position:sticky;top:8px}}
.stepper{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.step{font:inherit;color:inherit;background:transparent;border:1px solid var(--_border);border-radius:999px;padding:6px 14px;cursor:pointer}
.step[aria-current=step]{background:var(--_accent);color:var(--_accent-text);border-color:var(--_accent)}
.step[data-status=problem]{border-color:var(--_danger)}
.step[data-status=done]::after{content:" ✓"}
.step[data-status=problem]::after{content:" !"}
h2,h3,h4{margin:0 0 4px;font-size:1.1em}
h2{font-size:1.25em}
.help,.hint,.why{color:var(--_muted);font-size:.9em;margin:2px 0}
.questions{display:grid;gap:var(--_gap)}
fieldset.question{margin:0;border:1px solid transparent;border-radius:var(--_radius);padding:8px 12px;min-width:0}
fieldset.question[data-status=problem]{border-color:var(--_danger)}
fieldset.question[data-status=todo][data-touched]{border-color:var(--_warn)}
legend{font-weight:600;padding:0}
.options{display:grid;gap:8px;margin-top:6px}
.options.segmented{display:flex;flex-wrap:wrap}
.option{display:flex;gap:8px;align-items:flex-start;cursor:pointer}
.option[aria-disabled=true],.option[data-unavailable]{color:var(--_muted);cursor:not-allowed}
.option img{width:48px;height:48px;object-fit:cover;border-radius:4px;flex:none}
.options.segmented .option{border:1px solid var(--_border);border-radius:var(--_radius);padding:6px 12px;align-items:center}
.options.segmented .option:has(input:checked){background:var(--_accent);color:var(--_accent-text);border-color:var(--_accent)}
.option .text{display:grid}
input[type=text],input[type=number],input[type=date],input[type=time],input[type=email],input[type=tel],select,textarea{font:inherit;color:inherit;background:var(--_bg);border:1px solid var(--_border);border-radius:6px;padding:8px 10px;width:100%;max-width:28rem}
textarea{min-height:5rem;resize:vertical}
label.field{display:grid;gap:4px;font-weight:600}
label.field>input,label.field>textarea,label.field>select{font-weight:400}
.row{display:flex;gap:8px;align-items:center}
.error{color:var(--_danger);margin:4px 0;font-size:.95em}
.notice{border-left:3px solid var(--_warn);padding:4px 10px;margin:4px 0}
.banner{border:1px solid var(--_danger);border-radius:var(--_radius);padding:8px 12px}
.nav{display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap}
button.btn{font:inherit;cursor:pointer;border:1px solid var(--_border);background:transparent;color:inherit;border-radius:var(--_radius);padding:8px 16px}
button.btn.primary{background:var(--_accent);color:var(--_accent-text);border-color:var(--_accent)}
button.btn[disabled]{opacity:.55;cursor:not-allowed}
:focus-visible{outline:2px solid var(--_accent);outline-offset:2px}
.panel{border:1px solid var(--_border);border-radius:var(--_radius);padding:12px;display:grid;gap:8px}
.total{font-size:1.5em;font-weight:700}
.lines{margin:0;padding:0;list-style:none;display:grid;gap:2px}
.lines li{display:flex;justify-content:space-between;gap:12px}
.picture{display:grid;gap:8px;justify-items:center}
.picture img{max-width:100%;height:auto;border-radius:var(--_radius)}
.drawing{display:grid;gap:8px;justify-items:center}
.drawing img{max-width:100%;height:auto;border-radius:var(--_radius);background:#fff}
.tabs{display:flex;gap:6px;flex-wrap:wrap}
.tab[aria-pressed=true]{background:var(--_accent);color:var(--_accent-text);border-color:var(--_accent)}
dl.summary{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0}
dl.summary dt{color:var(--_muted)}
dl.summary dd{margin:0}
form.quote{display:grid;gap:12px}
.ok{border:1px solid var(--_accent);border-radius:var(--_radius);padding:12px}
.option-wrap{display:flex;flex-direction:column;gap:4px}
.unblock-btn{align-self:flex-start;font-size:.82rem;padding:3px 8px}
.unblock-box{border:1px solid var(--_border);border-radius:var(--_radius);padding:8px 10px;font-size:.85rem;display:grid;gap:6px;background:var(--_bg)}
.unblock-box ul{margin:0;padding-left:18px}
.unblock-actions{display:flex;gap:6px;flex-wrap:wrap}
`

export function applyStyles(root: ShadowRoot): void {
  try {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(CSS)
    root.adoptedStyleSheets = [sheet]
  } catch {
    const style = document.createElement('style')
    style.textContent = CSS
    root.prepend(style)
  }
}
