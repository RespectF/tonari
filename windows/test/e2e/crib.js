// 对着装好的程序试「海克斯小抄」：LINZHUO_EXE=<Linzhuo.exe> node test/e2e/crib.js
// 会真的移动鼠标。不联网：数据和模型都是假的；「游戏」是改了名字的 PowerShell，开着一个普通窗口。
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { augments, heroes, items, numbers, png } from '../crib-data.js'
import { fakeLeague } from './fake-league.js'
import { checkClear, fakeServer, mouse, openAIStream, pause, runner, screenshot, shots, until } from './tools.js'

const executablePath = process.env.LINZHUO_EXE
if (!executablePath) throw new Error('先用 LINZHUO_EXE 指明程序位置')
const [home, play] = ['linzhuo-crib-', 'linzhuo-game-'].map((name) => fs.mkdtempSync(path.join(os.tmpdir(), name)))
const at = (name) => fileURLToPath(new URL(name, import.meta.url))
const server = await fakeServer(({ body }) => ({ stream: openAIStream(JSON.stringify(body).includes('写小抄') ? '11|技能转得快\n0|挑加伤害的' : '好') }))
const brain = { kind: 'api', model: 'fake', path: '', baseURL: `${server.base}/v1` }
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ language: 'zh-Hans', changes: { claude: { brain } }, autoHide: false, festivals: false, crib: true }))
const site = {
  '/data/versions.json': { latest: '16.24', versions: [{ version: '16.24', dataPath: 'data/16.24-test', resourcePath: 'resources/16.24-test', dataDate: '2026-12-31' }] },
  '/resources/16.24-test/zh-CN/resources/champions.json': heroes, '/resources/16.24-test/zh-CN/resources/augments.json': augments, '/resources/16.24-test/zh-CN/resources/items.json': items,
  '/data/16.24-test/stats/all/champion-details/103.json': numbers(103), '/data/16.24-test/stats/all/champion-details/157.json': numbers(157),
}

const league = await fakeLeague(play)
const { step, finish } = runner()
const app = await _electron.launch({ executablePath, env: { ...process.env, ...league.env, LINZHUO_E2E: '1', DESKPET_HOME: home, LINZHUO_WALLPAPER: at('../../../docs/images/social-preview.jpg') }, timeout: 60_000 })
const main = (work, value) => app.evaluate((_electron, [source, input]) => (0, eval)(source)(globalThis.linzhuo, input), [work.toString(), value])
const page = (name) => until(`${name} 页面`, () => app.windows().find((window) => window.url().endsWith(`/ui/${name}.html`)))
const front = () => spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', at('./front.ps1')], { encoding: 'utf8' }).stdout.trim()
const note = () => main(({ windows }) => windows.note.window && { bounds: windows.note.window.getBounds(), isVisible: windows.note.window.isVisible() })
const GAME = 'Linzhuo test window'

await until('她出现', () => main(({ windows }) => windows.pet.isVisible()))
await main(({ controller }, pages) => {
  controller.crib.site.fetch = async (url) => { const found = pages[new URL(url).pathname]; return new Response(JSON.stringify(found ?? {}), { status: found ? 200 : 404 }) }
  controller.crib.icons.fetch = async () => new Response(Uint8Array.from(atob(pages.icon), (char) => char.charCodeAt(0)))
}, { ...site, icon: png.toString('base64') })

await step('搜英雄、翻开小抄、理由写好就换上', async () => {
  await main(({ controller }) => { controller.openCrib() })
  const bubble = await page('bubble')
  await bubble.getByLabel('找英雄').fill('al')
  await bubble.getByRole('button', { name: /阿狸/ }).click()
  await bubble.getByRole('button', { name: '黄金' }).click()
  await bubble.getByText('技能转得快').waitFor()
  await bubble.screenshot({ path: path.join(shots, '20-小抄.png'), omitBackground: true })
  await bubble.getByRole('button', { name: '出装' }).click()
  await bubble.getByText('收集者').first().waitFor()
  await bubble.locator('.item img').first().waitFor()
  await bubble.screenshot({ path: path.join(shots, '20-小抄-出装.png'), omitBackground: true })
  await bubble.getByRole('button', { name: '钉在桌面上' }).click()
  await until('便签出现', async () => (await note())?.isVisible)
  await main(({ controller }) => controller.closeBubble())
})

