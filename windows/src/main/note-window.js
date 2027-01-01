import { screen } from 'electron'
import { floating, stayOnTop } from './floating.js'

const [WIDTH, HEIGHT, MOST_HEIGHT] = [402, 300, 640]
const HOME = { x: 6, y: 70 }
const clamp = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)))

/** 钉在桌面上的小抄。不抢焦点：在游戏里点它，键盘还是归游戏 */
export class NoteWindow {
  constructor(controller, glass) {
    Object.assign(this, { controller, glass, window: null, press: null, isMeasured: false, size: { width: WIDTH, height: HEIGHT } })
    controller.on('note', () => this.refresh())
    controller.on('people', () => this.refresh())
  }

  refresh() {
    const view = this.controller.noteView()
    if (!view) { this.close(); return }
    if (this.window) { this.send('note:view', view); this.#reveal(); return }
    this.isMeasured = false
    this.window = floating('note.html', { ...this.size, focusable: false })
    this.glass.dress(this.window)
    this.window.on('closed', () => { this.release(); this.window = null })
  }

  ready() { this.refresh() }
  /** 有的游戏把自己也设成置顶，后来的盖住先来的：对局里隔一会儿往上提一次 */
  raise() { if (this.window && !this.window.isDestroyed() && this.window.isVisible() && !this.press) stayOnTop(this.window) }
  close() { this.release(); this.window?.destroy(); this.window = null }
  send(name, value) { if (this.window && !this.window.isDestroyed()) this.window.webContents.send(name, value) }
  hideFromCapture(isHidden) { if (this.window && !this.window.isDestroyed()) this.window.setContentProtection(isHidden) }

  /** 页面排好版报来大小才显示 */
  measured({ width, height } = {}) {
    if (!this.window || !Number.isFinite(width) || !Number.isFinite(height)) return
    this.size = { width: clamp(Math.ceil(width), 120, WIDTH), height: clamp(Math.ceil(height), 40, MOST_HEIGHT) }
    this.#place(this.window.isVisible() ? this.window.getBounds() : this.#home())
    this.isMeasured = true
    this.#reveal()
  }

  /** 游戏独占全屏时先不露面，等它让出来 */
  #reveal() {
    if (this.isMeasured && !this.window.isVisible() && !this.controller.isCovered) this.window.showInactive()
  }

  #home() {
    const { noteAt } = this.controller.config
    if (noteAt) return noteAt
    const { workArea } = screen.getPrimaryDisplay()
    return { x: workArea.x + HOME.x, y: workArea.y + HOME.y }
  }

  #place({ x, y }) {
    const { width, height } = this.size
    const { workArea: area } = screen.getDisplayNearestPoint({ x: Math.round(x + width / 2), y: Math.round(y + 20) })
    this.window.setBounds({ x: Math.round(clamp(x, area.x, area.x + area.width - width)), y: Math.round(clamp(y, area.y, area.y + area.height - height)), width, height })
  }

  /** 屏幕拔了、换了分辨率，别落在外面 */
  settle() { if (!this.press && this.window && !this.window.isDestroyed() && this.window.isVisible()) this.#place(this.window.getBounds()) }

  // —— 拖着走 ——

  grab() {
    if (!this.window) return
    this.release()
    const [pointer, { x, y }] = [screen.getCursorScreenPoint(), this.window.getBounds()]
    const move = () => { const { x: left, y: top } = screen.getCursorScreenPoint(); this.window?.setBounds({ x: left - pointer.x + x, y: top - pointer.y + y, ...this.size }) }
    this.press = setInterval(move, 16)
  }

  drop() {
    if (!this.press || !this.window) return
    this.release()
    this.#place(this.window.getBounds())
    const { x, y } = this.window.getBounds()
    this.controller.update({ noteAt: { x, y } })
  }

  release() { clearInterval(this.press); this.press = null }
}
