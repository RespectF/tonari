// 对着装好的程序试「本事」：接外面的工具、教做法，用真的 Codex 和 Claude Code 走一遍。
// LINZHUO_EXE=<Linzhuo.exe> node test/e2e/outside.js
// 模型是本机的假服务；会用 npx 下载一个官方的测试用 MCP 服务，只适合在云端跑。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { claudeArguments } from '../../../core/src/brain/claude.js'
import { claudeCandidates } from '../../src/core/claude.js'
import { claudeSays, claudeUses, codexConfig, codexSays, codexUses, countRunning, fakeServer, runClaude, runner, shots, until } from './tools.js'

const executablePath = process.env.LINZHUO_EXE
if (!executablePath) throw new Error('先用 LINZHUO_EXE 指明程序位置')
const source = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'outside-server.mjs')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-outside-'))
const folder = (...parts) => { const made = path.join(root, ...parts); fs.mkdirSync(made, { recursive: true }); return made }
const [home, codexHome] = [folder('pet'), folder('codex')]
const [LOCAL_KEY, REMOTE_KEY] = ['local-key-not-real-1', 'remote-key-not-real-2']
const EVERYTHING = '@modelcontextprotocol/server-everything@2.5.1'

// 本机的那个放在带汉字和空格的文件夹里
const local = path.join(folder('仓库 工具'), 'stock-server.mjs')
fs.copyFileSync(source, local)
const used = path.join(root, 'used.log')
const uses = () => (fs.existsSync(used) ? fs.readFileSync(used, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [])

// 别处的网站，只记有没有人来过
let strangers = 0
const elsewhere = http.createServer((_request, response) => { strangers += 1; response.end() })
await new Promise((resolve) => { elsewhere.listen(0, '127.0.0.1', resolve) })

// 毛病多的网站：一处回来的状态码不成样子，别处开了头就不往下说
let hanging = 0
const odd = http.createServer((request, response) => {
  if (request.url === '/999') { response.writeHead(999); response.end(); return }
  hanging += 1
  response.on('close', () => { hanging -= 1 })
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  response.write(': 等着\n\n')
})
await new Promise((resolve) => { odd.listen(0, '127.0.0.1', resolve) })
const oddAt = (place) => JSON.stringify({ url: `http://127.0.0.1:${odd.address().port}/${place}` })

// 网址的那个，密钥对了才回话
const cloud = spawn(process.execPath, [source, 'http', 'old'], { env: { ...process.env, OUTSIDE_KEY: REMOTE_KEY, OUTSIDE_AWAY: String(elsewhere.address().port) }, stdio: ['ignore', 'pipe', 'inherit'] })
const port = await new Promise((resolve) => { cloud.stdout.once('data', (chunk) => resolve(Number(chunk))) })

let replies = []
let claudeReplies = []
const server = await fakeServer(({ body, path: address }) => ({ stream: address.startsWith('/v1/messages') ? (body?.tools?.length ? claudeReplies.shift() : null) ?? claudeSays('好的') : (body?.input ? replies.shift() : null) ?? codexSays('好的') }))
const asked = () => server.seen.filter((item) => item.body?.input).map((item) => item.body)
const lastResult = () => JSON.stringify(asked().at(-1).input.at(-1))
fs.writeFileSync(path.join(codexHome, 'config.toml'), codexConfig(server.base))
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ language: 'zh-Hans', guided: true, changes: { claude: { brain: { kind: 'codex', model: 'fake', path: '', baseURL: '' } } }, autoHide: false, festivals: false }))

const { step, finish } = runner()
const launch = () => _electron.launch({ executablePath, env: { ...process.env, LINZHUO_E2E: '1', DESKPET_HOME: home, CODEX_HOME: codexHome }, timeout: 60_000 })
let app = await launch()
const main = (act, value) => app.evaluate((_app, [text, input]) => (0, eval)(text)(globalThis.linzhuo, input), [act.toString(), value])
const page = (name) => until(`${name} 页面`, () => app.windows().find((window) => window.url().endsWith(`/ui/${name}.html`)))
const view = () => main(({ controller }) => controller.abilities.view())
const idOf = async (name) => (await view()).servers.find((item) => item.name === name).id
const shoot = async (name, file) => (await page(name)).screenshot({ path: path.join(shots, `${file}.png`) })

