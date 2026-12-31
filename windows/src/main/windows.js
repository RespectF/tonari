import { EventEmitter } from 'node:events'
import { BrowserWindow, app, screen } from 'electron'
import { reachedEdge } from '../core/dock.js'
import { placeBubble } from '../core/placement.js'
import { STILL, isShaken, moveMeter } from '../core/temper.js'
import { floating, secure } from './floating.js'
import { MenuWindow } from './menu-window.js'
import { NoteWindow } from './note-window.js'

const [HEADROOM, DOCKED_HEIGHT, MARGIN, DRAG_THRESHOLD, FESTIVAL_SIDE] = [0.12, 0.56, 20, 4, 560]
/** 她身上透明的地方要让鼠标穿过去，隔这么久看一次鼠标在哪 */
const POINTER_MS = 40
/** 对局里隔这么久把便签往上提一次 */
const RAISE_MS = 2000
const CHAT = { width: 372, height: 500 }
const clamp = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)))

/** 三个浮窗：人物、气泡、节日特效；气泡跟着人物走。坐标都是缩放后的逻辑像素。 */
export class PetWindows {
  constructor(controller, glass) {
    this.controller = controller
    this.pet = floating('pet.html', { width: 186, height: 269, focusable: false })
    this.bubble = floating('bubble.html', { ...CHAT })
    glass.dress(this.bubble)
    this.festival = null
    this.home = null
    this.press = null
    this.shownMode = 'hidden'
    this.pet.setIgnoreMouseEvents(true)
    this.bubble.on('close', (event) => { if (!this.isQuitting) { event.preventDefault(); controller.closeBubble() } })
    controller.on('look', () => this.refreshPet())
    controller.on('people', () => this.sendArt())
    controller.on('bubble', () => this.refreshBubble())
    controller.on('festival', (show) => this.celebrate(show))
    this.note = new NoteWindow(controller, glass)
    this.menu = new MenuWindow(controller, glass)
    this.isPointed = false
    this.timers = [setInterval(() => this.#point(), POINTER_MS), setInterval(() => this.#raise(), RAISE_MS)]
    this.pet.on('closed', () => this.timers.forEach(clearInterval))
    for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(event, () => { this.placePet(); this.note.settle() })
  }

  /** 对局里把便签提到最前；聊天窗还在它上面，菜单开着时先不动 */
  #raise() {
    if (!this.controller.match.isPlaying || this.menu.isOpen) return
    this.note.raise()
    if (this.bubble.isVisible()) this.bubble.moveTop()
  }

  /** 页面准备好了才摆出来 */
  petReady() {
    const { origin, edge } = this.controller.config
    this.home = this.#insideScreen(origin ?? this.#defaultOrigin())
    if (edge) this.controller.tuck(edge)
    this.sendArt()
    this.placePet()
    this.pet.showInactive()
  }

  get #height() { return this.controller.config.height }
  #size(docked) {
    const { ratio, peekRatio } = this.controller.art
    const height = Math.round(this.#height * (docked ? DOCKED_HEIGHT : 1 + HEADROOM))
    return { width: Math.round(docked ? height * peekRatio : this.#height * ratio), height }
  }

  #areaNear(point) { return screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) }).workArea }
  #defaultOrigin() {
    const area = screen.getPrimaryDisplay().workArea
    const size = this.#size(false)
    return { x: area.x + area.width - size.width - 24, y: area.y + area.height - size.height }
  }

  #insideScreen(origin) {
    const size = this.#size(false)
    const area = this.#areaNear({ x: origin.x + size.width / 2, y: origin.y + size.height / 2 })
    return { x: clamp(origin.x, area.x, area.x + area.width - size.width), y: clamp(origin.y, area.y, area.y + area.height - size.height) }
  }

  /** 只有气泡和聊天窗里有字 */
  send(name, value) { if (!this.bubble.isDestroyed()) this.bubble.webContents.send(name, value) }

  sendArt() {
    this.pet.webContents.send('pet:art', this.controller.art.images)
    this.refreshPet()
  }

  refreshPet() {
    const { look } = this.controller
    if (!look || !this.home) return
    this.pet.webContents.send('pet:look', { ...look, height: this.#height })
    if (!this.press?.isDragging) this.placePet()
  }

  /** 站着时回到原位；躲着时贴住同一块屏幕的边缘 */
  placePet() {
    if (!this.home || this.press?.isDragging) return
    const { docked, edge } = this.controller.look ?? { docked: false, edge: 'right' }
    const [size, standing] = [this.#size(docked), this.#size(false)]
    const area = this.#areaNear({ x: this.home.x + standing.width / 2, y: this.home.y + standing.height / 2 })
    const inside = this.#insideScreen(this.home)
    const bounds = docked
      ? { x: edge === 'left' ? area.x : area.x + area.width - size.width, y: clamp(inside.y + (standing.height - size.height) * 0.3, area.y, area.y + area.height - size.height), ...size }
      : { ...inside, ...size }
    this.#move(this.pet, bounds)
    this.#placeBubble()
  }

  #move(window, bounds) {
    const next = { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) }
    const now = window.getBounds()
    if (Object.keys(next).some((key) => now[key] !== next[key])) window.setBounds(next)
  }

  // —— 鼠标 ——

  /** 透明的地方让鼠标穿过去，点到的是后面的窗口 */
  setSolid(isSolid) { if (!this.press) this.pet.setIgnoreMouseEvents(!isSolid) }

  /**
   * 鼠标穿过去时页面收不到移动，就由这里告诉它鼠标在哪，它再看碰没碰到她。
   * 不用 Electron 的 `forward`：那是个全局鼠标钩子，前面是管理员身份的程序时收不到消息，打游戏时挂着也不合适
   */
  #point() {
    if (this.press || this.pet.isDestroyed() || !this.pet.isVisible()) return
    const [{ x, y }, box] = [screen.getCursorScreenPoint(), this.pet.getBounds()]
    const isInside = x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height
    if (isInside || this.isPointed) this.pet.webContents.send('pet:point', isInside ? { x: x - box.x, y: y - box.y } : null)
    this.isPointed = isInside
  }

  pressDown() {
    this.menu.close()
    const pointer = screen.getCursorScreenPoint()
    const { x, y } = this.pet.getBounds()
    this.press = { at: pointer, grab: { x: pointer.x - x, y: pointer.y - y }, isDragging: false, meter: STILL, timer: setInterval(() => this.#drag(), 16) }
  }

  #drag() {
    const pointer = screen.getCursorScreenPoint()
    const { press, controller } = this
    if (!press) return
    if (!press.isDragging) {
      if (Math.hypot(pointer.x - press.at.x, pointer.y - press.at.y) <= DRAG_THRESHOLD) return
      const wasDocked = controller.docked
      const size = this.#size(false)
      this.press = { ...press, isDragging: true, grab: wasDocked ? { x: size.width / 2, y: size.height * 0.3 } : press.grab }
      controller.dragChanged(true)
    }
    const { grab } = this.press
    this.#move(this.pet, { x: pointer.x - grab.x, y: pointer.y - grab.y, ...this.#size(false) })
    this.#placeBubble()
    this.press = { ...this.press, meter: moveMeter(this.press.meter, pointer.x, pointer.y, Date.now()) }
    if (isShaken(this.press.meter)) controller.shaken()
  }

  pressUp() {
    const { press, controller } = this
    if (!press) return
    clearInterval(press.timer)
    this.press = null
    if (!press.isDragging) { controller.toggleChat(); return }
    const edge = this.#droppedEdge()
    const bounds = this.pet.getBounds()
    this.home = this.#insideScreen(bounds)
    controller.dragChanged(false)
    controller.update({ origin: this.home, edge })
    if (edge) controller.tuck(edge)
    this.placePet()
  }

  /** 两块屏幕相接的那一侧不算边缘，那是要换屏幕 */
  #droppedEdge() {
    const pointer = screen.getCursorScreenPoint()
    const pet = this.pet.getBounds()
    const display = screen.getDisplayNearestPoint(pointer)
    const area = display.workArea
    const edge = reachedEdge({ left: pet.x, right: pet.x + pet.width }, pointer.x, { left: area.x, right: area.x + area.width })
    if (!edge) return null
    const beyond = edge === 'left' ? display.bounds.x - 2 : display.bounds.x + display.bounds.width + 2
    const isShared = screen.getAllDisplays().some(({ bounds }) => beyond >= bounds.x && beyond < bounds.x + bounds.width && pointer.y >= bounds.y && pointer.y < bounds.y + bounds.height)
    return isShared ? null : edge
  }

  // —— 气泡 ——

  refreshBubble() {
    if (this.bubble.isDestroyed()) return
    const view = this.controller.view()
    this.bubble.webContents.send('bubble:view', view)
    if (view.mode === 'hidden' && this.shownMode !== 'hidden') { this.shownMode = 'hidden'; this.bubble.hide() }
  }

  /** 页面排好版后报来大小，这时再摆位置、显示出来 */
  bubbleMeasured({ mode, width, height }) {
    if (mode !== this.controller.bubble.mode || mode === 'hidden') return
    const isWindow = mode !== 'speech'
    this.bubbleSize = isWindow ? CHAT : { width: clamp(Math.ceil(width), 80, 420), height: clamp(Math.ceil(height), 50, 420) }
    this.#placeBubble()
    if (this.shownMode === mode && this.bubble.isVisible()) return
    this.shownMode = mode
    if (isWindow && !this.controller.bubble.isQuiet) { this.bubble.show(); this.bubble.focus() } else this.bubble.showInactive()
  }

  /** 截图时不拍到她自己 */
  hideFromCapture(isHidden) {
    for (const window of [this.pet, this.bubble, this.festival]) if (window && !window.isDestroyed()) window.setContentProtection(isHidden)
    this.menu.close()
    this.note.hideFromCapture(isHidden)
  }

  #placeBubble() {
    if (!this.bubbleSize || this.controller.bubble.mode === 'hidden') return
    const pet = this.pet.getBounds()
    const area = this.#areaNear({ x: pet.x + pet.width / 2, y: pet.y + pet.height / 2 })
    const spot = placeBubble({ bubble: this.bubbleSize, pet, area, margin: MARGIN })
    this.#move(this.bubble, { x: spot.x, y: spot.y, ...this.bubbleSize })
    this.bubble.webContents.send('bubble:anchor', { side: spot.side, tail: spot.tail })
  }

