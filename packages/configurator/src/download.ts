// Saving the drawing the panel shows (rule 278; the owner's pictures are never offered as files): the buyer's browser makes the file, nothing is sent anywhere. Follows
// apps/storefront/src/drawing/export.ts: a drawing's PNG is 300 DPI of its own sheet. No `fetch` of a blob: URL (a strict connect-src refuses it).

/** Dispatches cancelable `osnova-download` so a WebView host can save the blob natively; falls back to `<a download>`. */
export function saveBlob(blob: Blob, name: string, el?: HTMLElement): void {
  if (el && !el.dispatchEvent(new CustomEvent('osnova-download', { detail: { filename: name, mimeType: blob.type || 'application/octet-stream', blob }, bubbles: true, composed: true, cancelable: true }))) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const svgBlob = (svg: string): Blob => new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })

/** 300 DPI pixels of a sheet whose viewBox is in hundredths of a millimetre (2,540 to the inch). */
export function sheetPixels(svg: string): [number, number] {
  const m = /viewBox="0 0 (\d+) (\d+)"/.exec(svg)
  const px = (v: string) => Math.max(1, Math.min(8192, Math.round((Number(v) * 300) / 2540)))
  return m ? [px(m[1] as string), px(m[2] as string)] : [2000, 1400]
}

export async function pngOf(svg: string): Promise<Blob> {
  const [width, height] = sheetPixels(svg)
  const url = URL.createObjectURL(svgBlob(svg))
  try {
    const img = new Image()
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    return await new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('png'))), 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}
