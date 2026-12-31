import assert from 'node:assert/strict'
import { test } from 'node:test'
import { childEnvironment } from '../src/core/claude.js'
import { CodexTalk } from '../../core/src/brain/codex.js'
import { codexCandidates } from '../src/core/codex.js'
import { sheetWith } from '../src/core/config.js'
import { TOOL_NAMES, toolDefinitions } from '../src/core/tools.js'
import { settled } from '../src/core/work.js'

const read = (talk, message) => talk.reading(typeof message === 'string' ? message : JSON.stringify(message))
const sent = (step) => step.lines.map((line) => JSON.parse(line))
const isRefused = (step) => Boolean(step.refused) && step.lines.length === 0
const SAFE = { id: 3, result: { thread: { id: 't1', environments: [] }, approvalPolicy: 'never', sandbox: { type: 'readOnly', networkAccess: false } } }
const NO_TOOLS = { id: 4, result: { data: [{ name: 'computer-use', tools: {} }, { name: 'mono', tools: {} }], nextCursor: null } }

/** 走到核实那一步 */
function begin({ model = '', tools = toolDefinitions } = {}) {
  const talk = new CodexTalk({ model, system: '人设', folder: 'C:\\empty', tools })
  assert.deepEqual(talk.opening().map((line) => JSON.parse(line).method), ['initialize', 'initialized', 'account/read', 'config/read', 'model/list'])
  assert.deepEqual(talk.asking('你好'), [], '核实完之前一个字都不发')
  assert.deepEqual(sent(read(talk, { id: 1, result: { config: { mcp_servers: { mono: {}, 'computer-use': {} } } } })), [])
  return { talk, start: read(talk, { id: 2, result: { data: [{ id: 'big' }, { id: 'luna', isDefault: true }] } }) }
}

function ready() {
  const { talk } = begin()
  read(talk, SAFE)
  read(talk, NO_TOOLS)
  return talk
}

test('Codex：开聊前先把别的本事都关掉', () => {
  const { method, params } = sent(begin().start)[0]
  assert.equal(method, 'thread/start')
  assert.deepEqual([params.model, params.sandbox, params.approvalPolicy, params.ephemeral, params.environments, params.baseInstructions], ['luna', 'read-only', 'never', true, [], '人设'])
  assert.deepEqual(params.config.mcp_servers, { mono: { enabled: false }, 'computer-use': { enabled: false } })
  assert.ok(params.config.features.shell_tool === false && params.config.features.plugins === false && params.config.web_search === 'disabled')
  assert.deepEqual(params.dynamicTools.map((tool) => tool.name), TOOL_NAMES)
  assert.equal(sent(begin({ model: 'mine' }).start)[0].params.model, 'mine')
  assert.deepEqual(sent(begin({ tools: [] }).start)[0].params.dynamicTools, [])
})

test('Codex：核实干净了才把攒着的话发出去', () => {
  const { talk } = begin()
  assert.equal(sent(read(talk, SAFE))[0].method, 'mcpServerStatus/list')
  const [turn] = sent(read(talk, NO_TOOLS))
  assert.deepEqual([turn.method, turn.params.threadId, turn.params.input], ['turn/start', 't1', [{ type: 'text', text: '你好' }]])
  const [next] = talk.asking('看', 'QUJD').map((line) => JSON.parse(line))
  assert.deepEqual(next.params.input.map((part) => part.type), ['image', 'text'])
  assert.notEqual(next.id, turn.id)
})

test('Codex：能动电脑、能联网、说不清的，一律不聊', () => {
  const { thread, approvalPolicy, sandbox } = SAFE.result
  const unsafe = [
    { thread: { id: 't1', environments: [{ id: 'local' }] }, approvalPolicy, sandbox }, { thread: { id: 't1' }, approvalPolicy, sandbox },
    { thread, approvalPolicy: 'on-request', sandbox }, { thread, approvalPolicy, sandbox: { type: 'workspaceWrite' } }, { thread, approvalPolicy, sandbox: { type: 'readOnly', networkAccess: true } },
  ]
  for (const result of unsafe) assert.ok(isRefused(read(begin().talk, { id: 3, result })), JSON.stringify(result))
  for (const result of [{ data: [{ name: 'x' }] }, { data: [{ name: 'x', tools: { click: {} } }] }, { data: [], nextCursor: 'more' }, {}]) {
    const { talk } = begin()
    read(talk, SAFE)
    assert.ok(isRefused(read(talk, { id: 4, result })), JSON.stringify(result))
  }
})

test('Codex：聊着聊着冒出别的本事，马上停', () => {
  assert.ok(isRefused(read(ready(), { method: 'mcpServer/startupStatus/updated', params: { name: 'x', status: 'starting' } })))
  for (const type of ['commandExecution', 'collabAgentToolCall', '以后新出的', undefined]) assert.ok(isRefused(read(ready(), { method: 'item/started', params: { item: { type } } })), String(type))
  assert.ok(!read(ready(), { method: 'item/started', params: { item: { type: 'reasoning' } } }).refused)
})

