import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow } from 'electron'

const preload = path.join(path.dirname(fileURLToPath(import.meta.url)), 'preload.cjs')
/** 每个页面都用的安全设置 */
export const secure = { preload, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }

/** 没有边框、透明、一直在最上面的小窗口 */
export function floating(page, options = {}) {
  const window = new BrowserWindow({
    show: false, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, thickFrame: false,
    ...options, webPreferences: secure,
  })
  window.setAlwaysOnTop(true, 'floating')
  window.loadURL(`pet://app/ui/${page}`)
  return window
}
