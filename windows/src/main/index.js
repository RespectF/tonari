import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Menu, Tray, app, clipboard, dialog, ipcMain, nativeImage, net, powerMonitor, protocol, safeStorage, session, shell } from 'electron'
import { ToolPipe } from '../../../core/src/brain/pipe.js'
import { speakWith } from '../../../core/src/words.js'
import { CHARACTER_IDS } from '../core/config.js'
import { language, t, wording } from '../core/lang.js'
import { registerAbilities } from './ability-calls.js'
import { Connectors } from './connectors.js'
import { PetController } from './controller.js'
import { makeLog, makePaths, prepare } from './files.js'
import { GameScreen, isOccupied } from './game-screen.js'
import { Glass } from './glass.js'
import { registerGuide } from './guide.js'
import { Hands } from './hands.js'
import { isForEveryone, runInstaller } from './installer.js'
import { Languages } from './languages.js'
import { leagueRunning } from './match.js'
import { menuItems } from './menu.js'
import { Notebook } from './notebook.js'
import { parseInPage, prepareParser } from './parser.js'
import { Peeker } from './peeker.js'
import { scriptRunner, scriptWatcher } from './powershell.js'
import { fileReader } from './reader.js'
import { registerSchedule } from './schedule-calls.js'
import { registerSettings } from './settings.js'
import { siteFetch } from './site-fetch.js'
import { registerUpdates } from './update-calls.js'
import { Updates } from './updates.js'
import { KeyVault } from './vault.js'
import { PetWindows, guideWindow, settingsWindow } from './windows.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const REVIVE_REST_MS = 30_000
const uiFolder = path.join(here, '..')
const resources = app.isPackaged ? process.resourcesPath : path.join(here, '..', '..')
const toolFolder = app.isPackaged ? path.join(resources, 'Tools') : path.join(resources, 'tools')
const shared = app.isPackaged ? resources : path.join(resources, '..', 'app', 'Assets')
const assets = path.join(shared, 'Characters')
const connector = path.join(resources, app.isPackaged ? 'Plugin' : 'plugin', 'scripts', 'connect.ps1')
const root = process.env.DESKPET_HOME || path.join(app.getPath('appData'), 'DeskPet')
const paths = makePaths(root)
const log = makeLog(paths.log)