test('Codex：逐字收到回复，只认我们的工具，别的申请一律回绝', () => {
  const talk = ready()
  const { call } = read(talk, { method: 'item/tool/call', id: 7, params: { tool: 'set_timer', arguments: { minutes: 5 } } })
  assert.deepEqual(call, { id: 7, name: 'set_timer', values: { minutes: 5 } })
  assert.deepEqual(JSON.parse(talk.toolReply(call, { text: '好', isError: false })), { id: 7, result: { success: true, contentItems: [{ type: 'inputText', text: '好' }] } })
  assert.ok(sent(read(talk, { method: 'item/commandExecution/requestApproval', id: 8, params: {} }))[0].error)
  assert.deepEqual(read(talk, { method: 'item/started', params: { item: { type: 'agentMessage' } } }).event, { began: true })
  assert.deepEqual(read(talk, { method: 'item/agentMessage/delta', params: { delta: '好' } }).event, { delta: '好' })
  read(talk, { method: 'item/completed', params: { item: { type: 'agentMessage', text: '好的' } } })
  assert.deepEqual(read(talk, { method: 'turn/completed', params: { turn: { status: 'completed' } } }).event, { finished: '好的' })
  assert.deepEqual(read(talk, '乱码'), { lines: [] })
})

test('Codex：没登录、没模型、出错，都说清楚', () => {
  const { talk } = begin()
  assert.match(read(talk, { id: 5, result: { account: null, requiresOpenaiAuth: true } }).refused, /Codex 还没登录/)
  for (const result of [{ account: null, requiresOpenaiAuth: false }, { account: { type: 'chatgpt' }, requiresOpenaiAuth: true }]) assert.ok(!read(begin().talk, { id: 5, result }).refused)
  assert.ok(!read(begin().talk, { id: 5, error: { message: '旧版没有这个' } }).refused, '问不出来就照常往下走')
  assert.match(read(begin().talk, { id: 3, error: { message: 'no login' } }).refused, /Codex 没接上：no login/)
  assert.deepEqual(read(ready(), { method: 'turn/completed', params: { turn: { status: 'failed', error: { message: 'limit' } } } }).event, { error: 'Codex：limit' })
  const empty = new CodexTalk({ model: '', system: '', folder: '' })
  read(empty, { id: 1, result: {} })
  assert.match(read(empty, { id: 2, result: { data: [] } }).refused, /没有可用的模型/)
})

test('找 codex：只认能直接运行的 exe，商店里那份别的程序跑不了', () => {
  const env = { LOCALAPPDATA: 'C:\\L', APPDATA: 'C:\\R', Path: 'D:\\tools;C:\\L\\Microsoft\\WindowsApps;"E:\\带 引号"' }
  const found = codexCandidates({ configured: '', env, builds: ['new', 'old'] })
  assert.deepEqual(found.slice(0, 3), ['C:\\L\\Programs\\OpenAI\\Codex\\bin\\codex.exe', 'C:\\L\\OpenAI\\Codex\\bin\\new\\codex.exe', 'C:\\L\\OpenAI\\Codex\\bin\\old\\codex.exe'])
  assert.ok(found.includes('C:\\R\\npm\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe'))
  assert.ok(found.includes('D:\\tools\\codex.exe') && found.includes('E:\\带 引号\\codex.exe') && !found.some((file) => file.includes('WindowsApps')) && found.every((file) => file.endsWith('.exe')))
  assert.deepEqual(codexCandidates({ configured: ' "F:\\c.exe" ', env }), ['F:\\c.exe'])
  const beside = codexCandidates({ configured: 'F:\\npm\\codex.cmd', env })
  assert.ok(beside.length && beside.every((file) => file.startsWith('F:\\npm\\node_modules\\@openai\\') && file.endsWith('.exe')), '填了 npm 的 .cmd，就找它旁边真正的程序')
  assert.equal(childEnvironment({ CODEX_HOME: 'x', OPENAI_API_KEY: '不能带' }, 'p').OPENAI_API_KEY, undefined)
  assert.equal(childEnvironment({ CODEX_HOME: 'x' }, 'p').CODEX_HOME, 'x')
})

test('角色预设用 Codex 的，Windows 上也用 Codex', () => {
  assert.deepEqual(sheetWith({ name: '小缇', brain: { kind: 'codex' } }).brain, { kind: 'codex', model: '', path: '', baseURL: '' })
})

test('Codex 先报等确认、几秒内自己放行的，不打扰你', () => {
  const ask = { state: 'waiting', source: 'codex', updatedAt: 100 }
  assert.equal(settled(ask, 102).state, 'working')
  assert.equal(settled(ask, 103).state, 'waiting')
  assert.equal(settled({ ...ask, source: 'claude-code' }, 100).state, 'waiting')
})
