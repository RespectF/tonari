import { deflateRawSync } from 'node:zlib'

/** 拼一个 PDF。`content` 是画图指令；字体用系统里不一定有的宋体，顺便检查中文编码表带没带上 */
export function pdf(...contents) {
  const pages = contents.map((_, index) => 5 + index * 2)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [4 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /DW 1000 >>',
    ...contents.flatMap((content, index) => [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] /Resources << /Font << /F1 3 0 R >> >> /Contents ${6 + index * 2} 0 R >>`, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`]),
  ]
  let text = '%PDF-1.4\n'
  const offsets = objects.map((body, index) => { const at = text.length; text += `${index + 1} 0 obj\n${body}\nendobj\n`; return at })
  const start = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(text, 'latin1')
}

const hex = (text) => [...text].map((word) => word.charCodeAt(0).toString(16).padStart(4, '0')).join('')
export const pdfLine = (text) => `BT /F1 18 Tf 40 500 Td <${hex(text)}> Tj ET`
/** 没有字，只有一块绿色 */
export const pdfPicture = '0 0.6 0 rg 0 0 400 600 re f'

/** 只装着正文的 Word 压缩包；`method` 0 是不压缩 */
export function zipped(text, method = 8) {
  const xml = Buffer.from(text)
  const [name, packed] = [Buffer.from('word/document.xml'), method ? deflateRawSync(xml) : xml]
  const [local, entry, end] = [Buffer.alloc(30), Buffer.alloc(46), Buffer.alloc(22)]
  local.writeUInt32LE(0x04034B50, 0); local.writeUInt16LE(method, 8); local.writeUInt16LE(name.length, 26)
  entry.writeUInt32LE(0x02014B50, 0); entry.writeUInt16LE(method, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt16LE(name.length, 28)
  end.writeUInt32LE(0x06054B50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + packed.length, 16)
  return Buffer.concat([local, name, packed, entry, name, end])
}

export const docx = (...paragraphs) => zipped(`<?xml version="1.0"?><w:document><w:body>${paragraphs.map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`)
