// 对着打包好的程序走一遍主要功能：LINZHUO_EXE=<Linzhuo.exe> node test/e2e/run.js
// 会真的移动鼠标，别在自己正用着的电脑上跑。数据写在临时目录，模型是本机的假接口。
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import { fakeServer, mouse, openAIStream, pause, runner, screenshot, shots, until } from './tools.js'

const executablePath = process.env.LINZHUO_EXE
if (!executablePath) throw new Error('先用 LINZHUO_EXE 指明程序位置')
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-e2e-'))
const KEY = 'sk-test-not-a-real-key'
const REPLY = '嗯……先别急，把最后要什么写下来，剩下的明天再说。'
const server = await fakeServer(({ headers }) => (headers.authorization === `Bearer ${KEY}` ? { stream: openAIStream(REPLY), slow: true } : { status: 401, stream: '{}' }))
const { step, finish } = runner()
// 一键接上要改的是这两个临时目录，不碰真的配置
const [harness, claudeHome] = ['linzhuo-dsh-', 'linzhuo-claude-home-'].map((name) => fs.mkdtempSync(path.join(os.tmpdir(), name)))
const env = { ...process.env, LINZHUO_E2E: '1', DESKPET_HOME: home, DSH_HOME: harness, CLAUDE_CONFIG_DIR: claudeHome }
const launch = () => _electron.launch({ executablePath, env, timeout: 60_000 })
const readConfig = () => JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))

let app = await launch()
const main = (work, value) => app.evaluate((_electron, [source, input]) => (0, eval)(source)(globalThis.linzhuo, input), [work.toString(), value])
const page = (name) => until(`${name} 页面`, () => app.windows().find((window) => window.url().endsWith(`/ui/${name}.html`)))
const pet = () => main(({ controller, windows }) => ({ ...controller.look, bounds: windows.pet.getBounds(), isVisible: windows.pet.isVisible(), bubble: controller.bubble, isBubbleVisible: windows.bubble.isVisible(), bubbleBounds: windows.bubble.getBounds(), edge: controller.dock.edge }))
const area = () => app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
const body = async () => { const { bounds } = await pet(); return [bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.6] }

await step('第一次打开：跟着系统说英语，她出现在桌面右下角打招呼，引导弹出来', async () => {
  const guide = await page('guide')
  await guide.getByRole('button', { name: 'Next' }).waitFor()
  const she = await until('她出现', async () => { const now = await pet(); return now.isVisible && now.isBubbleVisible && now })
  const screen = await area()
  assert.match(she.bubble.text, /Xiaoke/)
  assert.equal(she.bounds.y + she.bounds.height, screen.y + screen.height)
  assert.ok(she.bounds.x + she.bounds.width <= screen.x + screen.width)
  await until('立绘画出来', async () => (await page('pet')).evaluate(() => document.getElementById('art').naturalWidth > 0))
  await pause(600)
  screenshot('01-第一次打开')
  await guide.getByRole('radio', { name: '日本語' }).click()
  await guide.getByText('シャオクー').or(guide.getByRole('button', { name: '次へ' })).first().waitFor()
  await guide.screenshot({ path: path.join(shots, '01-引导-日语.png') })
  await guide.getByRole('radio', { name: '简体中文' }).click()
  await guide.getByRole('heading', { name: '初次见面，请多关照' }).waitFor()
  assert.equal(readConfig().language, 'zh-Hans')
})

