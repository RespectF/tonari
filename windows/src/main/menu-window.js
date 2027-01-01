import { screen } from 'electron'
import { itemAt, placeMenu, plainItems } from '../core/menu.js'
import { floating, stayOnTop } from './floating.js'

const MARGIN = 16
/** 没拿到焦点时，鼠标离开这么久就收 */
const [FOCUS_MS, WATCH_MS, AWAY_MS] = [300, 150, 1200]

/**
 * 她的右键菜单。系统菜单要靠「所属窗口失去焦点」来收，她的窗口从不拿焦点，点别处就一直收不掉；
 * 所以自己画一个会拿焦点的，点到别的窗口就收起来。
 */
export class MenuWindow {
  constructor(controller, glass) { Object.assign(this, { controller, glass, window: null, items: [], point: null, isOpen: false, isShown: false, watch: null }) }

  /** `items` 和系统菜单的写法一样 */
  open(items) {
    this.close()
    Object.assign(this, { items, point: screen.getCursorScreenPoint(), isOpen: true })
    if (this.window) { this.#draw(); return }
    // 页面准备好会来要内容
    this.window = floating('menu.html', { width: 260, height: 200 })
    this.glass.dress(this.window)
    // 上一个刚收起时的「失去焦点」会晚到，新的还没亮出来就不理它
    this.window.on('blur', () => { if (this.isShown) this.close() })
    this.window.on('closed', () => { this.close(); this.window = null })
  }

  ready() { if (this.isOpen) this.#draw() }
  #draw() { this.send('menu:show', { items: plainItems(this.items), accent: this.controller.sheet.accent }) }
  send(name, value) { if (this.window && !this.window.isDestroyed()) this.window.webContents.send(name, value) }

  /** 页面量好了大小：摆好位置，告诉它子菜单往哪边开 */
  measured({ main, sub } = {}) {
    if (!this.isOpen || ![main?.width, main?.height, sub?.width, sub?.height].every((value) => Number.isFinite(value) && value >= 0 && value < 4000)) return
    const { bounds, ...spot } = placeMenu({ point: this.point, area: screen.getDisplayNearestPoint(this.point).workArea, main, sub, margin: MARGIN })
    this.window.setBounds(Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, Math.round(value)])))
    this.send('menu:placed', { ...spot, margin: MARGIN })
  }

  placed() {
    if (!this.isOpen || this.isShown || !this.window) return
    this.isShown = true
    stayOnTop(this.window)
    this.window.show()
    this.window.focus()
    const opened = Date.now()
    let away = 0
    // 系统偶尔不肯给焦点，那就没有「失去焦点」可等：鼠标走开一会儿就收
    this.watch = setInterval(() => {
      if (Date.now() - opened < FOCUS_MS || this.window?.isFocused()) return
      const [{ x, y }, box] = [screen.getCursorScreenPoint(), this.window.getBounds()]
      const isInside = x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height
      away = isInside ? 0 : away + WATCH_MS
      if (away >= AWAY_MS) this.close()
    }, WATCH_MS)
  }

  pick(path) {
    const item = this.isOpen ? itemAt(this.items, path) : null
    this.close()
    item?.click()
  }

  close() {
    clearInterval(this.watch)
    const wasOpen = this.isOpen
    Object.assign(this, { watch: null, isOpen: false, isShown: false })
    if (!wasOpen || !this.window || this.window.isDestroyed()) return
    this.send('menu:hide')
    this.window.hide()
  }
}
