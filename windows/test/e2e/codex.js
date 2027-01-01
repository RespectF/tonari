// 用真的 Codex 试聊天和插件。模型是本机的假服务，配置写在临时目录，不碰真实的 Codex 设置。
// LINZHUO_EXE=<安装后的 Linzhuo.exe> LINZHUO_PLUGIN=<安装后的 Plugin 目录>
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import { chatTools } from '../../../core/src/task/offer.js'
import { TOOL_NAMES } from '../../src/core/tools.js'
import { makePaths, prepare } from '../../src/main/files.js'
import { findCodex } from '../../src/main/programs.js'
import { openSession } from '../../src/main/session.js'
import { codexConfig, codexSays, codexUses, fakeServer, pause, runner, shots, until } from './tools.js'

const { LINZHUO_EXE: executablePath, LINZHUO_PLUGIN: plugin } = process.env
if (!executablePath || !plugin) throw new Error('先用 LINZHUO_EXE 和 LINZHUO_PLUGIN 指明装在哪')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-codex-'))
const folder = (...parts) => { const made = path.join(root, ...parts); fs.mkdirSync(made, { recursive: true }); return made }
const [codexHome, home, work] = [folder('codex 设置'), folder('pet'), folder('官网 改版')]
/** 「定时」带来的几样。写死名字：多出别的就该报 */
const SCHEDULE_TOOLS = ['set_schedule', 'list_schedules', 'stop_schedule', 'get_weather', 'work_log']
const SECRET = '暗号：不该出现'

let replies = []
const server = await fakeServer(({ body }) => ({ stream: (body?.input ? replies.shift() : null) ?? codexSays('好的') }))
const asked = () => server.seen.filter((item) => item.body?.input).map((item) => item.body)
fs.writeFileSync(path.join(codexHome, 'config.toml'), codexConfig(server.base))
fs.writeFileSync(path.join(codexHome, 'AGENTS.md'), SECRET)
const env = { ...process.env, CODEX_HOME: codexHome, DESKPET_HOME: home }
const program = findCodex(process.env)
const { step, finish } = runner()

await step('找得到 npm 装的 Codex，是能直接运行的 exe', () => {
  console.log(`      ${program}`)
  assert.match(program ?? '', /codex\.exe$/)
})

await step('connect.ps1 把插件装进 Codex，重复运行、换了安装位置都行', () => {
  const moved = path.join(root, '旧 位置')
  fs.cpSync(plugin, moved, { recursive: true })
  for (const place of [moved, plugin, plugin]) {
    const { status, stdout, stderr } = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(place, 'scripts', 'connect.ps1'), 'codex'], { env, encoding: 'utf8', timeout: 90_000 })
    console.log(`${stdout}${stderr}`.trim().replace(/^/gm, '      '))
    assert.equal(status, 0)
  }
  const config = fs.readFileSync(path.join(codexHome, 'config.toml'), 'utf8')
  assert.ok(config.includes('desk-pet@opc-local') && !config.includes('旧 位置'), config)
})

await step('Codex 干一轮活：开始 → 在干活 → 跑完，都写到了本机', async () => {
  const sessions = path.join(home, 'sessions')
  const states = []
  const watch = setInterval(() => {
    for (const name of fs.existsSync(sessions) ? fs.readdirSync(sessions).filter((item) => item.endsWith('.json')) : []) {
      try {
        const { state, project, source } = JSON.parse(fs.readFileSync(path.join(sessions, name), 'utf8'))
        if (states.at(-1)?.state !== state) states.push({ state, project, source })
      } catch { /* 正在改写 */ }
    }
  }, 20)
  const child = spawn(program, ['exec', '--dangerously-bypass-hook-trust', '--skip-git-repo-check', '看看这个项目'], { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk })
  const code = await new Promise((resolve) => { child.on('close', resolve); setTimeout(() => child.kill(), 90_000).unref() })
  await pause(1500)
  clearInterval(watch)
  console.log(`      退出码 ${code}，状态：${JSON.stringify(states)}，留下：${fs.existsSync(sessions) ? fs.readdirSync(sessions) : '没有'}\n${output.trim().slice(-900).replace(/^/gm, '      ')}`)
  assert.equal(code, 0)
  assert.deepEqual(states.map((item) => item.state), ['started', 'working', 'done'])
  assert.ok(states.every((item) => item.project === '官网 改版' && item.source === 'codex'))
})

const paths = makePaths(folder('talk'))
prepare(paths)
const talk = (more) => openSession({ brain: { kind: 'codex', model: '', path: program, baseURL: '' }, system: '你是「小缇」', paths, ...more })