await step('引导：换人马上换，接自己的模型能测试连接，密钥不落明文', async () => {
  const guide = await page('guide')
  const next = () => guide.getByRole('button', { name: '下一步' }).click()
  await next()
  await guide.getByRole('button', { name: /小缇/ }).click()
  await until('桌面上换了人', async () => (await page('pet')).evaluate(() => document.getElementById('art').src.includes('/chatgpt/')))
  await guide.screenshot({ path: path.join(shots, '02-引导-换人.png') })
  await guide.getByRole('button', { name: /小克/ }).click()
  await until('换回来', () => main(({ controller }) => controller.config.character === 'claude'))
  await next()
  await guide.getByRole('radio', { name: /自己的模型 API/ }).click()
  const line = (label) => guide.locator('.line', { has: guide.locator('.label', { hasText: label }) }).locator('input').first()
  await line('接口地址').fill(`${server.base}/v1`)
  const test = () => guide.getByRole('button', { name: '测试连接' }).click()
  await line('密钥').fill('wrong')
  await line('接口地址').fill('http://127.0.0.1:9/v1')
  await test()
  await guide.getByText('连不上这个接口，检查一下网络和地址').waitFor()
  await line('接口地址').fill(`${server.base}/v1`)
  await test()
  await guide.getByText('能连上，找到 2 个模型').waitFor()
  await line('模型').fill('fake-large')
  await test()
  await guide.getByText('密钥不对或没有权限').waitFor()
  await line('密钥').fill(KEY)
  await guide.getByRole('button', { name: '读取列表' }).click()
  await guide.getByText('读到 2 个模型').waitFor()
  await test()
  await guide.getByText('连上了').waitFor({ timeout: 30_000 })
  assert.equal(await guide.locator('.saying').innerText(), REPLY)
  await guide.screenshot({ path: path.join(shots, '03-引导-接模型.png') })
  await next()
  await until('存进设置文件', () => readConfig().changes.claude?.brain.kind === 'api')
  for (const name of fs.readdirSync(home).filter((item) => /\.(json|log)$/.test(item))) assert.ok(!fs.readFileSync(path.join(home, name), 'utf8').includes(KEY), `${name} 里有明文密钥`)
})

await step('引导：一键接上 Claude Code 和 Harness，填名字，走完打招呼，不再弹', async () => {
  const guide = await page('guide')
  const next = () => guide.getByRole('button', { name: '下一步' }).click()
  await guide.getByRole('heading', { name: '让她盯着你的编程助手' }).waitFor()
  await guide.getByRole('button', { name: '接上 DeepSeek Harness' }).click()
  await guide.getByText('接好了，几秒后生效').waitFor({ timeout: 60_000 })
  assert.match(fs.readFileSync(path.join(harness, 'cordis.patch.yml'), 'utf8'), /desk-pet-status, name: '.*Plugin\\integrations\\deepseek-harness\\desk-pet-status\.mjs'/)
  if (process.env.HAS_CLAUDE === '1') {
    await guide.getByRole('button', { name: '接上 Claude Code' }).click()
    await guide.getByText('接好了，新开的会话生效').waitFor({ timeout: 120_000 })
    assert.match(fs.readFileSync(path.join(claudeHome, 'plugins', 'installed_plugins.json'), 'utf8'), /desk-pet@opc-local/)
  }
  await guide.screenshot({ path: path.join(shots, '03-引导-接助手.png') })
  await next()
  await guide.getByPlaceholder('不填也行').fill('阿远')
  await guide.getByPlaceholder('不填也行').press('Enter')
  await guide.getByRole('heading', { name: '安顿好了' }).waitFor()
  await guide.getByRole('button', { name: '开始吧' }).click()
  const said = await until('打招呼', async () => { const { bubble } = await pet(); return bubble.mode === 'speech' && bubble.text?.includes('阿远') && bubble.text })
  assert.match(said, /以后请多关照/)
  await until('记下走完了', () => readConfig().guided === true && readConfig().me.name === '阿远')
  assert.ok(await main(({ guide: window }) => window.window === null))
})

