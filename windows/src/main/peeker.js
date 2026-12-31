import { desktopCapturer, screen } from 'electron'
import { cropBox, fit } from '../core/peek.js'
import { plainName } from '../core/shared.js'
import { t } from '../core/lang.js'

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
/** 藏起她自己之后，等屏幕重画几帧再拍 */
const SETTLE_MS = 120

/** 只在你点「看一眼」时截一张，没有任何定时或自动截屏。 */
export class Peeker {
  /** `script` 跑自带的小脚本，`hide(是否藏)` 让她的几个窗口不出现在截图里 */
  constructor({ script, hide }) { Object.assign(this, { script, hide }) }

  /** `window` 拍你正在用的窗口，`screen` 拍它所在的整块屏幕 */
  async capture(scope) {
    const front = await this.script('front-window.ps1', [process.pid])
    const display = front ? screen.getDisplayMatching(screen.screenToDipRect(null, front)) : screen.getPrimaryDisplay()
    const image = await this.#shoot(display)
    const box = scope === 'window' && front ? cropBox(front, screen.dipToScreenRect(null, display.bounds), image.getSize()) : null
    const cut = box ? image.crop(box) : image
    const jpeg = cut.resize({ ...fit(cut.getSize()), quality: 'best' }).toJPEG(85).toString('base64')
    return { label: box ? t('「{app}」窗口', { app: plainName(front.app) }) : t('整个屏幕'), scope: box ? 'window' : 'screen', jpeg, text: null, note: null, warning: null }
  }

  async #shoot(display) {
    const { width, height } = screen.dipToScreenRect(null, display.bounds)
    this.hide(true)
    try {
      await wait(SETTLE_MS)
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } })
      const source = sources.find((item) => item.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : null)
      if (!source || source.thumbnail.isEmpty()) throw new Error(t('没拍到屏幕，再点一次试试'))
      return source.thumbnail
    } finally {
      this.hide(false)
    }
  }
}
