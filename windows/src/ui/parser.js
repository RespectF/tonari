import { MAX_SIDE, fit } from '../core/peek.js'
import { MAX_CHARACTERS } from '../core/shared.js'

/** 像素太多的图解开要占几个 GB，不看 */
const MAX_PIXELS = 100_000_000
const CLEAR = 26
const MAX_ART_HEIGHT = 1400

async function encode(canvas, type) {
  return new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.85 })).arrayBuffer())
}

/** 垫一层白，透明底转成 JPEG 才不会变黑 */
function sheet({ width, height }) {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  return { canvas, context }
}

async function decode(bytes) {
  const image = await createImageBitmap(new Blob([bytes]))
  if (image.width * image.height > MAX_PIXELS) throw new Error('图太大')
  return image
}

async function readImage({ bytes }) {
  const image = await decode(bytes)
  const size = fit(image)
  const { canvas, context } = sheet(size)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, size.width, size.height)
  return { jpeg: await encode(canvas, 'image/jpeg') }
}

const at = (folder) => new URL(`/vendor/${folder}/`, location.href).href

async function openPDF(bytes) {
  const pdfjs = await import('/vendor/build/pdf.min.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/build/pdf.worker.min.mjs'
  return pdfjs.getDocument({
    data: bytes, cMapUrl: at('cmaps'), cMapPacked: true, standardFontDataUrl: at('standard_fonts'), wasmUrl: at('wasm'), iccUrl: at('iccs'), enableXfa: false, maxImageSize: MAX_PIXELS, verbosity: 0,
  }).promise
}

const lines = (content) => content.items.map((item) => `${item.str ?? ''}${item.hasEOL ? '\n' : ''}`).join('')

/** 一页页取字，够了就停；取不到字的当扫描件，看第一页的样子 */
async function readPDF({ bytes, minText }) {
  let document
  try { document = await openPDF(bytes) } catch (error) {
    if (error?.name === 'PasswordException') return { isLocked: true }
    throw error
  }
  const pages = document.numPages
  let [text, seen] = ['', 0]
  while (seen < pages && text.length <= MAX_CHARACTERS) {
    seen += 1
    text += `${lines(await (await document.getPage(seen)).getTextContent())}\n`
  }
  if (text.trim().length >= minText) return { text, seen, pages }
  return { pages, jpeg: await picturePage(await document.getPage(1)) }
}

async function picturePage(page) {
  const natural = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: Math.min(2, MAX_SIDE / Math.max(natural.width, natural.height)) })
  const { canvas, context } = sheet({ width: Math.max(1, Math.round(viewport.width)), height: Math.max(1, Math.round(viewport.height)) })
  await page.render({ canvas, canvasContext: context, viewport }).promise
  return encode(canvas, 'image/jpeg')
}

/** 有画东西的范围；一点都没有返回 null */
function solidBounds({ data, width, height }) {
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] <= CLEAR) continue
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = y
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 }
}

/** 自己的形象：要透明底，四周空白裁掉 */
async function readFigure({ bytes }) {
  const image = await decode(bytes)
  const size = fit(image, 2400)
  const canvas = new OffscreenCanvas(size.width, size.height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, size.width, size.height)
  const pixels = context.getImageData(0, 0, size.width, size.height)
  const corners = [0, size.width - 1, (size.height - 1) * size.width, size.width * size.height - 1]
  if (!corners.every((corner) => pixels.data[corner * 4 + 3] <= CLEAR)) return { isOpaque: true }
  const box = solidBounds(pixels)
  if (!box) return { isEmpty: true }
  const scale = Math.min(1, MAX_ART_HEIGHT / box.height)
  const cut = new OffscreenCanvas(Math.max(1, Math.round(box.width * scale)), Math.max(1, Math.round(box.height * scale)))
  const pen = cut.getContext('2d')
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(canvas, box.left, box.top, box.width, box.height, 0, 0, cut.width, cut.height)
  return { png: await encode(cut, 'image/png') }
}

const JOBS = { image: readImage, pdf: readPDF, figure: readFigure }

window.parser.onJob(async (job) => {
  try { window.parser.done({ result: await JOBS[job.kind](job) }) } catch (error) { window.parser.done({ error: String(error?.message ?? error) }) }
})
window.parser.ready()