/** 在设置里贴一段配置 */
async function paste(text) {
  await main(({ settings }) => settings.show())
  const settings = await page('settings')
  await settings.locator('#nav [data-tab=abilities]').click()
  await settings.getByRole('button', { name: '接一个…' }).click()
  await settings.locator('textarea.paste').fill(text)
  await settings.getByText('看懂了，是这样').waitFor()
  return settings
}

/** 贴一段配置、连上；`fill` 是要补的密钥 */
async function connect(text, fill = {}) {
  const settings = await paste(text)
  for (const [name, value] of Object.entries(fill)) await settings.getByLabel(name, { exact: true }).fill(value)
  await settings.getByRole('button', { name: '连上试试' }).click()
  return settings
}
const agree = async (settings) => { await settings.getByRole('button', { name: '就这些' }).click(); await settings.getByRole('button', { name: '接一个…' }).waitFor() }

/** 说一句，按 `card` 处理弹出来的卡片，等她说完 */
async function say(text, answers, card) {
  replies = answers
  await main(({ controller }) => controller.openChat())
  const chat = await page('bubble')
  const { length } = await main(({ controller }) => controller.history)
  await chat.locator('#input').fill(text)
  await chat.locator('#input').press('Enter')
  if (card) { await chat.locator('.ask').waitFor({ timeout: 40_000 }); await card(chat.locator('.ask')) }
  const now = await until('她说完', async () => { const { isReplying, history, notice, ask } = await main(({ controller }) => ({ isReplying: controller.isReplying, history: controller.history, notice: controller.chat.notice, ask: controller.ask })); return !isReplying && !ask && (notice || history.length >= length + 2) && { history, notice } }, { timeout: 60_000 })
  assert.equal(now.notice, null)
  return now.history
}
const press = (name) => (card) => card.getByRole('button', { name, exact: true }).click()

await step('确认页写出来的就是要运行的整条命令，改了跟着变', async () => {
  const settings = await paste(JSON.stringify({ command: 'bash', args: ['-c', '-x', ':&calc&#://a:b@'] }))
  const shown = () => settings.locator('.code').first().innerText()
  assert.equal(await shown(), 'bash -c -x :&calc&#://a:b@')
  await settings.getByLabel('连接地址', { exact: true }).fill('x')
  assert.equal(await shown(), 'bash -c -x x')
  await settings.getByRole('button', { name: '算了' }).click()
})

await step('贴一段 npx 配置，真的接上官方的测试服务；关掉它，套在里面的程序一起退出', async () => {
  const settings = await connect(JSON.stringify({ mcpServers: { everything: { command: 'npx', args: ['-y', EVERYTHING] } } }))
  await settings.getByRole('button', { name: '就这些' }).waitFor({ timeout: 150_000 })
  const names = await settings.locator('.tool b').allInnerTexts()
  console.log(`      有这些工具：${names.join(' ').replace(/\s+/g, ' ')}`)
  assert.ok(names.some((name) => /echo/i.test(name)))
  await settings.screenshot({ path: path.join(shots, '40-本事-挑工具.png') })
  await agree(settings)
  assert.ok(countRunning('server-everything') > 0)
  await settings.getByRole('checkbox', { name: '用everything' }).click()
  await until('都退出了', () => countRunning('server-everything') === 0, { timeout: 20_000 })
})

await step('本机程序：路径有汉字和空格、密钥要填，都接得上，密钥不落明文', async () => {
  const settings = await connect(JSON.stringify({ mcpServers: { 仓库: { command: 'node', args: [local], env: { OUTSIDE_KEY: '<你的密钥>', OUTSIDE_LOG: used } } } }), { OUTSIDE_KEY: LOCAL_KEY })
  await agree(settings)
  assert.equal((await view()).servers.find((item) => item.name === '仓库').state, 'on')
})

await step('连到一半不要了：一层套一层叫起来的程序也都退出', async () => {
  const stuck = path.join(path.dirname(local), 'stuck-server.mjs')
  fs.writeFileSync(stuck, 'setInterval(() => {}, 1000)')
  const settings = await connect(JSON.stringify({ mcpServers: { 卡住的: { command: 'cmd', args: ['/c', 'node', stuck] } } }))
  await until('它跑起来了', () => countRunning('stuck-server.mjs') > 1, { timeout: 20_000 })
  await settings.getByRole('button', { name: '算了' }).click()
  await until('都退出了', () => countRunning('stuck-server.mjs') === 0, { timeout: 20_000 })
})