speakWith(t, language)
app.setAppUserModelId('local.desk-pet')
// 界面用不到 WebGPU，关掉后安装包里就不用带它的 25 MB 组件。
// 遮挡判定也关掉：窗口被全屏游戏盖住时，Chromium 会把收鼠标的那层藏起来，而我们关了后台降速，
// 露出来后 Electron 不会把它放回去，不拿焦点的窗口（她和便签）就再也点不动
app.commandLine.appendSwitch('disable-features', 'SkiaGraphite,WebGPU,CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-dawn-features', 'use_dxc')
// 她、聊天窗、便签、菜单、设置都是自己的页面，合用一个进程，不然每个窗口各占一份内存。
// 读别人文件的那一页用的是另一套会话，还是单独一个进程
app.commandLine.appendSwitch('process-per-site')
app.setPath('userData', path.join(root, 'browser'))
protocol.registerSchemesAsPrivileged([{ scheme: 'pet', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

/** 页面只能读到界面文件、立绘和读 PDF 的库 */
function serve(request) {
  const [, top, ...rest] = decodeURIComponent(new URL(request.url).pathname).split('/')
  const art = CHARACTER_IDS.includes(rest[0]) ? assets : paths.characters
  const base = { ui: path.join(uiFolder, 'ui'), core: path.join(uiFolder, 'core'), characters: art, vendor: path.join(app.getAppPath(), 'node_modules', 'pdfjs-dist') }[top]
  const file = base && path.join(base, ...rest)
  if (!file || !file.startsWith(base + path.sep) || !fs.existsSync(file)) return new Response('没有这个文件', { status: 404 })
  return net.fetch(pathToFileURL(file).href)
}

function listen(controller, windows, settings) {
  const { menu } = windows
  const handlers = {
    'pet:ready': () => windows.petReady(), 'pet:solid': (isSolid) => windows.setSolid(isSolid === true), 'pet:down': () => windows.pressDown(), 'pet:up': () => windows.pressUp(),
    'pet:petted': () => controller.petted(), 'pet:hover': (isInside) => { controller.isHovered = isInside === true }, 'pet:menu': () => menu.open(menuItems(controller, () => settings.show())),
    'menu:ready': () => menu.ready(), 'menu:measured': (size) => menu.measured(size), 'menu:placed': () => menu.placed(), 'menu:pick': (path) => menu.pick(path), 'menu:close': () => menu.close(),
    'bubble:ready': () => windows.refreshBubble(), 'bubble:measured': (size) => windows.bubbleMeasured(size), 'bubble:hold': (isHeld) => { controller.isHeld = isHeld === true },
    'bubble:tap': () => controller.tapSpeech(), 'bubble:close': () => controller.closeBubble(),
    'chat:send': (text) => controller.send(text), 'chat:stop': () => controller.stopReply(), 'chat:retry': () => controller.retry(), 'chat:dismiss': () => controller.dismissNotice(), 'chat:open': () => controller.openChat(),
    'chat:more': () => Menu.buildFromTemplate([{ label: t('清空聊天记录…'), click: () => confirmClearing(controller, windows) }, { label: t('设置…'), click: () => settings.show() }]).popup({ window: windows.bubble }),
    'chat:answer': ({ isAllowed, id, isAlways } = {}) => controller.answer(isAllowed, id, isAlways),
    'task:answer': (answer) => controller.tasks.answer(answer), 'task:stop': (id) => controller.tasks.cancel(id), 'task:retry': (id) => controller.tasks.retry(id), 'task:dismiss': (id) => controller.tasks.dismiss(id),
    'peek:take': (scope) => controller.takePeek(scope), 'peek:drop': () => controller.dropPeek(),
    'file:choose': () => chooseFile(controller, windows), 'file:refuse': (reason) => controller.refuseFile(String(reason)),
    'file:drop': ({ name, bytes, hasMore } = {}) => { if (typeof name === 'string' && bytes instanceof Uint8Array) controller.takeFile({ name, bytes, hasMore: hasMore === true }) },
    'crib:open': (id) => controller.openCrib(id), 'crib:pin': (isPinned) => controller.crib.pin(isPinned === true),
    'note:ready': () => windows.note.ready(), 'note:measured': (size) => windows.note.measured(size), 'note:down': () => windows.note.grab(), 'note:up': () => windows.note.drop(), 'note:close': () => controller.crib.pin(false),
    'diary:open': () => controller.openDiary(),
    'diary:folder': () => { const folder = paths.diary(controller.config.character); fs.mkdirSync(folder, { recursive: true }); shell.openPath(folder) },
    'settings:open': () => settings.show(), 'festival:over': () => windows.festivalOver(),
    'link:open': (url) => { if (/^https?:\/\//i.test(String(url))) shell.openExternal(url) }, 'text:copy': (text) => clipboard.writeText(String(text ?? '')),
  }
  for (const [name, handler] of Object.entries(handlers)) ipcMain.on(name, (_event, value) => handler(value))
}

async function chooseFile(controller, windows) {
  const { filePaths: [file] } = await dialog.showOpenDialog(windows.bubble, { title: t('选一个给{name}看的文件，发送前你能先预览', { name: controller.sheet.name }), properties: ['openFile'] })
  if (file) controller.takeFile({ path: file })
}

async function confirmClearing(controller, windows) {
  const { response } = await dialog.showMessageBox(windows.bubble, {
    type: 'question', message: t('清空和{name}的聊天记录？', { name: controller.sheet.name }), detail: t('清掉后找不回来。她记在小本子上的事和日记不受影响。'), buttons: [t('清空'), t('算了')], defaultId: 1, cancelId: 1, noLink: true,
  })
  if (response === 0) controller.clearChat()
}

function makeTray(controller, settings) {
  const tray = new Tray(nativeImage.createFromPath(path.join(uiFolder, 'ui', 'tray.png')))
  const name = () => tray.setToolTip(t('邻桌'))
  name()
  controller.on('language', name)
  tray.on('click', () => controller.openChat())
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate(menuItems(controller, () => settings.show()))))
  return tray
}

/** 去哪里找文件：你的个人文件夹，加上挪到别处的桌面、文档、下载这些 */
const searchRoots = () => ['home', 'desktop', 'documents', 'downloads', 'pictures', 'videos', 'music'].map((name) => app.getPath(name))

async function launch() {
  prepare(paths)
  protocol.handle('pet', serve)
  prepareParser(serve)
  Menu.setApplicationMenu(null)
  const vault = new KeyVault(paths.keys, safeStorage)
  const script = scriptRunner(toolFolder)
  const peeker = new Peeker({ script, hide: (isHidden) => windows.hideFromCapture(isHidden) })
  const controller = new PetController({
    paths, assets, vault, log, languages: new Languages({ folder: path.join(shared, 'Languages'), preferred: () => app.getPreferredSystemLanguages(), log }), idleSeconds: () => powerMonitor.getSystemIdleTime(), fetch: (url, options) => net.fetch(url, options), outsideFetch: siteFetch(net),
    hands: new Hands({ shell, script, roots: searchRoots }), notebook: new Notebook(() => app.getPath('documents')),
    read: fileReader(parseInPage), capture: (scope) => peeker.capture(scope), toolServer: () => pipe.command, makePipe: (options) => new ToolPipe(options), lookForMatch: leagueRunning, gameScreen: new GameScreen({ open: () => (process.platform === 'win32' ? scriptWatcher(toolFolder)('game-screen.ps1', [process.pid]) : null), log }), home: app.getPath('home'), env: process.env,
  })
  const pipe = new ToolPipe({ host: controller.host, log })
  await pipe.open()
  // 系统给当前壁纸留的副本，哪种格式都没有后缀
  const glass = new Glass({ file: process.env.LINZHUO_WALLPAPER || path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper'), log })
  const windows = new PetWindows(controller, glass)
  const [settings, guide] = [settingsWindow(glass), guideWindow(glass)]
  listen(controller, windows, settings)
  registerSettings({ controller, vault, settings, connector, parse: parseInPage })
  registerAbilities({ controller, settings })
  registerSchedule({ controller, settings })
  const updates = new Updates({
    version: app.getVersion(), folder: paths.updates, fetch: (url, options) => net.fetch(url, options), log, isOn: () => controller.config.autoUpdate,
    // 在看片、打别的游戏也不算走开：手柄不一定算在「多久没碰电脑」里
    isFree: async () => controller.canLeave && !settings.window && !guide.window && !isOccupied(await script('game-screen.ps1', ['-Parent', process.pid, '-Once'], { timeoutMs: 60_000 })) && !await leagueRunning(), canReplace: !isForEveryone(process.execPath), install: (file) => runInstaller(file, () => app.quit()),
  })
  registerUpdates({ updates, settings })
  registerGuide({ controller, guide, connectors: new Connectors({ script: connector, home: app.getPath('home'), env: process.env, log }), isQuitting: () => windows.isQuitting === true })
  ipcMain.handle('language', () => wording())
  controller.on('language', () => { for (const window of [windows, windows.note, windows.menu, settings, guide]) window.send('language', wording()) })
  const tray = makeTray(controller, settings)
  app.on('second-instance', () => controller.openChat())
  app.on('before-quit', () => { windows.isQuitting = true; controller.stop(); updates.stop(); pipe.close(); tray.destroy() })
  // 自动测试从主进程里读她的状态，页面和别的程序拿不到
  if (process.env.LINZHUO_E2E === '1') globalThis.linzhuo = { controller, windows, settings, guide, pipe, updates }
  controller.start()
  // 自己从源码跑的不更新
  if (app.isPackaged && await updates.start()) controller.speak(t('更新到 {version} 了', { version: app.getVersion() }))
  if (!controller.config.guided) guide.show()
}

/** 页面合用一个进程，它一崩几个窗口都空了：各自重开。刚重开又崩就算了，免得一直转 */
function revive(contents) {
  let last = -Infinity
  contents.on('render-process-gone', (_event, { reason }) => {
    if (contents.session !== session.defaultSession || reason === 'clean-exit') return
    log(`界面进程没了：${reason}`)
    if (Date.now() - last < REVIVE_REST_MS) return
    last = Date.now()
    setImmediate(() => { if (!contents.isDestroyed()) contents.reload() })
  })
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  process.on('unhandledRejection', (error) => log(`没处理的错误：${error?.stack ?? error}`))
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
    revive(contents)
  })
  // 关掉设置窗口不等于退出
  app.on('window-all-closed', () => {})
  app.whenReady().then(launch).catch((error) => {
    log(`启动失败：${error.stack}`)
    dialog.showErrorBox(t('邻桌没能启动'), error.message)
    app.exit(1)
  })
}