await step('设置：接好的模型在、能测试连接；换成英语马上全换，再换回来', async () => {
  await main(({ settings }) => settings.show())
  const settings = await page('settings')
  await settings.getByRole('heading', { name: '角色和模型' }).waitFor()
  await settings.getByPlaceholder('已保存，留空就继续用它').waitFor()
  await settings.getByRole('button', { name: '测试连接' }).click()
  await settings.getByText(`小克：${REPLY}`).waitFor({ timeout: 30_000 })
  await settings.screenshot({ path: path.join(shots, '02-设置.png') })
  await settings.getByRole('button', { name: '日常' }).click()
  const tongue = settings.locator('select').first()
  await tongue.selectOption('en')
  await until('换成英语', () => main(({ controller }) => controller.sheet.name === 'Xiaoke'))
  await settings.getByRole('option', { name: 'Match system' }).waitFor({ state: 'attached' })
  await settings.screenshot({ path: path.join(shots, '02-设置-英语.png') })
  await tongue.selectOption('zh-Hans')
  await settings.getByRole('heading', { name: '日常' }).waitFor()
  await settings.close()
})

await step('鼠标点她打开聊天，发一句，流式收到完整回复', async () => {
  const [x, y] = await body()
  mouse(['glide', x, y, 300], ['wait', 300])
  assert.equal(await (await page('pet')).evaluate(() => document.body.style.cursor), 'pointer')
  mouse(['down'], ['wait', 60], ['up'])
  await until('聊天窗打开', async () => { const now = await pet(); return now.bubble.mode === 'chat' && now.isBubbleVisible })
  const chat = await page('bubble')
  await chat.getByRole('button', { name: '25 分钟后叫我歇会儿' }).waitFor()
  await chat.locator('#input').fill('这个需求改第三遍了，烦')
  await chat.locator('#input').press('Enter')
  await until('正在说', () => main(({ controller }) => controller.draft.length > 3))
  screenshot('04-正在说')
  await chat.locator('.row.pet .words', { hasText: REPLY }).waitFor({ timeout: 30_000 })
  await until('回复说完', () => main(({ controller }) => !controller.isReplying))
  screenshot('05-聊天')
  await chat.screenshot({ path: path.join(shots, '06-聊天窗.png'), omitBackground: true })
  const [{ content: system }, said] = server.seen.at(-1).body.messages
  assert.match(system, /旧书店/)
  assert.match(said.content, /改第三遍/)
  mouse(['down'], ['wait', 60], ['up'])
  await until('再点一下收起', async () => (await pet()).bubble.mode === 'hidden')
})

await step('她旁边透明的地方，鼠标能点到后面', async () => {
  const { bounds } = await pet()
  mouse(['glide', bounds.x + 4, bounds.y + bounds.height - 8, 200], ['wait', 200])
  assert.notEqual(await (await page('pet')).evaluate(() => document.body.style.cursor), 'pointer')
})

await step('拖到右边缘会躲起来只露脑袋，点一下又出来', async () => {
  const [x, y] = await body()
  const screen = await area()
  mouse(['glide', x, y, 200], ['wait', 200], ['down'], ['glide', x - 300, y - 120, 500], ['glide', screen.x + screen.width - 1, y - 120, 700], ['wait', 100], ['up'], ['glide', 300, 200, 300])
  const she = await until('躲到右边', async () => { const now = await pet(); return now.docked && now })
  assert.equal(she.edge, 'right')
  assert.equal(she.bounds.x + she.bounds.width, screen.x + screen.width)
  await pause(700)
  screenshot('07-躲在边上')
  assert.equal(readConfig().edge, 'right')
  mouse(['glide', she.bounds.x + she.bounds.width * 0.6, she.bounds.y + she.bounds.height * 0.5, 300], ['wait', 200], ['down'], ['wait', 60], ['up'])
  await until('点一下出来聊天', async () => { const now = await pet(); return !now.docked && now.bubble.mode === 'chat' })
  await main(({ controller }) => controller.closeBubble())
})