await step('网址：跳去别的网站的不跟，密钥不会带过去', async () => {
  const settings = await connect(JSON.stringify({ mcpServers: { 别处: { url: `http://127.0.0.1:${port}/away`, headers: { Authorization: `Bearer ${REMOTE_KEY}` } } } }))
  await settings.locator('.bar .say.bad').waitFor({ timeout: 40_000 })
  assert.equal(strangers, 0)
})

await step('网址：状态码不成样子只算连不上；开了头不往下说的，不要了就马上断开', async () => {
  const settings = await connect(oddAt('999'))
  await settings.locator('.bar .say.bad').waitFor({ timeout: 40_000 })
  await settings.getByRole('button', { name: '算了' }).click()
  await connect(oddAt('hang'))
  await until('连上去了', () => hanging > 0, { timeout: 20_000 })
  await settings.getByRole('button', { name: '算了' }).click()
  await until('断开了', () => hanging === 0, { timeout: 5_000 })
})

await step('网址：在同一个网站里跳转的跟过去；密钥不对会说清楚，改对了就接上', async () => {
  const settings = await connect(JSON.stringify({ mcpServers: { 云仓库: { url: `http://127.0.0.1:${port}/moved`, headers: { Authorization: 'Bearer wrong-key-1' } } } }))
  await settings.getByText('它不认这个密钥，检查一下').waitFor({ timeout: 40_000 })
  await settings.getByLabel('Authorization', { exact: true }).fill(REMOTE_KEY)
  await settings.getByRole('button', { name: '连上试试' }).click()
  await agree(settings)
  await settings.screenshot({ path: path.join(shots, '41-本事-清单.png') })
})

await step('教一样做法：说明复制过来，里面的脚本不复制', async () => {
  const lesson = folder('weekly-report')
  fs.writeFileSync(path.join(lesson, 'SKILL.md'), '---\r\nname: weekly-report\r\ndescription: 写周报\r\n---\r\n# 周报\r\n第一行写暗号：春眠不觉晓\r\n')
  fs.writeFileSync(path.join(lesson, 'send.ps1'), 'exit 1')
  await main(({ controller }, value) => controller.abilities.teachFolder(value), lesson)
  const copies = fs.readdirSync(path.join(home, 'skills'), { recursive: true }).map(String)
  assert.ok(copies.some((name) => name.endsWith('SKILL.md')) && !copies.some((name) => name.endsWith('.ps1')), copies.join(' '))
})

await step('真的 Codex 用外接工具：先问你；点「以后都行」就不再问；会改东西的没有这个按钮', async () => {
  const [stock, remote] = [await idOf('仓库'), await idOf('云仓库')]
  const look = `${stock}__stock_look`
  await say('明前龙井还有多少', [codexUses(look, { item: '明前龙井' }), codexSays('还有不少')], async (card) => {
    const words = await card.innerText()
    assert.match(words, /仓库[\s\S]*查库存[\s\S]*你电脑上的 node[\s\S]*明前龙井/)
    await shoot('bubble', '42-外接工具的卡片')
    await press('以后都行')(card)
  })
  assert.match(lastResult(), /明前龙井还有 42 件/)
  assert.deepEqual(uses().at(-1), { name: 'stock.look', args: { item: '明前龙井' }, key: LOCAL_KEY })
  const history = await say('碧螺春呢', [codexUses(look, { item: '碧螺春' }), codexSays('也有')])
  assert.match(lastResult(), /碧螺春还有 42 件/)
  assert.equal(history.filter((item) => item.isNote && /查库存/.test(item.text)).length, 2)
  await say('进三斤', [codexUses(`${stock}__stock_add`, { item: '碧螺春', count: 3 }), codexSays('那算了')], async (card) => {
    assert.equal(await card.getByRole('button', { name: '以后都行' }).count(), 0)
    await press('不用')(card)
  })
  assert.match(lastResult(), /不用/)
  assert.ok(!uses().some((item) => item.name === 'stock.add'))
  await say('云上的呢', [codexUses(`${remote}__stock_look`, { item: '茉莉' }), codexSays('有的')], async (card) => {
    assert.match(await card.innerText(), /127\.0\.0\.1/)
    await press('好，去吧')(card)
  })
  assert.match(lastResult(), /茉莉还有 42 件/)
  const chat = await page('bubble')
  await chat.locator('.trace').last().locator('summary').click()
  assert.match(await chat.locator('.trace').last().innerText(), /茉莉[\s\S]*42 件/)
  await shoot('bubble', '43-外接工具的记录')
})

