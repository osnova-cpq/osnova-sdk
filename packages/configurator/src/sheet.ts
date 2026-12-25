// How CSS gets into the shadow root (rule 280). Apart from the CSS itself, so a lazy file brings only its own.
/** Adds a stylesheet to the shadow root (the lazy files bring their own beside this one). */
export function applyStyles(root: ShadowRoot, css: string): void {
  try {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]
  } catch {
    const style = document.createElement('style')
    style.textContent = css
    root.prepend(style)
  }
}