await step('一直晃会晕、会生气，摸头哄好', async () => {
  await main(({ controller }) => { controller.dragChanged(true); controller.dragChanged(false) })
  const [x, y] = await body()
  const swings = Array.from({ length: 12 }, (_, index) => ['glide', x - (index % 2 ? 60 : 320), y, 90])
  mouse(['glide', x, y, 200], ['wait', 200], ['down'], ['glide', x - 200, y - 60, 200], ...swings, ['up'])
  await until('晕了', async () => (await pet()).mood === 'dizzy')
  screenshot('08-晃晕')
  await until('生气了', async () => (await pet()).mood === 'angry', { timeout: 20_000 })
  await pause(500)
  screenshot('09-生气')
  const isCalm = () => main(({ controller }) => controller.temper.shakenAt === null)
  const [headX, headY] = await body()
  const strokes = Array.from({ length: 60 }, (_, index) => ['glide', headX + (index % 2 ? 18 : -18), headY, 60])
  for (let round = 0; round < 6 && !(await isCalm()); round += 1) { mouse(...strokes); await pause(1500) }
  assert.ok(await isCalm(), '摸了几轮还没哄好')
})

await step('右键菜单：能弹出来，点别处会收起，点「聊天」能打开聊天', async () => {
  await app.evaluate(({ Menu }) => {
    globalThis.menuEvents = []
    const build = Menu.buildFromTemplate
    Menu.buildFromTemplate = (...values) => {
      const menu = build.apply(Menu, values)
      for (const name of ['menu-will-show', 'menu-will-close']) menu.on(name, () => globalThis.menuEvents.push(name))
      return menu
    }
  })
  const events = () => app.evaluate(() => globalThis.menuEvents.join(' '))
  await main(({ controller }) => controller.closeBubble())
  const [x, y] = await body()
  // 截图要在同一个进程里做：另起一个程序会抢走焦点，菜单就收起来了
  mouse(['glide', x, y - 40, 100], ['glide', x, y, 200], ['wait', 200], ['right'], ['wait', 700], ['shot', path.join(shots, '10-右键菜单.png')], ['glide', 300, 640, 200], ['down'], ['up'], ['wait', 300])
  assert.equal(await events(), 'menu-will-show menu-will-close')
  // 菜单右下角贴着鼠标，「聊天」在从下往上 301 像素的地方
  mouse(['glide', x, y - 40, 100], ['glide', x, y, 200], ['wait', 200], ['right'], ['wait', 700], ['glide', x - 184, y - 301, 200], ['wait', 150], ['down'], ['up'])
  await until('打开聊天', async () => (await pet()).bubble.mode === 'chat')
  await main(({ controller }) => controller.closeBubble())
})

await step('换人、换衣服、换大小', async () => {
  await main(({ controller }) => { controller.switchTo('deepseek'); controller.update({ outfit: 'winter', height: 320 }) })
  await until('换好', async () => (await page('pet')).evaluate(() => decodeURI(document.getElementById('art').src).includes('/deepseek/outfits/winter/')))
  assert.equal((await pet()).bounds.height, Math.round(320 * 1.12))
  await pause(500)
  screenshot('11-小鲸冬装')
  await main(({ controller }) => { controller.switchTo('claude'); controller.update({ outfit: 'auto', height: 240 }) })
})

await step('Claude Code 在等你时，她会说一声', async () => {
  const script = path.join(path.dirname(executablePath), 'resources', 'Plugin', 'scripts', 'report.ps1')
  const report = (action, more = {}) => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, action], { input: JSON.stringify({ session_id: 'e2e', cwd: 'C:\\work\\官网', ...more }), env: { ...process.env, DESKPET_HOME: home } })
  await main(({ controller }) => controller.closeBubble())
  report('prompt')
  await until('知道在干活', async () => (await pet()).mood === 'working')
  report('waiting', { tool_name: 'Bash' })
  const she = await until('冒泡提醒', async () => { const now = await pet(); return now.bubble.mode === 'speech' && now.bubble.text.includes('官网') && now })
  assert.equal(she.mood, 'waiting')
  await pause(500)
  screenshot('12-等你确认')
  report('done')
  await until('跑完庆祝', async () => (await pet()).mood === 'celebrating')
  report('ended')
})