const program = path.join(play, 'League of Legends.exe')
const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
fs.copyFileSync(powershell, program)
const openWindow = (file, ...more) => spawn(file, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', at('./window.ps1'), at('./window.ps1'), ...more], { stdio: 'ignore' })
/** 便签上某个按钮在屏幕的哪里 */
const spotOf = async (locator) => {
  const [{ bounds }, box] = [await note(), await locator.boundingBox()]
  return [bounds.x + box.x + box.width / 2, bounds.y + box.y + box.height / 2]
}
const press = (x, y) => mouse(['glide', x, y, 200], ['wait', 100], ['down'], ['wait', 60], ['up'], ['wait', 300])

await step('全屏游戏盖住过，退出来以后便签还能点、能拖、能关', async () => {
  const cover = openWindow(powershell, '-Full')
  await until('全屏窗口盖上来', () => front() === GAME, { timeout: 30_000 })
  // 系统要过一会儿才判定「被盖住了」
  await pause(4000)
  cover.kill()
  await until('全屏窗口没了', () => front() !== GAME)
  await pause(500)
  const sheet = await page('note')
  press(...await spotOf(sheet.getByRole('button', { name: '出装' })))
  await sheet.locator('.builds').waitFor({ timeout: 3000 })
  await sheet.getByRole('button', { name: '收集者' }).hover()
  await sheet.getByText('收集者的效果').waitFor()
  assert.ok(await sheet.locator('.builds img').count() > 0, '便签上有装备图标')
  await sheet.screenshot({ path: path.join(shots, '21-便签-出装.png'), omitBackground: true })
  const { bounds } = await note()
  const [x, y] = [bounds.x + 45, bounds.y + 36]
  mouse(['glide', x, y, 100], ['down'], ['wait', 60], ['glide', x + 200, y + 60, 300], ['wait', 60], ['up'], ['wait', 300])
  const moved = (await note()).bounds
  assert.ok(Math.abs(moved.x - bounds.x - 200) < 20 && Math.abs(moved.y - bounds.y - 60) < 20, JSON.stringify([bounds, moved]))
  press(...await spotOf(sheet.getByRole('button', { name: '取下来' })))
  await until('关得掉', async () => !(await note()), { timeout: 3000 })
  await main(({ controller }) => { controller.crib.pin(true); controller.update({ noteAt: null }) })
  await until('再钉上', async () => (await note())?.isVisible)
})

const game = openWindow(program)

await step('认出在对局：躲到边上，不看屏幕', async () => {
  await until('认出来', () => main(({ controller }) => controller.match.isPlaying), { timeout: 40_000 })
  await until('躲好', () => main(({ controller }) => controller.docked))
  await until('动画停下', async () => (await page('pet')).evaluate(() => document.getAnimations().every((item) => item.playState !== 'running')))
  await main(({ controller }) => { controller.openChat({ isQuiet: true }); return controller.takePeek('window') })
  assert.deepEqual(await main(({ controller }) => [controller.chat.desk.peek, controller.chat.notice.text]), [null, '对局里我不看屏幕，打完再给我看'])
  await main(({ controller }) => controller.closeBubble())
})

await step('点便签、拖便签，键盘还是归游戏', async () => {
  // 点一下「游戏」的标题栏，让它拿到键盘；点里面会开始拖文件
  mouse(['glide', 300, 75, 200], ['down'], ['wait', 60], ['up'], ['wait', 300])
  assert.equal(front(), GAME)
  const sheet = await page('note')
  const { bounds } = await note()
  const spot = await sheet.getByRole('button', { name: '7 级' }).boundingBox()
  mouse(['glide', bounds.x + spot.x + spot.width / 2, bounds.y + spot.y + spot.height / 2, 200], ['down'], ['wait', 60], ['up'], ['wait', 300])
  await sheet.locator('.steps [aria-pressed=true]', { hasText: '7 级' }).waitFor()
  assert.equal(front(), GAME, '点便签抢了键盘')
  screenshot('21-便签和游戏')
  const [x, y] = [bounds.x + 45, bounds.y + 36]
  mouse(['glide', x, y, 100], ['down'], ['wait', 60], ['glide', x + 500, y + 40, 400], ['wait', 60], ['up'], ['wait', 300])
  const moved = (await note()).bounds
  assert.ok(Math.abs(moved.x - bounds.x - 500) < 20 && Math.abs(moved.y - bounds.y - 40) < 20, JSON.stringify([bounds, moved]))
  assert.deepEqual(await main(({ controller }) => controller.config.noteAt), { x: moved.x, y: moved.y })
  assert.equal(front(), GAME, '拖便签抢了键盘')
})

await step('对局里别的窗口也抢着置顶：便签一会儿就回到上面', async () => {
  const cover = openWindow(powershell, '-Full')
  await until('盖上来', () => front() === GAME, { timeout: 30_000 })
  await pause(4500)
  const sheet = await page('note')
  press(...await spotOf(sheet.getByRole('button', { name: '11 级' })))
  screenshot('21-便签在全屏窗口上面')
  await sheet.locator('.steps [aria-pressed=true]', { hasText: '11 级' }).waitFor({ timeout: 3000 })
  cover.kill()
})

await step('游戏独占全屏：便签、气泡都不弹，全屏不会被打断；退出来再露面，说一次怎么改', async () => {
  await main(({ controller }) => { controller.crib.pin(false); controller.update({ hush: false }); controller.closeBubble() })
  await until('先取下来', async () => !(await note()))
  const report = path.join(play, 'fullscreen.txt')
  const full = spawn(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', at('./fullscreen.ps1'), report], { stdio: 'ignore' })
  const states = () => (fs.existsSync(report) ? fs.readFileSync(report, 'utf8').split(/\r?\n/).filter(Boolean) : [])
  await until('进了独占全屏', () => states().includes('exclusive'), { timeout: 40_000 })
  await until('认出来了', () => main(({ controller }) => controller.gameScreen.isExclusive), { timeout: 15_000 })
  await main(({ controller }) => { controller.crib.pin(true); controller.speak('这句先攒着') })
  await pause(6000)
  assert.deepEqual([(await note())?.isVisible, await main(({ controller }) => controller.bubble.mode)], [false, 'hidden'])
  assert.deepEqual([...new Set(states())], ['exclusive'], '全屏被打断了')
  full.kill()
  await until('让出来就露面', async () => (await note())?.isVisible)
  await until('说怎么改', () => main(({ controller }) => controller.bubble.text?.includes('无边框')))
  await main(({ controller }) => { controller.closeBubble(); controller.update({ hush: true }) })
})

await step('打完：她出来', async () => {
  await until('聊完自己躲回去', () => main(({ controller }) => controller.docked), { timeout: 15_000 })
  game.kill()
  await until('知道打完了', () => main(({ controller }) => !controller.match.isPlaying && !controller.docked), { timeout: 40_000 })
  assert.deepEqual(league.asked, [], '没开自动认英雄，不该去问')
})

const pinned = () => main(({ controller }) => controller.noteView()?.sheet.name ?? null)
await step('自动认英雄：选人时就贴，换了跟着换，散了收走；没认到就进游戏再认', async () => {
  // 自己钉的不会被换掉，先取下来
  await main(({ controller }) => { controller.crib.pin(false); controller.update({ follow: true }) })
  league.open()
  Object.assign(league, { phase: 'ChampSelect', champion: 157 })
  await until('贴上亚索', async () => (await pinned()) === '亚索')
  league.champion = 103
  await until('换成阿狸', async () => (await pinned()) === '阿狸')
  await until('便签看得见', async () => (await note())?.isVisible)
  screenshot('22-自动贴的便签')
  await checkClear(app, 'note')
  league.phase = 'Lobby'
  await until('散了收走', async () => (await pinned()) === null)
  Object.assign(league, { phase: 'InProgress', champion: 0, game: 'Yasuo' })
  await until('进游戏后补上', async () => (await pinned()) === '亚索')
  assert.ok(league.asked.every((line) => line.startsWith('GET ')))
  league.quit()
  await until('客户端关了也收走', async () => (await pinned()) === null, { timeout: 25_000 })
})

await step('关掉开关，便签跟着收走', async () => {
  await main(({ controller }) => { controller.openCrib(103) })
  await until('翻开', () => main(({ controller }) => controller.crib.now.sheet?.name === '阿狸'))
  await main(({ controller }) => controller.crib.pin(true))
  await until('钉上', async () => (await note())?.isVisible)
  await main(({ controller }) => controller.update({ crib: false }))
  await until('便签收走', async () => !(await note()))
})

await step('日志里没有报错', async () => {
  const log = path.join(home, 'linzhuo.log')
  const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''
  assert.doesNotMatch(text, /没处理的错误|小抄没/, text)
})

await app.close()
await pause(300)
server.close()
league.close()
finish()
