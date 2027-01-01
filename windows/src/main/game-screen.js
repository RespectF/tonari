import { EventEmitter } from 'node:events'

/** Windows 说「有程序独占了整块屏幕」 */
const EXCLUSIVE = 3
/** 有程序铺满整块屏幕、独占屏幕、正在投影：看片、打游戏、讲演示都算 */
const OCCUPIED = [2, EXCLUSIVE, 4]
export const isOccupied = (state) => OCCUPIED.includes(state)
const RETRY_MS = 30_000

/**
 * 对局时看游戏是不是独占全屏。独占时，别的窗口一弹出来、一提到最前，系统就会打断全屏，游戏跟着最小化，所以那时什么都不能弹。
 * 事件：clear(每次看完都没有独占：这时才能把便签往上提)、change
 */
export class GameScreen extends EventEmitter {
  /** `open()` 开始看，返回子进程：每隔一会儿往外写一行数字 */
  constructor({ open = () => null, log = () => {}, retryMs = RETRY_MS } = {}) {
    super()
    Object.assign(this, { open, log, retryMs, retry: null, watcher: null, isClear: true, isExclusive: false })
  }

  /** 第一次看到结果之前，先当它独占着 */
  start() {
    if (this.watcher) return
    clearTimeout(this.retry)
    const watcher = this.open()
    if (!watcher) return
    this.watcher = watcher
    this.#set(false)
    let rest = ''
    watcher.stdout.setEncoding('utf8')
    watcher.stdout.on('data', (text) => {
      const lines = (rest + text).split(/\r?\n/)
      rest = lines.pop()
      const state = Number.parseInt(lines.at(-1), 10)
      if (watcher === this.watcher && Number.isInteger(state)) this.#see(state)
    })
    watcher.once('error', (error) => this.#lost(watcher, error.message))
    watcher.once('exit', (code) => this.#lost(watcher, `退出码 ${code}`))
  }

  stop() {
    const { watcher } = this
    clearTimeout(this.retry)
    this.watcher = null
    watcher?.kill()
    this.#set(true)
  }

  #see(state) {
    this.#set(state !== EXCLUSIVE, state === EXCLUSIVE)
    if (this.isClear) this.emit('clear')
  }

  /** 看不了就照常弹，只是不往上提：弹一次最多打断一次。过一会儿再试着看 */
  #lost(watcher, reason) {
    if (watcher !== this.watcher) return
    this.watcher = null
    this.log(`看不了游戏是不是全屏：${reason}`)
    this.#set(true)
    this.retry = setTimeout(() => this.start(), this.retryMs)
    this.retry.unref?.()
  }

  /** 还没看到结果时两个都是假 */
  #set(isClear, isExclusive = false) {
    if (isClear === this.isClear && isExclusive === this.isExclusive) return
    Object.assign(this, { isClear, isExclusive })
    this.emit('change')
  }
}
