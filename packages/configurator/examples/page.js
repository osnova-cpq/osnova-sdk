// Listening to the element's events (an external file, so a page with a strict Content-Security-Policy needs no inline script).
const el = document.querySelector('osnova-configurator')
const log = document.getElementById('log')
for (const name of ['osnova-change', 'osnova-complete', 'osnova-quote-requested', 'osnova-error']) {
  el.addEventListener(name, (e) => {
    log.setAttribute('data-last', name)
    if (name === 'osnova-quote-requested') log.textContent = `Request ${e.detail.id} sent`
    ;(window.__events ||= []).push({ name, detail: e.detail })
  })
}