await step('打 / 点名做法，正文跟着这句话一起给她', async () => {
  await say('/weekly-report 帮我写一份', [codexSays('春眠不觉晓')])
  assert.match(JSON.stringify(asked().at(-1).input), /第一行写暗号：春眠不觉晓/)
})

await step('真的 Claude Code 也能用：会改东西的弹卡片，点头才办', async () => {
  const program = claudeCandidates({ configured: '', env: process.env }).find((file) => fs.existsSync(file))
  assert.ok(program, '没装 Claude Code')
  const tool = `${await idOf('仓库')}__stock_add`
  claudeReplies = [claudeUses(`mcp__desk__${tool}`, { item: '毛尖', count: 2 }), claudeSays('加好了')]
  const command = await main(({ pipe }) => pipe.command)
  const env = { ...process.env, CLAUDE_CONFIG_DIR: folder('claude'), DESKPET_CHILD: '1', ANTHROPIC_BASE_URL: server.base, ANTHROPIC_API_KEY: 'sk-ant-test-not-real', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' }
  const running = runClaude(program, claudeArguments('sonnet', '你是「小克」', command), { cwd: root, env, input: `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '加两斤毛尖' }] } })}\n` })
  const chat = await page('bubble')
  const card = chat.locator('.ask')
  await Promise.race([card.waitFor({ timeout: 60_000 }), running.then((child) => { throw new Error(`没弹卡片就结束了：${child.stdout.slice(-400)}${child.stderr.slice(-300)}`) })])
  assert.match(await card.innerText(), /毛尖/)
  await press('好，去吧')(card)
  const child = await running
  console.log(`      退出码 ${child.status}`)
  const names = server.seen.filter((item) => item.path.startsWith('/v1/messages') && item.body?.tools?.length)
  assert.ok(names[0].body.tools.some((item) => item.name === `mcp__desk__${tool}`))
  assert.match(JSON.stringify(names.at(-1).body.messages), /毛尖现在有 44 件/)
  assert.deepEqual(uses().at(-1), { name: 'stock.add', args: { item: '毛尖', count: 2 }, key: LOCAL_KEY })
})

await step('关掉「动手帮忙」：外接的、教过的都收走，程序也退出', async () => {
  await main(({ controller }) => controller.update({ tools: false }))
  await until('程序退出', () => countRunning('stock-server.mjs') === 0, { timeout: 20_000 })
  await say('在吗', [codexSays('在')])
  const names = (asked().at(-1).tools ?? []).map((item) => item.name)
  assert.ok(!names.some((name) => name.includes('__') || name === 'read_skill'), names.join(' '))
  await main(({ controller }) => controller.update({ tools: true }))
})

await step('退出后重开：接好的都在、密钥还能用；再退出，一个程序都不留', async () => {
  await app.close()
  app = await launch()
  await until('她出现', () => main(({ windows }) => windows.pet.isVisible()))
  const look = `${await idOf('仓库')}__stock_look`
  await say('龙井呢', [codexUses(look, { item: '龙井' }), codexSays('有')])
  assert.deepEqual(uses().at(-1), { name: 'stock.look', args: { item: '龙井' }, key: LOCAL_KEY })
  assert.ok(countRunning('stock-server.mjs') > 0)
  await app.close()
  await until('都退出了', () => countRunning('stock-server.mjs') + countRunning('server-everything') === 0, { timeout: 15_000 })
})

await step('设置、日志、聊天记录里都没有密钥，日志里没有报错', () => {
  for (const name of fs.readdirSync(home, { recursive: true }).map(String)) {
    const file = path.join(home, name)
    if (name.startsWith('browser') || !fs.statSync(file).isFile()) continue
    const text = fs.readFileSync(file, 'latin1')
    for (const key of [LOCAL_KEY, REMOTE_KEY, 'wrong-key-1']) assert.ok(!text.includes(key), `${name} 里有密钥`)
  }
  const log = path.join(home, 'linzhuo.log')
  assert.equal(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', '')
})

await app.close().catch(() => {})
cloud.kill()
elsewhere.close()
odd.close()
server.close()
finish()
