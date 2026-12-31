import fs from 'node:fs/promises'
import { nativeImage, nativeTheme, screen } from 'electron'
import { GLASS_WIDTH, blurred, brightened } from '../core/glass.js'

const MAX_BYTES = 60_000_000

/**
 * 各个窗口的玻璃底。系统自带的毛玻璃要 Windows 11，窗口没焦点时还会变成纯色，圆角外面也盖不住；
 * 所以用壁纸自己糊一张：只读壁纸文件，不截屏；换了壁纸才重做一次，平时不占处理器
 */
export class Glass {
  constructor({ file, log }) {
    Object.assign(this, { file, log, image: null, stamp: null, windows: new Set(), working: null })
    nativeTheme.on('updated', () => this.#tellAll())
  }

  /** 系统里关了透明效果、开了高对比度，就用原来的纸面 */
  get #isWanted() { return !nativeTheme.prefersReducedTransparency && !nativeTheme.shouldUseHighContrastColors }

  dress(window) {
    this.windows.add(window)
    const place = () => this.#place(window)
    for (const event of ['move', 'resize']) window.on(event, place)
    window.on('show', () => { place(); this.refresh() })
    window.on('closed', () => this.windows.delete(window))
    window.webContents.on('did-finish-load', () => { this.#tell(window); this.refresh() })
  }

  refresh() {
    this.working ??= this.#make().catch((error) => { this.log(`玻璃底没做成：${error.message}`) }).finally(() => { this.working = null })
    return this.working
  }

  async #make() {
    const found = await fs.stat(this.file).catch(() => null)
    const stamp = found && found.size <= MAX_BYTES ? `${found.mtimeMs} ${found.size}` : null
    if (stamp === this.stamp) return
    // 换壁纸时系统可能正写着这个文件：读成了才记下，没读成下次再试
    const image = stamp ? this.#paint(await fs.readFile(this.file)) : null
    Object.assign(this, { stamp, image })
    this.#tellAll()
  }

  #paint(bytes) {
    const full = nativeImage.createFromBuffer(bytes)
    if (full.isEmpty()) return null
    const small = full.resize({ width: GLASS_WIDTH, quality: 'good' })
    const { width, height } = small.getSize()
    return nativeImage.createFromBitmap(Buffer.from(brightened(blurred(small.toBitmap(), width, height))), { width, height }).toDataURL()
  }

  #tellAll() { for (const window of this.windows) this.#tell(window) }
  #tell(window) {
    if (window.isDestroyed()) return
    this.#place(window)
    window.webContents.send('glass:image', this.#isWanted ? this.image : null)
  }

  /** 窗口里面的左上角在屏幕的哪里 */
  #place(window) {
    if (window.isDestroyed() || !this.image) return
    const inside = window.getContentBounds()
    const { bounds } = screen.getDisplayMatching(inside)
    window.webContents.send('glass:place', { x: inside.x - bounds.x, y: inside.y - bounds.y, width: bounds.width, height: bounds.height })
  }
}