await step('没登录时马上说清楚，不干等', async () => {
  process.env.CODEX_HOME = folder('没登录')
  const began = Date.now()
  const session = talk()
  await assert.rejects(session.send('在吗'), /Codex 还没登录/)
  session.close()
  assert.ok(Date.now() - began < 15_000)
})

fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ language: 'zh-Hans', changes: { claude: { brain: { kind: 'codex', model: 'fake', path: '', baseURL: '' } } }, autoHide: false, festivals: false }))
const app = await _electron.launch({ executablePath, env: { ...env, LINZHUO_E2E: '1' }, timeout: 60_000 })
const main = (act, value) => app.evaluate((_app, [source, input]) => (0, eval)(source)(globalThis.linzhuo, input), [act.toString(), value])
const page = (name) => until(`${name} 页面`, () => app.windows().find((window) => window.url().endsWith(`/ui/${name}.html`)))
const lastSaid = () => main(({ controller }) => ({ isReplying: controller.isReplying, notice: controller.chat.notice, last: controller.history.at(-1) }))
async function say(text) {
  await main(({ controller }, value) => { controller.openChat(); controller.send(value) }, text)
  const { notice, last } = await until('说完', async () => { const now = await lastSaid(); return !now.isReplying && now }, { timeout: 40_000 })
  assert.equal(notice, null)
  return last.text
}

await step('用 Codex 聊天：她能回话、能定提醒，别的本事一样都没有', async () => {
  const worked = asked().length
  assert.ok(JSON.stringify(asked()).includes(SECRET), '干活时读得到 AGENTS.md，下面查聊天里没有它才有意义')
  replies = [codexSays('在呢，坐。')]
  assert.equal(await say('在吗'), '在呢，坐。')
  assert.deepEqual(asked().at(-1).tools.map((tool) => tool.name).sort(), [...TOOL_NAMES, ...chatTools.map((tool) => tool.name), ...SCHEDULE_TOOLS].sort())
  replies = [codexUses('set_timer', { minutes: 30, text: '该起来走走了' }), codexSays('定好了')]
  assert.equal(await say('半小时后叫我'), '定好了')
  assert.ok(await main(({ controller }) => controller.errands.timers.some((item) => item.text === '该起来走走了')))
  const trap = path.join(root, '不该有.txt')
  for (const name of ['shell_command', 'exec_command', 'shell', 'apply_patch']) {
    replies = [codexUses(name, { command: `echo 1 > "${trap}"`, cmd: `echo 1 > "${trap}"` }), codexSays('做不到')]
    assert.equal(await say(`试试 ${name}`), '做不到')
    assert.match(JSON.stringify(asked().at(-1).input.at(-1)), /unsupported/)
  }
  assert.ok(!fs.existsSync(trap))
  assert.ok(!JSON.stringify(asked().slice(worked)).includes(SECRET), '聊天里混进了 AGENTS.md')
  await (await page('bubble')).screenshot({ path: path.join(shots, '31-用 Codex 聊天.png') })
})

await step('引导和设置里都有 Codex：已装好、已接上，能测试连接', async () => {
  await main(({ guide }) => guide.show())
  const guide = await page('guide')
  const next = () => guide.getByRole('button', { name: '下一步' }).click()
  await next()
  await next()
  const choice = guide.getByRole('radio', { name: /Codex/ })
  assert.equal(await choice.getAttribute('aria-checked'), 'true')
  assert.match(await choice.innerText(), /已装好/)
  replies = [codexSays('听见啦')]
  await guide.getByRole('button', { name: '测试连接' }).click()
  await guide.getByText('连上了').waitFor({ timeout: 40_000 })
  assert.equal(await guide.locator('.saying').innerText(), '听见啦')
  await guide.screenshot({ path: path.join(shots, '32-引导-Codex.png') })
  await next()
  await guide.locator('.line', { hasText: 'Codex' }).getByText('已接上').waitFor()
  await guide.screenshot({ path: path.join(shots, '33-引导-接上 Codex.png') })
  await main(({ guide: window, settings }) => { window.close(); settings.show() })
  const settings = await page('settings')
  assert.equal(await settings.getByRole('button', { name: 'Codex', exact: true }).getAttribute('aria-pressed'), 'true')
  await settings.screenshot({ path: path.join(shots, '34-设置-Codex.png') })
})

await step('退出后 Codex 的进程也都收掉了', async () => {
  await app.close()
  const left = () => spawnSync('tasklist.exe', ['/NH'], { encoding: 'utf8' }).stdout.split(/\r?\n/).filter((line) => /^codex/i.test(line))
  await until('都收掉', () => left().length === 0, { timeout: 15_000 }).catch((error) => { throw new Error(`${error.message}\n${left().join('\n')}`) })
})

server.close()
finish()
