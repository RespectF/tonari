import { EventEmitter } from 'node:events'
import { t } from '../core/lang.js'

const READING_MS = 20_000

/** 输入框上方那份等你确认的截图或文件：先放着给你看，你点发送才会传出去。只在内存里。 */
export class AttachmentDesk extends EventEmitter {
  /** `read(文件)` 和 `capture(范围)` 都返回 `{ label, scope, jpeg, text, note, warning }`。事件：change、problem */
  constructor({ read, capture, limitMs = READING_MS }) {
    super()
    Object.assign(this, { read, capture, limitMs, peek: null, isBusy: false, ticket: 0 })
  }

  put(peek) {
    this.peek = peek
    this.emit('change')
  }

  /** 放着的丢掉，还在读、还在拍的也不要了 */
  discard() {
    this.ticket += 1
    this.isBusy = false
    this.put(null)
  }

  /** 网络盘、没下载完的云端文件可能一直读不回来 */
  take(file) { return this.#start(() => this.read(file), t('读了半天还没读完，先复制到本机再给我')) }
  look(scope) { return this.#start(() => this.capture(scope), t('系统一直没把截图给我，再点一次试试')) }

  async #start(work, tooLate) {
    if (this.isBusy) return
    this.ticket += 1
    const { ticket } = this
    this.isBusy = true
    this.emit('change')
    let timer
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(tooLate)), this.limitMs) })
    try {
      const peek = await Promise.race([work(), late])
      if (this.#finish(ticket)) this.put(peek)
    } catch (error) {
      if (this.#finish(ticket)) this.emit('problem', error)
    } finally {
      clearTimeout(timer)
    }
  }

  /** 这个编号还作数就收尾 */
  #finish(ticket) {
    if (ticket !== this.ticket) return false
    this.isBusy = false
    return true
  }

  view() {
    const { peek, isBusy } = this
    const shown = peek && { label: peek.label, scope: peek.scope, image: peek.jpeg && `data:image/jpeg;base64,${peek.jpeg}`, text: peek.text ?? null, note: peek.note, warning: peek.warning }
    return { peek: shown, isBusy }
  }
}
