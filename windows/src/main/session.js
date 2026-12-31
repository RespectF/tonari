import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { apiBase, callValues, describeStatus, endpoint, isLocal, joinCalls, lineReader, parseSSE, replyMessage, toolResult, userContent } from '../core/api.js'
import { childEnvironment, claudeArguments, claudeCandidates, encodeUserLine, parseClaudeLine } from '../core/claude.js'
import { toolFunctions } from '../core/tools.js'
import { t } from '../core/lang.js'

const STALL_MS = 90_000
/** 一句话里最多来回用几轮工具，防止绕圈烧钱 */
const MAX_ROUNDS = 6
export class Stopped extends Error {}

/** 一直没有新内容就算卡住 */
function stallTimer(onStall, limit = STALL_MS) {
  let timer = setTimeout(onStall, limit)
  return { touch() { clearTimeout(timer); timer = setTimeout(onStall, limit) }, clear() { clearTimeout(timer) } }
}

/** 掐断时立刻报错。不能只靠 fetch 自己停：连接卡住时，读取可能一直等下去 */
function orAborted(signal, work) {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error('已掐断'))
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/** 接口说自己不会用工具。有的模型就是不支持，那就只聊天 */
class NoTools extends Error {}

/** OpenAI 兼容接口。一次对话一个实例，记着前面几轮。 */
class ApiSession {
  /** `tools.call(名字, 参数)` 去办事，返回 `{ text }`；`plainSystem` 是不带工具时的提示词 */
  constructor({ brain, system, plainSystem = system, tools = null, vault, fetch, stallMs }) {
    this.base = apiBase(brain.baseURL)
    this.key = vault.read(brain.baseURL)
    if (!this.key && !isLocal(this.base)) throw new Error(t('还没填这个接口的密钥，在设置里填一下'))
    if (!brain.model.trim()) throw new Error(t('还没填模型名，在设置里填一下'))
    Object.assign(this, { model: brain.model.trim(), fetch, stallMs, tools, plainSystem, messages: [{ role: 'system', content: system }], abort: null })
  }

  /** `jpeg` 是随这句话带上的图片（base64） */
  async send(text, onDelta = () => {}, { jpeg = null } = {}) {
    const abort = new AbortController()
    this.abort = abort
    try {
      const { reply, messages } = await this.#converse([...this.messages, userContent(text, jpeg)], abort, onDelta)
      this.messages = messages
      return reply
    } catch (error) {
      if (abort.signal.aborted && !error.hasStalled) throw new Stopped()
      throw this.#explain(error)
    }
  }

  async #converse(start, abort, onDelta) {
    let messages = start
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const { reply, calls } = await this.#round(messages, abort, onDelta).catch((error) => {
        if (!(error instanceof NoTools)) throw error
        this.tools = null
        messages = [{ role: 'system', content: this.plainSystem }, ...messages.slice(1)]
        return this.#round(messages, abort, onDelta)
      })
      messages = [...messages, replyMessage(reply, calls)]
      if (!calls.length) {
        if (!reply.trim()) throw new Error(t('没有收到回复'))
        return { reply, messages }
      }
      for (const call of calls) {
        const outcome = this.tools ? await orAborted(abort.signal, this.tools.call(call.name, callValues(call))) : { text: '没有工具可用' }
        messages = [...messages, toolResult(call, outcome.text)]
      }
    }
    throw new Error(t('来回试了好几次都没做成，先停下了'))
  }

  async #round(messages, abort, onDelta) {
    let hasStalled = false
    const timer = stallTimer(() => { hasStalled = true; abort.abort() }, this.stallMs)
    try { return await this.#stream(messages, abort.signal, timer, onDelta) } catch (error) {
      if (hasStalled) throw Object.assign(new Error(t('等太久没有回音，检查一下网络再试')), { hasStalled })
      throw error
    } finally { timer.clear() }
  }

  #explain(error) {
    if (error instanceof TypeError || /net::|fetch failed/i.test(error.message)) return new Error(t('连不上这个接口，检查一下网络和地址'))
    // 有的服务会把密钥原样写进报错里
    return this.key.length >= 8 && error.message.includes(this.key) ? new Error(error.message.replaceAll(this.key, t('[密钥]'))) : error
  }

  async #stream(messages, signal, timer, onDelta) {
    const response = await orAborted(signal, this.fetch(endpoint(this.base, 'chat/completions'), {
      method: 'POST', signal, redirect: 'error', body: JSON.stringify({ model: this.model, messages, stream: true, ...(this.tools ? { tools: toolFunctions } : {}) }),
      headers: { 'content-type': 'application/json', ...(this.key ? { authorization: `Bearer ${this.key}` } : {}) },
    }))
    if (!response.ok) {
      const detail = await orAborted(signal, response.text().catch(() => ''))
      if (this.tools && [400, 404, 422].includes(response.status) && /tool|function.?call/i.test(detail)) throw new NoTools(detail)
      throw new Error(describeStatus(response.status, detail))
    }
    const reader = response.body.getReader()
    try { return await this.#read(reader, signal, timer, onDelta) } finally { reader.cancel().catch(() => {}) }
  }

  async #read(reader, signal, timer, onDelta) {
    const lines = lineReader()
    let reply = ''
    let calls = []
    for (;;) {
      const { done, value } = await orAborted(signal, reader.read())
      if (done) return { reply, calls }
      timer.touch()
      for (const event of lines(value).map(parseSSE)) {
        if (event?.error) throw new Error(event.error)
        if (event?.done) return { reply, calls }
        if (event?.calls) calls = joinCalls(calls, event.calls)
        if (event?.delta) { reply += event.delta; onDelta(reply) }
      }
    }
  }

  close() { this.abort?.abort() }
  get isAlive() { return true }
}

