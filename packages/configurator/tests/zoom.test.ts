// @vitest-environment jsdom
// B3: Enlarged picture and drawing zoom — buttons, keyboard (+/-/0/Arrows), Ctrl/⌘+wheel, 2-pointer pinch, and single-pointer pan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openZoom } from '../src/zoom'
import { mediaStrings } from '../src/media-strings'

function pointer(type: string, id: number, x: number, y: number) {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent
  Object.defineProperties(ev, {
    pointerId: { value: id },
    clientX: { value: x },
    clientY: { value: y },
    pointerType: { value: 'touch' },
    buttons: { value: type === 'pointerup' ? 0 : 1 },
  })
  return ev
}

describe('openZoom (B3)', () => {
  let host: HTMLDivElement
  let root: ShadowRoot
  let onClose: ReturnType<typeof vi.fn<() => void>>

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
    host = document.createElement('div')
    root = host.attachShadow({ mode: 'open' })
    document.body.append(host)
    onClose = vi.fn()
  })

  afterEach(() => {
    document.body.replaceChildren()
  })

  function mountZoom() {
    const dialog = openZoom(root, mediaStrings('en'), { src: 'blob:test/1', alt: 'Drawing', title: 'Front', drawing: true }, onClose)
    const frame = dialog.querySelector('.zoom-frame') as HTMLElement
    const img = dialog.querySelector('img') as HTMLImageElement
    Object.defineProperty(img, 'clientWidth', { configurable: true, value: 400 })
    const scrollBy = vi.fn()
    frame.scrollBy = scrollBy
    return { dialog, frame, img, scrollBy }
  }

  it('zooms via +, −, 1:1 buttons clamped within [1, 6] and resets cleanly', () => {
    const { dialog, frame, img } = mountZoom()
    const zoomIn = dialog.querySelector('[aria-label="Zoom in"]') as HTMLButtonElement
    const zoomOut = dialog.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement
    const reset = dialog.querySelector('[aria-label="Reset view"]') as HTMLButtonElement

    expect(frame.dataset.scale).toBe('1')
    zoomIn.click()
    expect(frame.dataset.scale).toBe('1.25')
    expect(img.style.width).toBe('500px')

    for (let i = 0; i < 12; i++) zoomIn.click()
    expect(Number(frame.dataset.scale)).toBe(6)
    expect(img.style.width).toBe('2400px')

    zoomOut.click()
    expect(Number(frame.dataset.scale)).toBeLessThan(6)

    reset.click()
    expect(frame.dataset.scale).toBe('1')
    expect(img.style.width).toBe('')

    zoomOut.click()
    expect(frame.dataset.scale).toBe('1')
  })

  it('supports keyboard zoom (+, =, -, 0) and Arrow panning when zoomed', () => {
    const { dialog, frame, scrollBy } = mountZoom()
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true }))
    expect(frame.dataset.scale).toBe('1.25')
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true, cancelable: true }))
    expect(frame.dataset.scale).toBe('1.56')
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    expect(scrollBy).toHaveBeenCalledWith(48, 0)
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true, cancelable: true }))
    expect(frame.dataset.scale).toBe('1.25')
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true }))
    expect(frame.dataset.scale).toBe('1')
  })

  it('zooms on Ctrl+wheel with preventDefault, ignores plain wheel', () => {
    const { frame } = mountZoom()
    const plain = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })
    frame.dispatchEvent(plain)
    expect(plain.defaultPrevented).toBe(false)
    expect(frame.dataset.scale).toBe('1')

    const zoomIn = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true })
    frame.dispatchEvent(zoomIn)
    expect(zoomIn.defaultPrevented).toBe(true)
    expect(Number(frame.dataset.scale)).toBeGreaterThan(1)

    const zoomOut = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true })
    frame.dispatchEvent(zoomOut)
    expect(zoomOut.defaultPrevented).toBe(true)
    expect(frame.dataset.scale).toBe('1')
  })

  it('supports two-pointer pinch zoom and single-pointer pan when zoomed', () => {
    const { frame, scrollBy } = mountZoom()
    frame.dispatchEvent(pointer('pointerdown', 1, 100, 100))
    frame.dispatchEvent(pointer('pointerdown', 2, 200, 100))
    // spread from 100px to 200px -> 2x zoom
    frame.dispatchEvent(pointer('pointermove', 2, 300, 100))
    expect(Number(frame.dataset.scale)).toBeCloseTo(2, 1)
    frame.dispatchEvent(pointer('pointerup', 2, 300, 100))

    // single-pointer drag pans while zoomed
    frame.dispatchEvent(pointer('pointermove', 1, 80, 70))
    expect(scrollBy).toHaveBeenCalledWith(20, 30)
    frame.dispatchEvent(pointer('pointerup', 1, 80, 70))
  })
})
