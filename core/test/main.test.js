import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import http from 'node:http'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { connect } from '../src/wire.js'
import { eventually, temporary } from './helpers.js'

const main = fileURLToPath(new URL('../src/main.js', import.meta.url))

const leftovers = []
// 测试出错时也要收尾，不然留下的进程会把整套测试拖住
afterEach(() => { for (const close of leftovers.splice(0)) close() })

/** 开一个真的核心进程，这边扮成桌宠 */
function open(methods = {}) {
  const child = spawn(process.execPath, [main], { stdio: ['pipe', 'pipe', 'inherit'] })
  leftovers.push(() => child.kill('SIGKILL'))
  child.stdin.on('error', () => {})
  const { ask } = connect({ input: child.stdout, output: child.stdin, methods: { changed: () => {}, ...methods }, log: () => {} })
  return { child, ask }
}

test('打招呼时报上协议版本、进程号和聊天能用的工具', async () => {
  const { child, ask } = open()
  const hello = await ask('hello', { folder: temporary(), perDay: 10 })
  assert.deepEqual([hello.protocol, hello.pid, hello.tools.map((tool) => tool.name)], [4, child.pid, ['start_task', 'check_tasks', 'stop_task', 'set_schedule', 'list_schedules', 'stop_schedule', 'get_weather', 'work_log']])
  assert.match(hello.node, /^v\d+/)
  child.stdin.end()
  assert.deepEqual(await once(child, 'exit'), [0, null])
})

test('心跳报上开了多久、占多少内存', async () => {
  const { child, ask } = open()
  const result = await ask('ping')
  assert.ok(result.seconds >= 0 && result.memory > 1_000_000)
  child.kill()
  await once(child, 'exit')
})

test('桌宠没了，它也跟着退出', async () => {
  const { child, ask } = open()
  await ask('hello', { folder: temporary(), perDay: 10 })
  // 桌宠被强行结束时，两头的管道会同时断掉
  child.stdin.destroy()
  child.stdout.destroy()
  const [code] = await once(child, 'exit')
  assert.equal(code, 0)
})

async function listen(server) {
  leftovers.push(() => { server.close(); server.closeAllConnections() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
}

/** 假的模型接口：`script(聊天记录)` 返回要说的话，或者 `{ name, args }` 要用的工具 */
async function fakeModel(script) {
  const server = http.createServer(async (request, response) => {
    const { messages } = JSON.parse(Buffer.concat(await request.toArray()).toString('utf8'))
    const next = script(messages)
    const delta = typeof next === 'string' ? { content: next } : { tool_calls: [{ index: 0, id: `c${messages.length}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] }
    response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } })}\n\ndata: [DONE]\n\n`)
  })
  await listen(server)
  return { baseURL: `http://127.0.0.1:${server.address().port}/v1` }
}

test('真的进程、真的接口：等点头时被强行结束，重新打开点了头就办完，只写一次', async () => {
  const model = await fakeModel((messages) => {
    const said = JSON.stringify(messages)
    if (!said.includes('三份材料')) return { name: 'find_files', args: { name: '材料' } }
    return said.includes('写好了') ? '写好了，放在备忘录里' : { name: 'add_note', args: { title: '小结', content: '三点' } }
  })
  const [folder, written, reports, spent] = [temporary(), [], [], []]
  let tasks = []
  const methods = {
    prepare: () => ({ brain: { kind: 'api', model: 'fake', baseURL: model.baseURL }, key: null, person: { identity: '你是「小克」。' }, definitions: ['find_files', 'add_note'].map((name) => ({ name, description: name, inputSchema: { type: 'object' } })) }),
    look: ({ name, args }) => ({ question: name === 'add_note' ? { title: '写进备忘录', detail: args.content } : null, activity: name }),
    run: ({ name, args }) => { if (name === 'add_note') { written.push(args); return { text: '写好了' } } return { text: '三份材料' } },
    report: (result) => { reports.push(result) }, changed: (now) => { tasks = now.tasks }, used: (used) => { spent.push(used) },
  }
  const first = open(methods)
  await first.ask('hello', { folder, perDay: 10 })
  assert.equal((await first.ask('use', { name: 'start_task', args: { title: '小结', brief: '找到材料，总结成三点' } })).isError, false)
  await eventually(() => tasks[0]?.ask, '卡片')
  first.child.kill('SIGKILL')
  await once(first.child, 'exit')
  tasks = []
  const second = open(methods)
  await second.ask('hello', { folder, perDay: 10 })
  await eventually(() => tasks[0]?.ask, '重开后的卡片')
  await second.ask('answer', { id: tasks[0].id, call: tasks[0].ask.id, answer: 'allowed' })
  await eventually(() => reports.length, '结果')
  assert.deepEqual([written, reports[0].isDone, reports[0].text], [[{ title: '小结', content: '三点' }], true, '写好了，放在备忘录里'])
  assert.deepEqual(spent.at(-1), { service: new URL(model.baseURL).host, model: 'fake', input: 7, output: 2, cached: 0 })
  second.child.stdin.end()
  await once(second.child, 'exit')
})

test('每次办事前照着电脑上现在的代理走；代理关了就直接连', async () => {
  const model = await fakeModel(() => '办好了')
  const asked = []
  const proxy = http.createServer()
  proxy.on('connect', (request, socket) => { asked.push(request.url); socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n') })
  await listen(proxy)
  const reports = []
  const here = `http://127.0.0.1:${proxy.address().port}`
  let setting = { baseURL: 'https://only-by-proxy.test/v1', proxy: { HTTP_PROXY: here, HTTPS_PROXY: here, NO_PROXY: 'localhost' } }
  const { child, ask } = open({
    prepare: () => ({ brain: { kind: 'api', model: 'fake', baseURL: setting.baseURL }, key: 'k', person: { identity: '你是「小克」。' }, definitions: [], proxy: setting.proxy }),
    report: (result) => { reports.push(result) },
  })
  const order = { name: 'start_task', args: { title: '问一句', brief: '问一句' } }
  await ask('hello', { folder: temporary(), perDay: 10 })
  await ask('use', order)
  await eventually(() => asked.length, '代理收到请求')
  setting = { baseURL: model.baseURL, proxy: {} }
  await ask('use', order)
  await eventually(() => reports.length, '直接连的结果')
  assert.deepEqual([asked, reports[0].isDone], [['only-by-proxy.test:443'], true])
  child.stdin.end()
  await once(child, 'exit')
})