/** 本机的 Claude Code，走订阅额度。一个进程聊一段，第一句之后就不用再等启动。 */
class ClaudeSession {
  constructor({ brain, system, tools = null, paths }) {
    const program = claudeCandidates({ configured: brain.path, env: process.env }).find((file) => fs.existsSync(file))
    if (!program) throw new Error(t('没找到 claude.exe。先装好 Claude Code，或在设置里填它的位置'))
    this.pending = null
    this.isAlive = true
    this.errors = ''
    this.child = spawn(program, claudeArguments(brain.model, system, tools?.server), {
      cwd: paths.chatHome, env: childEnvironment(process.env, paths.chatPlugins), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    })
    const read = lineReader()
    this.child.stdout.on('data', (chunk) => read(chunk).forEach((line) => this.#receive(parseClaudeLine(line))))
    this.child.stderr.on('data', (chunk) => { this.errors = (this.errors + chunk).slice(-400) })
    this.child.stdin.on('error', () => {})
    this.child.on('error', (error) => this.#end(new Error(t('Claude Code 没启动起来：{reason}', { reason: error.message }))))
    this.child.on('exit', () => this.#end(new Error(this.errors.trim() || t('Claude Code 中途退出了，再试一次'))))
  }

  send(text, onDelta = () => {}, { jpeg = null } = {}) {
    if (!this.isAlive) return Promise.reject(new Error(t('Claude Code 已经退出，再试一次')))
    return new Promise((resolve, reject) => {
      const timer = stallTimer(() => { this.#end(new Error(t('等太久没有回音，再试一次'))); this.child.kill() })
      this.pending = { resolve, reject, onDelta, timer, text: '' }
      this.child.stdin.write(encodeUserLine(text, jpeg))
    })
  }

  #receive(event) {
    const { pending } = this
    if (!event || !pending) return
    pending.timer.touch()
    if (event.began) this.pending = { ...pending, text: '' }
    if (event.delta) {
      this.pending = { ...pending, text: pending.text + event.delta }
      pending.onDelta(this.pending.text)
    }
    if (event.finished) this.#settle(() => pending.resolve(event.finished))
    if (event.error) this.#settle(() => pending.reject(new Error(/login|authenticat|api key/i.test(event.error) ? t('Claude Code 还没登录。打开终端运行一次 claude，登录好再试') : event.error)))
  }

  keepAlive() { this.pending?.timer.touch() }

  #settle(finish) {
    this.pending?.timer.clear()
    this.pending = null
    finish()
  }

  #end(error) {
    this.isAlive = false
    const { pending } = this
    if (pending) this.#settle(() => pending.reject(error))
  }

  close() {
    const { pending } = this
    this.isAlive = false
    if (pending) this.#settle(() => pending.reject(new Stopped()))
    this.child.kill()
  }
}

export const openSession = (options) => (options.brain.kind === 'api' ? new ApiSession(options) : new ClaudeSession(options))

/** 问一次就走，写日记和整理记忆用 */
export async function askOnce(options, text) {
  const session = openSession(options)
  try { return await session.send(text) } finally { session.close() }
}
