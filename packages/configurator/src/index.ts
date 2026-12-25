// @osnova-cpq/configurator: importing this module defines <osnova-configurator> (once). Types for the element and its events.
import { OsnovaConfiguratorElement, setScriptBase } from './element'

export { OsnovaConfiguratorElement, siblingUrl } from './element'
export type { OsnovaBasketChangeDetail, OsnovaChangeDetail, OsnovaCompleteDetail, OsnovaErrorDetail, OsnovaEventMap, OsnovaExchangeDetail, OsnovaQuoteRequestedDetail } from './events'
export type { Resolver, ResolverLoader } from './visuals'

/** Define the element under the default tag name, or under another one (as a subclass: a constructor registers only once). Safe to call twice. */
export function define(tagName = 'osnova-configurator'): void {
  if (typeof customElements === 'undefined' || customElements.get(tagName)) return
  customElements.define(tagName, tagName === 'osnova-configurator' ? OsnovaConfiguratorElement : class extends OsnovaConfiguratorElement {})
}

declare global {
  interface HTMLElementTagNameMap {
    'osnova-configurator': OsnovaConfiguratorElement
  }
}

// `visuals.js` sits next to this file. A module knows its own address; a classic script knows it only while it runs, so it is read here.
const classic = typeof document !== 'undefined' && document.currentScript instanceof HTMLScriptElement ? document.currentScript.src : ''
setScriptBase(classic || (import.meta as { url?: string }).url || '')
define()
