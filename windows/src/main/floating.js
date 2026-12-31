import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow } from 'electron'

const preload = path.join(path.dirname(fileURLToPath(import.meta.url)), 'preload.cjs')
const CLEAR = '#00000000'
/** 每个页面都用的安全设置 */
export const secure = { preload, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }

/**
 * 放到最上面。别用 `floating` 这一级：Electron 会把它排到任务栏后面，全屏程序一开，任务栏不再置顶，
 * 排在它后面的窗口也跟着失去置顶，之后就一直被别的程序盖住
 */
export const stayOnTop = (window) => window.setAlwaysOnTop(true, 'screen-saver')

/** 没有边框、透明、一直在最上面的小窗口 */
export function floating(page, options = {}) {
  const window = new BrowserWindow({
    show: false, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, thickFrame: false,
    ...options, webPreferences: secure,
  })
  stayOnTop(window)
  // 几个页面合用一个进程时，后开的窗口可能收不到「底色透明」，圆角外面就是一块白。页面好了、亮出来时各补一次
  const clear = () => window.setBackgroundColor(CLEAR)
  window.webContents.on('dom-ready', clear)
  window.on('show', clear)
  window.loadURL(`pet://app/ui/${page}`)
  return window
}
