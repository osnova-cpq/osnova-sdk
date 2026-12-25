// A few lines of DOM building: no framework (rule 281 keeps the bundle small). Text always goes in as text nodes, never as markup.
export type Child = Node | string | null | undefined | false

type Props = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>

type Handlers = Record<string, ((e: Event) => void) | null>
// a property, not a WeakMap: each lazy file bundles its own copy of this module, and their nodes meet in one tree
type Listening = Element & { osnovaOn?: Handlers }

function run(this: Listening, e: Event): void { this.osnovaOn?.[e.type]?.(e) }

function listen(el: Listening, type: string, fn: ((e: Event) => void) | null): void {
  const on = (el.osnovaOn ??= {})
  if (!(type in on)) el.addEventListener(type, run)
  on[type] = fn
}

const keyOf = (n: Node): string => (n instanceof Element ? n.localName + (n.id || ['data-focus', 'data-q', 'data-sha-box', 'for', 'part'].map((a) => n.getAttribute(a)) + (n.classList[0] ?? '')) : n.nodeName)

/** Makes the children of `parent` what `next` says and keeps every node that stays, so focus, caret, scroll and loaded pictures stay too. */
export function redraw(parent: Element, next: (Node | string)[]): void {
  let at = parent.firstChild
  for (const x of next) {
    const n = typeof x === 'string' ? document.createTextNode(x) : x
    const key = keyOf(n)
    let old = at
    while (old && keyOf(old) !== key) old = old.nextSibling
    if (!old) { parent.insertBefore(n, at); continue }
    while (at && at !== old) { const gone = at; at = at.nextSibling; gone.remove() }
    at = old.nextSibling
    if (old !== n) same(old, n)
  }
  while (at) { const gone = at; at = at.nextSibling; gone.remove() }
}

function same(old: Node, n: Node): void {
  if (!(old instanceof Element && n instanceof Element)) {
    if (old.nodeValue !== n.nodeValue) old.nodeValue = n.nodeValue
    return
  }
  // a picture already shown, and the panel that draws itself, are left alone
  if (n.hasAttribute('data-keep') || n.hasAttribute('data-sha-box')) return
  for (const a of [...old.attributes]) if (!n.hasAttribute(a.name)) old.removeAttribute(a.name)
  for (const a of n.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value)
  const now = (n as Listening).osnovaOn ?? {}
  for (const type of Object.keys((old as Listening).osnovaOn ?? {})) if (!(type in now)) listen(old, type, null)
  for (const [type, fn] of Object.entries(now)) listen(old, type, fn)
  redraw(old, [...n.childNodes])
  const [a, b] = [old, n] as unknown as [HTMLInputElement, HTMLInputElement]
  if (/^(input|select|textarea)$/.test(n.localName)) {
    if (a.checked !== b.checked) a.checked = b.checked
    if (a.value !== b.value) a.value = b.value
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue
    if (typeof v === 'function') listen(el, k.slice(2), v)
    else if (k === 'value') (el as unknown as HTMLInputElement).value = String(v)
    else if (k === 'checked') (el as unknown as HTMLInputElement).checked = Boolean(v)
    else if (v === true) el.setAttribute(k, '')
    else el.setAttribute(k, String(v))
  }
  for (const c of children) if (c) el.append(c)
  return el
}
