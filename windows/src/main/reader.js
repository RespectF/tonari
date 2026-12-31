import fs from 'node:fs/promises'
import path from 'node:path'
import { docxText } from '../core/docx.js'
import { MAX_BYTES, decodeText, kindOf, looksSecret, mentionsSecret, plainName, trimmed } from '../core/shared.js'

/** PDF 里取出来的字比这还少，多半是扫描件 */
const MIN_PDF_TEXT = 20
const WARNING = '里面好像有密码或密钥，发之前先看看'
const UNREADABLE = '这种文件我还看不懂。图片、PDF、Word（.docx）和纯文本都可以'

const picture = (label, jpeg, note = null) => ({ label, scope: null, jpeg: Buffer.from(jpeg).toString('base64'), text: null, note, warning: null })

function written(label, raw, describe = (cut) => cut.note) {
  const cut = trimmed(raw)
  if (!cut.text) throw new Error(`「${label}」里没有文字`)
  return { label, scope: null, jpeg: null, text: cut.text, note: describe(cut), warning: mentionsSecret(cut.text) ? WARNING : null }
}

async function load({ name, path: file, bytes }) {
  const label = plainName(name ?? path.basename(file))
  const real = file ? await fs.realpath(file).catch(() => file) : name
  if ([name, file && path.basename(file), path.basename(real)].filter(Boolean).some(looksSecret)) throw new Error(`「${label}」像是放密钥的文件，发出去不安全，我不看`)
  const tooBig = () => new Error(`「${label}」太大了，我最多看 ${MAX_BYTES / 1e6} MB 的`)
  if (bytes) {
    if (bytes.byteLength > MAX_BYTES) throw tooBig()
    return { label, bytes: new Uint8Array(bytes) }
  }
  const info = await fs.stat(real).catch(() => { throw new Error(`读不到「${label}」，可能挪走了，或者没有权限`) })
  if (!info.isFile()) throw new Error(`「${label}」是文件夹，给我一个文件吧`)
  if (info.size > MAX_BYTES) throw tooBig()
  return { label, bytes: new Uint8Array(await fs.readFile(real)) }
}

function fromPDF(label, { text, seen, pages, isLocked, jpeg }) {
  if (isLocked) throw new Error(`「${label}」加了密码，先解锁再给我`)
  if (jpeg) return picture(label, jpeg, pages > 1 ? `扫描件，共 ${pages} 页，只看第 1 页` : '扫描件')
  return written(label, text, (cut) => (seen === pages && !cut.isCut ? `${pages} 页，${cut.note}` : `共 ${pages} 页，太长了，只看到第 ${seen} 页`))
}

/**
 * 把文件变成能发给模型的文字或图片。只在本机读，发不发由你点。
 * 图片和 PDF 交给 `parse(任务)`，在一个断了网、关在沙盒里的页面中解开。
 */
export const fileReader = (parse) => async (file) => {
  const { label, bytes } = await load(file)
  const broken = (error) => { throw new Error(`「${label}」打不开，可能坏了或者尺寸太大`, { cause: error }) }
  const kind = kindOf(bytes)
  if (kind === 'heic') throw new Error(`「${label}」是 HEIC 照片，这里打不开，先转成 JPG 再给我`)
  if (kind === 'image') return picture(label, (await parse({ kind: 'image', bytes }).catch(broken)).jpeg)
  if (kind === 'pdf') return fromPDF(label, await parse({ kind: 'pdf', bytes, minText: MIN_PDF_TEXT }).catch(broken))
  if (kind === 'zip') {
    const text = await docxText(bytes).catch(broken)
    if (text === null) throw new Error(`「${label}」${UNREADABLE}`)
    return written(label, text)
  }
  const text = kind === 'text' ? decodeText(bytes) : null
  if (text === null) throw new Error(`「${label}」${UNREADABLE}`)
  return written(label, text)
}
