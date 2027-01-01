import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const shots = path.join(here, '..', '..', 'dist', 'shots')
fs.mkdirSync(shots, { recursive: true })

const powershell = (script, ...values) => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, script), ...values], { stdio: ['ignore', 'inherit', 'inherit'], timeout: 60_000 })
export const mouse = (...steps) => powershell('mouse.ps1', JSON.stringify(steps))
export const screenshot = (name) => powershell('screen.ps1', path.join(shots, `${name}.png`))
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function until(what, check, { timeout = 15_000 } = {}) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    last = await check()
    if (last) return last
    await pause(100)
  }
  throw new Error(`等不到：${what}（最后得到 ${JSON.stringify(last)}）`)
}

const FLOATING = ['pet', 'bubble', 'note', 'menu', 'festival']
/** 开着的浮窗四个角都要是透明的，不然圆角外面会露出一块底色。返回这次看了哪几个 */
export async function checkClear(app, ...expected) {
  const corners = await app.evaluate(async ({ BrowserWindow }, names) => {
    const shown = BrowserWindow.getAllWindows().map((window) => ({ window, name: names.find((name) => window.webContents.getURL().endsWith(`/ui/${name}.html`)) })).filter(({ window, name }) => name && window.isVisible())
    return Promise.all(shown.map(async ({ window, name }) => {
      const image = await window.webContents.capturePage()
      const [{ width, height }, pixels] = [image.getSize(), image.toBitmap()]
      return { name, alphas: [0, width - 1, (height - 1) * width, width * height - 1].map((index) => pixels[index * 4 + 3]) }
    }))
  }, FLOATING)
  for (const name of expected) assert.ok(corners.some((item) => item.name === name), `${name} 没开着：${JSON.stringify(corners)}`)
  assert.deepEqual(corners.filter(({ alphas }) => alphas.some((alpha) => alpha !== 0)), [], '四角不透明')
}

/** 逐步执行并记录；一步失败不影响看后面的，最后统一算账 */
export function runner() {
  const failures = []
  return {
    async step(name, work) {
      const began = Date.now()
      try { await work(); console.log(`通过  ${name}（${Date.now() - began} 毫秒）`) } catch (error) {
        failures.push(name)
        console.log(`失败  ${name}：${error.stack}`)
        try { screenshot(`失败-${failures.length}`) } catch { /* 截不到就算了 */ }
      }
    },
    finish() {
      console.log(failures.length ? `\n${failures.length} 步没过：${failures.join('、')}` : '\n全部通过')
      process.exitCode = failures.length ? 1 : 0
    },
  }
}

async function readBody(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

/** 只在本机的假服务；`reply(收到的请求)` 返回要流式吐出的文本，一次两个字节地发，顺便检查汉字不会被切坏 */
export async function fakeServer(reply) {
  const seen = []
  const server = http.createServer(async (request, response) => {
    const body = await readBody(request)
    const entry = { path: request.url, headers: request.headers, body: body ? JSON.parse(body) : null }
    seen.push(entry)
    if (request.url.endsWith('/models')) { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ data: [{ id: 'fake-small' }, { id: 'fake-large' }] })); return }
    const { status = 200, stream, slow = false } = reply(entry)
    response.writeHead(status, { 'content-type': 'text/event-stream' })
    const bytes = Buffer.from(stream)
    for (let at = 0; at < bytes.length; at += slow ? 40 : 4096) {
      if (response.destroyed) return
      response.write(bytes.subarray(at, at + (slow ? 40 : 4096)))
      if (slow) await pause(60)
    }
    response.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { seen, base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}

export const openAIStream = (text) => [...text].map((word) => `data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\n`).join('') + `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 1000 } } })}\n\ndata: [DONE]\n\n`
/** 让假模型请求一个工具 */
export const openAIUse = (name, args) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${name}`, function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\ndata: [DONE]\n\n`

const sse = (events) => events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
function claudeMessage(block, delta, stop_reason) {
  return sse([
    { type: 'message_start', message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: block }, { type: 'content_block_delta', index: 0, delta }, { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } }, { type: 'message_stop' },
  ])
}
/** 假 Claude 接口的两种回复：说一句话、请求一个工具 */
export const claudeSays = (text) => claudeMessage({ type: 'text', text: '' }, { type: 'text_delta', text }, 'end_turn')
export const claudeUses = (name, input) => claudeMessage({ type: 'tool_use', id: 'toolu_test', name, input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(input) }, 'tool_use')

/** 假 Codex 模型的两种回复，走 Responses 接口 */
function codexMessage(item, deltas = []) {
  const usage = { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 }
  return sse([
    { type: 'response.created', response: { id: 'resp_test' } }, { type: 'response.output_item.added', output_index: 0, item: item.type === 'message' ? { ...item, content: [] } : item },
    ...deltas.map((delta) => ({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta })),
    { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response: { id: 'resp_test', usage } },
  ])
}
export const codexSays = (text) => codexMessage({ type: 'message', role: 'assistant', id: 'msg_test', content: [{ type: 'output_text', text }] }, [...text])
export const codexUses = (name, args) => codexMessage({ type: 'function_call', id: 'fc_test', call_id: 'call_test', name, arguments: JSON.stringify(args) })
/** 写一份指向假服务的 Codex 设置，不碰真的账号 */
export const codexConfig = (base) => `model = "fake"\nmodel_provider = "fake"\n[model_providers.fake]\nname = "fake"\nbase_url = "${base}/v1"\nwire_api = "responses"\n`

/** Claude Code 自己放的占位，说明里写着别调用，调用了也会被拒绝 */
export const PLACEHOLDER = 'DeferredToolPlaceholder'
/** 不能同步等：假接口就在这个进程里，一等就把它也堵住了 */
export function runClaude(program, values, { input, ...options }) {
  return new Promise((resolve) => {
    const child = spawn(program, values, { ...options, timeout: 90_000 })
    const said = { stdout: '', stderr: '' }
    for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', (text) => { said[name] += text })
    child.on('error', (error) => resolve({ ...said, status: null, stderr: error.message }))
    child.on('close', (status) => resolve({ ...said, status }))
    child.stdin.end(input)
  })
}

/** 命令行里带着这段字的程序还有几个在跑。只数个数，不打印内容 */
export function countRunning(text) {
  const script = `@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${text}*' }).Count`
  const { stdout, stderr } = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 30_000 })
  const count = Number.parseInt(stdout, 10)
  if (Number.isNaN(count)) throw new Error(`数不出来：${stderr}`)
  return count
}
