import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseStatus } from '../src/core/work.js'

const plugin = fileURLToPath(new URL('../plugin/', import.meta.url))
const script = path.join(plugin, 'scripts', 'report.ps1')
const onWindows = { skip: process.platform === 'win32' ? false : '只能在 Windows 上跑' }
const event = { session_id: 's-1', cwd: 'C:\\Users\\me\\我的 项目\\', prompt: '绝密内容' }
const tool = (tool_name, more = {}) => ({ session_id: 's-1', cwd: 'C:\\x\\OPC', tool_name, ...more })

function start(home, action, env = {}, source = []) {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, action, ...source], { env: { ...process.env, DESKPET_HOME: home, ...env } })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  const finished = new Promise((resolve) => child.on('close', (code) => resolve({ code, output })))
  return { finish: (input) => { child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input)); return finished } }
}

const report = (home, action, input, env) => start(home, action, env).finish(input)
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-report-'))
const saved = (home) => fs.readFileSync(path.join(home, 'sessions', 's-1.json'), 'utf8')
const state = (home) => JSON.parse(saved(home)).state

test('PowerShell 脚本带 BOM，系统自带的 5.1 才不会读错中文', () => {
  for (const name of ['report.ps1', 'connect.ps1']) assert.deepEqual([...fs.readFileSync(path.join(plugin, 'scripts', name)).subarray(0, 3)], [0xef, 0xbb, 0xbf], name)
})

test('上报：只记文件夹名和状态，不输出、不落盘对话', onWindows, async () => {
  const home = temporary()
  assert.deepEqual(await report(home, 'prompt', event), { code: 0, output: '' })
  const status = parseStatus(saved(home))
  assert.deepEqual([status.state, status.project, status.source], ['working', '我的 项目', 'claude-code'])
  assert.ok(Math.abs(status.updatedAt - Date.now() / 1000) < 20)
  assert.equal(status.turnStartedAt, status.updatedAt)
  assert.ok(!saved(home).includes('绝密'))

  await report(home, 'done', event)
  assert.equal(state(home), 'done')
  assert.equal(JSON.parse(saved(home)).turn_started_at, status.turnStartedAt)
  await report(home, 'ended', event)
  assert.deepEqual(fs.readdirSync(path.join(home, 'sessions')), [])
})

test('上报：Codex 的也认，不认识的来源不记', onWindows, async () => {
  const home = temporary()
  await start(home, 'prompt', {}, ['乱写']).finish(event)
  assert.ok(!fs.existsSync(path.join(home, 'sessions')))
  await start(home, 'waiting', {}, ['codex']).finish(event)
  assert.deepEqual([parseStatus(saved(home)).source, state(home)], ['codex', 'waiting'])
})

test('Codex 插件：版本和 Claude Code 那份一样，提到的动作脚本都认', () => {
  const read = (...parts) => JSON.parse(fs.readFileSync(path.join(plugin, ...parts), 'utf8'))
  const manifest = read('.codex-plugin', 'plugin.json')
  assert.equal(manifest.version, read('.claude-plugin', 'plugin.json').version)
  const commands = Object.values(read(...manifest.hooks.split('/').slice(1)).hooks).flat().flatMap((group) => group.hooks).map((hook) => hook.command)
  assert.equal(commands.length, 7)
  for (const command of commands) assert.match(command, /-File "\$\{PLUGIN_ROOT\}\\scripts\\report\.ps1" (started|prompt|waiting|progress|done|ended) codex$/)
})

test('上报：别的工具跑完不冲掉“等你确认”', onWindows, async () => {
  const home = temporary()
  await report(home, 'prompt', event)
  await report(home, 'waiting', tool('Bash'))
  await report(home, 'progress', tool('Read'))
  assert.equal(state(home), 'waiting')
  await report(home, 'progress', tool('Bash', { agent_id: 'agent-9' }))
  assert.equal(state(home), 'waiting')
  await report(home, 'progress', tool('Bash'))
  assert.equal(state(home), 'working')
})

test('上报：后台晚到的旧事件不盖掉新状态', onWindows, async () => {
  const home = temporary()
  await report(home, 'prompt', event)
  const late = start(home, 'progress')
  await new Promise((resolve) => setTimeout(resolve, 1500))
  await report(home, 'done', event)
  await late.finish(tool('Bash'))
  assert.equal(state(home), 'done')
})

test('上报：坏输入、路径穿越、桌宠自己的聊天都不留文件', onWindows, async () => {
  const home = temporary()
  for (const [action, input, env] of [['prompt', { session_id: '..\\..\\evil', cwd: 'C:\\x' }], ['prompt', 'not json'], ['nonsense', event], ['prompt', event, { DESKPET_CHILD: '1' }], ['progress', event]]) {
    assert.deepEqual(await report(home, action, input, env), { code: 0, output: '' })
  }
  const folder = path.join(home, 'sessions')
  assert.deepEqual(fs.existsSync(folder) ? fs.readdirSync(folder) : [], [])
})
