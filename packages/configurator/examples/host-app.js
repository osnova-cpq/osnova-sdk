// Host-API example script (B8): uses only documented attributes, properties, methods, events and named slots.
const el = document.getElementById('cfg')
const meta = document.getElementById('exchange-meta')
const body = document.getElementById('exchange-body')
const btnEn = document.getElementById('lang-en')
const btnUk = document.getElementById('lang-uk')
const btnTheme = document.getElementById('theme-toggle')
const btnReview = document.getElementById('jump-review')

if (location.search) el.setAttribute('link', location.search)

// B4: keep the page URL synced with the element's link without restarting on Back/Forward
let syncing = false
// The first link, and the one a Back or Forward leads to, take the place of the address on screen: a new entry would trap the Back button
let replaceNext = true
el.addEventListener('osnova-change', (ev) => {
  if (syncing) return
  const link = ev.detail.link
  if (!link) return
  const next = `?${link}`
  const replace = replaceNext
  replaceNext = false
  if (location.search !== next) history[replace ? 'replaceState' : 'pushState']({ link }, '', `${location.pathname}${next}`)
})

window.addEventListener('popstate', () => {
  syncing = true
  replaceNext = true
  try {
    if (typeof el.applyLink === 'function') el.applyLink(location.search)
    else el.setAttribute('link', location.search)
  } finally {
    syncing = false
    if (`?${el.currentLink}` === location.search) replaceNext = false
  }
})

// B4: display the last /v1/evaluate exchange (never contains the API key)
el.addEventListener('osnova-exchange', (ev) => {
  const ex = ev.detail
  meta.textContent = `status=${ex.status} error=${ex.error ?? 'none'} requestId=${ex.requestId ?? 'none'} durationMs=${ex.durationMs}`
  body.textContent = JSON.stringify({ request: ex.request, reply: ex.reply }, null, 2)
})

// B4: switch language in place without a request
function setLang(lang) {
  el.setAttribute('locale', lang)
  document.documentElement.lang = lang
  btnEn.setAttribute('aria-pressed', String(lang === 'en'))
  btnUk.setAttribute('aria-pressed', String(lang === 'uk'))
}
btnEn.addEventListener('click', () => setLang('en'))
btnUk.addEventListener('click', () => setLang('uk'))

// B4: programmatic navigation via goToStep
btnReview.addEventListener('click', () => {
  customElements.whenDefined('osnova-configurator').then(() => el.goToStep('review'))
})

// B7: light/dark theme switching via CSS custom properties only
btnTheme.addEventListener('click', () => {
  const dark = document.documentElement.classList.toggle('dark')
  btnTheme.setAttribute('aria-pressed', String(dark))
  btnTheme.textContent = dark ? 'Light' : 'Dark'
})
