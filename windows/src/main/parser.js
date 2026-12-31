import { BrowserWindow, session } from 'electron'
import { fileURLToPath } from 'node:url'

const preload = fileURLToPath(new URL('./parser-preload.cjs', import.meta.url))
const LIMIT_MS = 25_000
const PARTITION = 'parser'

/** 解图片和 PDF 的隐藏页面：不联网、关在沙盒里，用一次就扔。文件是别人给的，坏了也只坏这一页 */
export function parseInPage(job) {
  const window = new BrowserWindow({
    show: false, width: 400, height: 300, webPreferences: { preload, partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  })
  const { webContents } = window
  // 点对点连接不走下面那道拦截，单独关掉
  webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  let timer
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('读得太久')), LIMIT_MS)
    webContents.on('render-process-gone', (_event, { reason }) => reject(new Error(`读到一半退出了（${reason}）`)))
    webContents.ipc.once('parser:ready', () => webContents.send('parser:job', job))
    webContents.ipc.once('parser:done', (_event, { error, result }) => (error ? reject(new Error(error)) : resolve(result)))
    window.loadURL('pet://app/ui/parser.html').catch(reject)
  }).finally(() => {
    clearTimeout(timer)
    if (!window.isDestroyed()) window.destroy()
  })
}

/** 这个页面只能读程序自带的文件，别的地址一律不通 */
export function prepareParser(serve) {
  const own = session.fromPartition(PARTITION)
  own.protocol.handle('pet', serve)
  own.webRequest.onBeforeRequest((details, answer) => answer({ cancel: !/^(pet|blob|data|devtools):/.test(details.url) }))
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
}
