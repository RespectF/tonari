import { MAX_BYTES } from '../core/shared.js'
import { t } from './i18n.js'

const { send } = window.desk

/** 拖来的第一个文件，读出内容交给主进程；页面不知道它在哪个文件夹 */
async function hand(transfer) {
  const entry = transfer.items[0]?.webkitGetAsEntry?.()
  const [file] = transfer.files
  const hasMore = transfer.files.length > 1
  if (entry?.isDirectory) { send('file:refuse', t('这是个文件夹，拖一个文件给我吧')); return }
  if (!file) return
  if (file.size > MAX_BYTES) { send('file:refuse', t('「{name}」太大了，我最多看 {limit} MB 的', { name: file.name, limit: MAX_BYTES / 1e6 })); return }
  try { send('file:drop', { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), hasMore }) } catch { send('file:refuse', t('读不到「{name}」，可能挪走了，或者没有权限', { name: file.name })) }
}

const hasFile = ({ dataTransfer }) => dataTransfer?.types.includes('Files')

/** 让一块地方能接住拖来的文件 */
export function acceptDrops(area, { onLeave = () => {} } = {}) {
  let depth = 0
  const show = (isOver) => area.classList.toggle('dropping', isOver)
  area.addEventListener('dragenter', (event) => { if (hasFile(event)) { event.preventDefault(); depth += 1; show(true) } })
  area.addEventListener('dragover', (event) => { if (hasFile(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } })
  area.addEventListener('dragleave', (event) => {
    if (!hasFile(event)) return
    depth = Math.max(0, depth - 1)
    if (depth === 0) { show(false); onLeave() }
  })
  area.addEventListener('drop', (event) => {
    // 拖进输入框的文字照常放进去
    if (!hasFile(event)) return
    event.preventDefault()
    depth = 0
    show(false)
    hand(event.dataTransfer)
  })
}
