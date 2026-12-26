// The enlarged picture or drawing: a modal <dialog> beside the element's view (a redraw of the view never touches it). It zooms by the
// image's own width, so a drawing stays sharp, and supports pinch, Ctrl/⌘+wheel, keyboard (+/-/0/Arrows), buttons, and single-pointer pan.
import { h } from './dom'
import type { MediaStrings } from './media-strings'

const MIN = 1
const MAX = 6
const PAN_STEP = 48

export function openZoom(root: ShadowRoot, t: MediaStrings, image: { src: string; alt: string; title: string; drawing: boolean }, onClose: () => void): HTMLDialogElement {
  let scale = MIN
  let fitted = 0
  const pointers = new Map<number, { x: number; y: number }>()
  let pinch: { dist: number; scale: number; midX: number; midY: number } | null = null

  const img = h('img', { src: image.src, alt: image.alt, referrerpolicy: 'no-referrer', draggable: 'false' })
  const frame = h('div', { class: `zoom-frame${image.drawing ? ' sheet' : ''}`, tabindex: '0', role: 'group', 'aria-label': image.title, 'data-scale': '1' }, img)

  const zoom = (to: number, clientX?: number, clientY?: number) => {
    if (scale === MIN) fitted = img.clientWidth || fitted
    const next = Math.round(Math.min(MAX, Math.max(MIN, to)) * 100) / 100
    const rect = frame.getBoundingClientRect?.()
    const hasPoint = clientX !== undefined && clientY !== undefined && rect && rect.width > 0 && rect.height > 0
    const fx = hasPoint ? clientX - rect.left : frame.clientWidth / 2
    const fy = hasPoint ? clientY - rect.top : frame.clientHeight / 2
    const x = (frame.scrollLeft + fx) / (frame.scrollWidth || 1)
    const y = (frame.scrollTop + fy) / (frame.scrollHeight || 1)
    scale = next
    frame.dataset.scale = String(next)
    img.classList.toggle('zoomed', next > MIN)
    img.style.width = next > MIN && fitted > 0 ? `${Math.round(fitted * next)}px` : ''
    if (next <= MIN) {
      frame.scrollLeft = 0
      frame.scrollTop = 0
    } else {
      frame.scrollLeft = x * frame.scrollWidth - fx
      frame.scrollTop = y * frame.scrollHeight - fy
    }
  }

  frame.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    zoom(scale * (e.deltaY < 0 ? 1.15 : 0.87), e.clientX, e.clientY)
  }, { passive: false })

  frame.addEventListener('pointerdown', (e) => {
    if (frame.setPointerCapture) {
      try { frame.setPointerCapture(e.pointerId) } catch { /* synthetic event */ }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values())
      if (a && b) {
        pinch = { dist: Math.hypot(b.x - a.x, b.y - a.y) || 1, scale, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 }
      }
    }
  })

  frame.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId)
    if (!prev) {
      if (e.pointerType === 'mouse' && e.buttons === 1) frame.scrollBy?.(-e.movementX, -e.movementY)
      return
    }
    const cur = { x: e.clientX, y: e.clientY }
    pointers.set(e.pointerId, cur)
    if (pointers.size === 1) {
      if (scale > MIN) frame.scrollBy?.(prev.x - cur.x, prev.y - cur.y)
      return
    }
    if (pointers.size === 2 && pinch) {
      const [a, b] = Array.from(pointers.values())
      if (!a || !b) return
      const dist = Math.hypot(b.x - a.x, b.y - a.y)
      const midX = (a.x + b.x) / 2
      const midY = (a.y + b.y) / 2
      const dx = pinch.midX - midX
      const dy = pinch.midY - midY
      pinch.midX = midX
      pinch.midY = midY
      zoom(pinch.scale * (dist / pinch.dist), midX, midY)
      if (scale > MIN && (dx || dy)) frame.scrollBy?.(dx, dy)
    }
  })

  const endPointer = (e: PointerEvent) => {
    pointers.delete(e.pointerId)
    if (pointers.size < 2) pinch = null
  }
  frame.addEventListener('pointerup', endPointer)
  frame.addEventListener('pointercancel', endPointer)

  const button = (label: string, sign: string, onclick: () => void) => h('button', { type: 'button', class: 'btn zoom-btn', part: 'button', 'aria-label': label, title: label, onclick }, sign)
  const dialog = h('dialog', { class: 'zoom', 'aria-label': image.title, onclick: (e) => { if (e.target === dialog) dialog.close() } },
    h('div', { class: 'zoom-body' },
      h('div', { class: 'zoom-row' }, h('strong', {}, image.title), h('button', { type: 'button', class: 'btn', part: 'button', onclick: () => dialog.close() }, t.close)),
      frame,
      h('div', { class: 'zoom-row end' }, button(t.zoomIn, '+', () => zoom(scale * 1.25)), button(t.zoomOut, '−', () => zoom(scale / 1.25)), button(t.zoomReset, '1:1', () => zoom(MIN)))))

  dialog.addEventListener('keydown', (e) => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoom(scale * 1.25) }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoom(scale / 1.25) }
    else if (e.key === '0') { e.preventDefault(); zoom(MIN) }
    else if (scale > MIN) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); frame.scrollBy?.(-PAN_STEP, 0) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); frame.scrollBy?.(PAN_STEP, 0) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); frame.scrollBy?.(0, -PAN_STEP) }
      else if (e.key === 'ArrowDown') { e.preventDefault(); frame.scrollBy?.(0, PAN_STEP) }
    }
  })

  dialog.addEventListener('close', () => { dialog.remove(); onClose() })
  root.append(dialog)
  if (typeof dialog.showModal === 'function') dialog.showModal()
  else dialog.setAttribute('open', '')
  return dialog
}
