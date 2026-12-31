/** 只认 .docx：它是个压缩包，正文在 `word/document.xml` 里。 */
const [END, ENTRY, LOCAL] = [0x06054B50, 0x02014B50, 0x04034B50]
const MAX_UNPACKED = 30_000_000
const CELL = '\u0001'

const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function findEnd(view) {
  for (let at = view.byteLength - 22; at >= Math.max(0, view.byteLength - 65_557); at -= 1) if (view.getUint32(at, true) === END) return at
  return -1
}

/** 在压缩包目录里找一个文件；没有或读不懂返回 null */
function locate(bytes, wanted) {
  const view = viewOf(bytes)
  const end = findEnd(view)
  if (end < 0) return null
  let at = view.getUint32(end + 16, true)
  for (let left = view.getUint16(end + 10, true); left > 0 && at + 46 <= bytes.length && view.getUint32(at, true) === ENTRY; left -= 1) {
    const [nameLength, extra, comment] = [28, 30, 32].map((offset) => view.getUint16(at + offset, true))
    if (new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)) === wanted) return { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), start: view.getUint32(at + 42, true) }
    at += 46 + nameLength + extra + comment
  }
  return null
}

/** 解开后太大就停下，免得一个小文件撑满内存 */
async function inflate(packed) {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new Uint8Array(await new Blob(chunks).arrayBuffer())
    total += value.length
    if (total > MAX_UNPACKED) { await reader.cancel(); throw new Error('文件解开后太大') }
    chunks.push(value)
  }
}

async function unzip(bytes, name) {
  const entry = locate(bytes, name)
  const view = viewOf(bytes)
  if (!entry || entry.start + 30 > bytes.length || view.getUint32(entry.start, true) !== LOCAL) return null
  const from = entry.start + 30 + view.getUint16(entry.start + 26, true) + view.getUint16(entry.start + 28, true)
  const packed = bytes.subarray(from, from + entry.size)
  if (entry.method === 0 && packed.length > MAX_UNPACKED) throw new Error('文件解开后太大')
  if (entry.method === 0) return packed
  return entry.method === 8 ? inflate(packed) : null
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const plain = (text) => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (raw, hex, decimal, name) => {
  if (name) return ENTITIES[name] ?? raw
  const code = hex ? parseInt(hex, 16) : Number(decimal)
  return code <= 0x10FFFF ? String.fromCodePoint(code) : raw
})

/** 正文：段落、换行、制表位和表格的格子；修订里删掉的字（w:delText）不要。标签里不许再有 `<`，不然故意写坏的文件会让匹配慢到卡死 */
export function documentText(xml) {
  const parts = []
  for (const [, words, tag] of xml.matchAll(/<w:t(?:\s[^<>]*)?>([^<]*)<\/w:t>|<(w:tab\/|w:br\b[^<>]*\/|w:cr\/|\/w:p|\/w:tc|\/w:tr)>/g)) {
    if (words !== undefined) parts.push(plain(words))
    else if (tag === 'w:tab/') parts.push('\t')
    else parts.push(tag === '/w:tc' ? CELL : '\n')
  }
  // 格子里最后一段的换行不算，一行里的格子用制表位隔开
  return parts.join('').replaceAll(`\n${CELL}`, '\t').replaceAll(CELL, '\t').replace(/(?<!\t)\t+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
}

/** 不是 Word 文档返回 null */
export async function docxText(bytes) {
  const xml = await unzip(bytes, 'word/document.xml')
  return xml && documentText(new TextDecoder().decode(xml))
}
