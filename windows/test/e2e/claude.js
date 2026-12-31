// 用真的 Claude Code 命令行验证插件：装得上，hook 在 Windows 上会跑，状态按顺序变化。
// 模型是本机的假服务，配置写在临时目录，不碰真实的 Claude Code 设置。LINZHUO_PLUGIN=<安装后的 Plugin 目录>
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { claudeSays, claudeUses, fakeServer, runner } from './tools.js'

const plugin = process.env.LINZHUO_PLUGIN
if (!plugin) throw new Error('先用 LINZHUO_PLUGIN 指明插件目录')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-claude-'))
const work = path.join(root, '官网 改版')
fs.mkdirSync(work, { recursive: true })

const reads = claudeUses('Read', { file_path: path.join(work, 'a.txt') })
const server = await fakeServer(({ body }) => {
  const hasTools = body?.tools?.some((tool) => tool.name === 'Read')
  return { stream: hasTools && !JSON.stringify(body.messages).includes('tool_result') ? reads : claudeSays('好的') }
})
fs.writeFileSync(path.join(work, 'a.txt'), 'hello')
const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(root, 'config'), DESKPET_HOME: path.join(root, 'pet'), ANTHROPIC_BASE_URL: server.base, ANTHROPIC_API_KEY: 'sk-ant-test-not-real', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' }
const { step, finish } = runner()

await step('connect.ps1 把插件装进 Claude Code，重复运行也没事', async () => {
  for (const round of [1, 2]) {
    const { status, stdout, stderr } = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(plugin, 'scripts', 'connect.ps1'), 'claude'], { env, encoding: 'utf8', timeout: 90_000 })
    console.log(`${stdout}${stderr}`.trim().replace(/^/gm, `      [${round}] `))
    assert.equal(status, 0)
  }
})

await step('聊一轮：开始 → 在干活 → 跑完 → 关闭，都写到了本机', async () => {
  const folder = path.join(root, 'pet', 'sessions')
  const states = []
  const watch = setInterval(() => {
    for (const name of fs.existsSync(folder) ? fs.readdirSync(folder).filter((item) => item.endsWith('.json')) : []) {
      try {
        const { state, project } = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'))
        if (states.at(-1)?.state !== state) states.push({ state, project })
      } catch { /* 正在改写 */ }
    }
  }, 20)
  const child = spawn('claude', ['-p', '"read a.txt"', '--allowedTools', 'Read'], { cwd: work, env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  const code = await new Promise((resolve) => { child.on('close', resolve); setTimeout(() => child.kill(), 120_000).unref() })
  clearInterval(watch)
  console.log(`      退出码 ${code}，输出：${output.trim().slice(0, 400)}\n      请求 ${server.seen.length} 次，状态：${JSON.stringify(states)}`)
  assert.equal(code, 0)
  assert.deepEqual(states.map((item) => item.state), ['started', 'working', 'done'])
  assert.ok(states.every((item) => item.project === '官网 改版'))
  assert.deepEqual(fs.readdirSync(folder), [])
})

server.close()
finish()