  // —— 过节 ——

  celebrate(show) {
    this.festival?.destroy()
    const pet = this.pet.getBounds()
    const area = this.#areaNear({ x: pet.x + pet.width / 2, y: pet.y + pet.height / 2 })
    const side = Math.min(FESTIVAL_SIDE, area.width, area.height)
    const window = floating('festival.html', {
      width: side, height: side, focusable: false, x: Math.round(clamp(pet.x + pet.width / 2 - side / 2, area.x, area.x + area.width - side)),
      y: Math.round(clamp(pet.y + pet.height - side, area.y, area.y + area.height - side)),
    })
    window.setIgnoreMouseEvents(true)
    window.webContents.once('did-finish-load', () => {
      window.webContents.send('festival:play', { show, seed: Math.floor(Math.random() * 2 ** 31) })
      window.showInactive()
      // 特效在她身后，不挡她和气泡
      this.pet.moveTop()
      if (this.bubble.isVisible()) this.bubble.moveTop()
    })
    window.on('closed', () => { if (this.festival === window) this.festival = null })
    this.festival = window
  }

  festivalOver() { this.festival?.destroy() }
}

/** 设置和引导是普通窗口，开着的时候再点只会把它叫到前面。标题由页面自己写。事件：closed */
export class PageWindow extends EventEmitter {
  constructor(page, glass, options) {
    super()
    Object.assign(this, { page, glass, options, window: null })
  }

  show() {
    if (this.window) { this.window.show(); this.window.focus(); return }
    const window = new BrowserWindow({ ...this.options, show: false, autoHideMenuBar: true, backgroundColor: '#fbf4f0', webPreferences: secure })
    this.window = window
    this.glass.dress(window)
    window.removeMenu()
    window.loadURL(`pet://app/ui/${this.page}`)
    window.once('ready-to-show', () => { this.window?.show(); app.focus() })
    window.on('closed', () => { this.window = null; this.emit('closed') })
  }

  close() { this.window?.close() }
  send(name, value) { this.window?.webContents.send(name, value) }
  refresh() { this.send('settings:changed') }
}

export const settingsWindow = (glass) => new PageWindow('settings.html', glass, { width: 800, height: 620, minWidth: 680, minHeight: 480 })
export const guideWindow = (glass) => new PageWindow('guide.html', glass, { width: 780, height: 590, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false })