await step('翻日记、过节特效、长期记忆', async () => {
  const folder = path.join(home, 'people', 'claude', 'diary')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, '2026-12-29.md'), '今天你又跟那个需求较劲，改到第三遍的时候我都想替你把键盘合上。\n\n茶又凉了。\n')
  await main(({ controller }) => controller.openDiary())
  const diary = await page('bubble')
  await diary.getByText('12 月 29 日 周二').waitFor()
  await pause(500)
  await diary.screenshot({ path: path.join(shots, '13-日记.png'), omitBackground: true })
  await main(({ controller }) => { controller.closeBubble(); controller.celebrate('newYear') })
  await pause(1800)
  screenshot('14-新年')
  await main(({ settings }) => settings.show())
  const settings = await page('settings')
  await settings.getByRole('button', { name: '长期记忆' }).click()
  await settings.getByPlaceholder('加一条').fill('对方不吃香菜')
  await settings.getByRole('button', { name: '加上' }).click()
  await until('记下来', () => main(({ controller }) => controller.memory.book.notes.length === 1))
  await settings.getByRole('button', { name: '日常' }).click()
  await settings.screenshot({ path: path.join(shots, '15-日常.png') })
})

await step('开机自动出现的开关会写进系统启动项，关掉就清掉', async () => {
  const entries = () => spawnSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'], { encoding: 'utf8' }).stdout
  const settings = await page('settings')
  const toggle = settings.getByRole('checkbox', { name: /开机自动出现/ })
  await toggle.click()
  await until('写进启动项', () => entries().includes('Linzhuo.exe'))
  await toggle.click()
  await until('清掉启动项', () => !entries().includes('Linzhuo.exe'))
})

await step('闲着时不怎么占 CPU 和内存', async () => {
  await (await page('settings')).close()
  await main(({ controller }) => controller.closeBubble())
  await pause(9000)
  const measure = () => app.evaluate(({ app: electron }) => electron.getAppMetrics().reduce((sum, item) => ({ cpu: sum.cpu + item.cpu.percentCPUUsage, memory: sum.memory + item.memory.workingSetSize / 1024 }), { cpu: 0, memory: 0 }))
  await measure()
  await pause(5000)
  const { cpu, memory } = await measure()
  console.log(`      CPU ${cpu.toFixed(1)}%，内存 ${Math.round(memory)} MB`)
  assert.ok(cpu < 12, `CPU 占了 ${cpu.toFixed(1)}%`)
})

await step('Claude Code 没登录时，说清楚怎么办', async () => {
  await main(({ controller }) => { controller.reshape('claude', null); controller.openChat() })
  const chat = await page('bubble')
  await chat.locator('#input').fill('在吗')
  await chat.locator('#input').press('Enter')
  const notice = chat.locator('.notice')
  await notice.waitFor({ timeout: 60_000 })
  console.log(`      提示是：${(await notice.first().innerText()).trim()}`)
  assert.match(await notice.first().innerText(), process.env.HAS_CLAUDE === '1' ? /还没登录/ : /没找到 claude\.exe/)
  screenshot('16-没登录')
})

await step('再开一次不会多出一个；退出后重开，位置和聊天都在', async () => {
  const second = spawnSync(executablePath, [], { env: { ...process.env, DESKPET_HOME: home }, timeout: 20_000 })
  assert.equal(second.error, undefined)
  const before = await main(({ controller, windows }) => ({ home: windows.home, count: controller.history.length }))
  assert.ok(before.count >= 2)
  await app.close()
  app = await launch()
  const after = await until('重新出现', () => main(({ controller, windows }) => windows.home && { home: windows.home, count: controller.history.length }))
  assert.deepEqual(after, before)
})

await step('日志里没有报错', async () => {
  const file = path.join(home, 'linzhuo.log')
  assert.equal(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', '')
})

await app.close().catch(() => {})
server.close()
finish()
