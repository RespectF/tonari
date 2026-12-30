import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Menu, Tray, app, clipboard, dialog, ipcMain, nativeImage, net, powerMonitor, protocol, safeStorage, shell } from 'electron'
import { PetController } from './controller.js'
import { makeLog, makePaths, prepare } from './files.js'
import { buildMenu } from './menu.js'
import { registerSettings } from './settings.js'
import { KeyVault } from './vault.js'
import { PetWindows, SettingsWindow } from './windows.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const uiFolder = path.join(here, '..')
const resources = app.isPackaged ? process.resourcesPath : path.join(here, '..', '..')
const assets = app.isPackaged ? path.join(resources, 'Characters') : path.join(resources, '..', 'app', 'Assets', 'Characters')
const root = process.env.DESKPET_HOME || path.join(app.getPath('appData'), 'DeskPet')
const paths = makePaths(root)
const log = makeLog(paths.log)

app.setAppUserModelId('local.desk-pet')
app.setPath('userData', path.join(root, 'browser'))
protocol.registerSchemesAsPrivileged([{ scheme: 'pet', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

/** 页面只能读到界面文件和立绘这两个目录 */
function serve(request) {
  const [, top, ...rest] = decodeURIComponent(new URL(request.url).pathname).split('/')
  const base = { ui: path.join(uiFolder, 'ui'), core: path.join(uiFolder, 'core'), characters: assets }[top]
  const file = base && path.join(base, ...rest)
  if (!file || !file.startsWith(base + path.sep) || !fs.existsSync(file)) return new Response('没有这个文件', { status: 404 })
  return net.fetch(pathToFileURL(file).href)
}

function listen(controller, windows, settings) {
  const popMenu = () => buildMenu(controller, () => settings.show()).popup({ window: windows.pet })
  const handlers = {
    'pet:ready': () => windows.petReady(), 'pet:solid': (isSolid) => windows.setSolid(isSolid === true), 'pet:down': () => windows.pressDown(), 'pet:up': () => windows.pressUp(),
    'pet:petted': () => controller.petted(), 'pet:hover': (isInside) => { controller.isHovered = isInside === true }, 'pet:menu': popMenu,
    'bubble:ready': () => windows.refreshBubble(), 'bubble:measured': (size) => windows.bubbleMeasured(size), 'bubble:hold': (isHeld) => { controller.isHeld = isHeld === true },
    'bubble:tap': () => controller.tapSpeech(), 'bubble:close': () => controller.closeBubble(),
    'chat:send': (text) => controller.send(text), 'chat:stop': () => controller.stopReply(), 'chat:retry': () => controller.retry(), 'chat:dismiss': () => controller.dismissNotice(), 'chat:open': () => controller.openChat(),
    'chat:more': () => Menu.buildFromTemplate([{ label: '清空聊天记录…', click: () => confirmClearing(controller, windows) }, { label: '设置…', click: () => settings.show() }]).popup({ window: windows.bubble }),
    'diary:open': () => controller.openDiary(),
    'diary:folder': () => { const folder = paths.diary(controller.config.character); fs.mkdirSync(folder, { recursive: true }); shell.openPath(folder) },
    'settings:open': () => settings.show(), 'festival:over': () => windows.festivalOver(),
    'link:open': (url) => { if (/^https?:\/\//i.test(String(url))) shell.openExternal(url) }, 'text:copy': (text) => clipboard.writeText(String(text ?? '')),
  }
  for (const [name, handler] of Object.entries(handlers)) ipcMain.on(name, (_event, value) => handler(value))
}

async function confirmClearing(controller, windows) {
  const { response } = await dialog.showMessageBox(windows.bubble, {
    type: 'question', message: `清空和${controller.sheet.name}的聊天记录？`, detail: '清掉后找不回来。她记在小本子上的事和日记不受影响。', buttons: ['清空', '算了'], defaultId: 1, cancelId: 1, noLink: true,
  })
  if (response === 0) controller.clearChat()
}

function makeTray(controller, settings) {
  const tray = new Tray(nativeImage.createFromPath(path.join(uiFolder, 'ui', 'tray.png')))
  tray.setToolTip('邻桌')
  tray.on('click', () => controller.openChat())
  tray.on('right-click', () => tray.popUpContextMenu(buildMenu(controller, () => settings.show())))
  return tray
}

function launch() {
  prepare(paths)
  protocol.handle('pet', serve)
  Menu.setApplicationMenu(null)
  const vault = new KeyVault(paths.keys, safeStorage)
  const controller = new PetController({ paths, assets, vault, log, idleSeconds: () => powerMonitor.getSystemIdleTime(), fetch: (url, options) => net.fetch(url, options) })
  const windows = new PetWindows(controller)
  const settings = new SettingsWindow()
  listen(controller, windows, settings)
  registerSettings({ controller, vault, settings, pluginFolder: path.join(resources, app.isPackaged ? 'Plugin' : 'plugin') })
  const tray = makeTray(controller, settings)
  app.on('second-instance', () => controller.openChat())
  app.on('before-quit', () => { windows.isQuitting = true; controller.stop(); tray.destroy() })
  // 自动测试从主进程里读她的状态，页面和别的程序拿不到
  if (process.env.LINZHUO_E2E === '1') globalThis.linzhuo = { controller, windows, settings }
  controller.start()
  if (controller.isFirstRun) settings.show()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  process.on('unhandledRejection', (error) => log(`没处理的错误：${error?.stack ?? error}`))
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
  })
  // 关掉设置窗口不等于退出
  app.on('window-all-closed', () => {})
  app.whenReady().then(launch).catch((error) => {
    log(`启动失败：${error.stack}`)
    dialog.showErrorBox('邻桌没能启动', error.message)
    app.exit(1)
  })
}
