import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { apiBase, describeStatus, endpoint, isLocal, lineReader, parseSSE } from '../core/api.js'
import { childEnvironment, claudeArguments, claudeCandidates, encodeUserLine, parseClaudeLine } from '../core/claude.js'

const STALL_MS = 90_000
export class Stopped extends Error {}

/** 一直没有新内容就算卡住 */
function stallTimer(onStall) {
  let timer = setTimeout(onStall, STALL_MS)
  return { touch() { clearTimeout(timer); timer = setTimeout(onStall, STALL_MS) }, clear() { clearTimeout(timer) } }
}

/** OpenAI 兼容接口。一次对话一个实例，记着前面几轮。 */
class ApiSession {
  constructor({ brain, system, vault, fetch }) {
    this.base = apiBase(brain.baseURL)
    this.key = vault.read(brain.baseURL)
    if (!this.key && !isLocal(this.base)) throw new Error('还没填这个接口的密钥，在设置里填一下')
    if (!brain.model.trim()) throw new Error('还没填模型名，在设置里填一下')
    Object.assign(this, { model: brain.model.trim(), fetch, messages: [{ role: 'system', content: system }], abort: null })
  }

  async send(text, onDelta = () => {}) {
    const abort = new AbortController()
    this.abort = abort
    let hasStalled = false
    const timer = stallTimer(() => { hasStalled = true; abort.abort() })
    const messages = [...this.messages, { role: 'user', content: text }]
    try {
      const reply = await this.#stream(messages, abort.signal, timer, onDelta)
      if (!reply.trim()) throw new Error('没有收到回复')
      this.messages = [...messages, { role: 'assistant', content: reply }]
      return reply
    } catch (error) {
      if (hasStalled) throw new Error('等太久没有回音，检查一下网络再试')
      if (abort.signal.aborted) throw new Stopped()
      throw error instanceof TypeError || /net::|fetch failed/i.test(error.message) ? new Error('连不上这个接口，检查一下网络和地址') : error
    } finally {
      timer.clear()
    }
  }

  async #stream(messages, signal, timer, onDelta) {
    const response = await this.fetch(endpoint(this.base, 'chat/completions'), {
      method: 'POST', signal, redirect: 'error', body: JSON.stringify({ model: this.model, messages, stream: true }),
      headers: { 'content-type': 'application/json', ...(this.key ? { authorization: `Bearer ${this.key}` } : {}) },
    })
    if (!response.ok) throw new Error(describeStatus(response.status, await response.text().catch(() => '')))
    const read = lineReader()
    let reply = ''
    for await (const chunk of response.body) {
      timer.touch()
      for (const event of read(chunk).map(parseSSE)) {
        if (event?.error) throw new Error(event.error)
        if (event?.done) return reply
        if (event?.delta) { reply += event.delta; onDelta(reply) }
      }
    }
    return reply
  }

  close() { this.abort?.abort() }
  get isAlive() { return true }
}

/** 本机的 Claude Code，走订阅额度。一个进程聊一段，第一句之后就不用再等启动。 */
class ClaudeSession {
  constructor({ brain, system, paths }) {
    const program = claudeCandidates({ configured: brain.path, env: process.env }).find((file) => fs.existsSync(file))
    if (!program) throw new Error('没找到 claude.exe。先装好 Claude Code，或在设置里填它的位置')
    this.pending = null
    this.isAlive = true
    this.errors = ''
    this.child = spawn(program, claudeArguments(brain.model, system), {
      cwd: paths.chatHome, env: childEnvironment(process.env, paths.chatPlugins), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    })
    const read = lineReader()
    this.child.stdout.on('data', (chunk) => read(chunk).forEach((line) => this.#receive(parseClaudeLine(line))))
    this.child.stderr.on('data', (chunk) => { this.errors = (this.errors + chunk).slice(-400) })
    this.child.stdin.on('error', () => {})
    this.child.on('error', (error) => this.#end(new Error(`Claude Code 没启动起来：${error.message}`)))
    this.child.on('exit', () => this.#end(new Error(this.errors.trim() || 'Claude Code 中途退出了，再试一次')))
  }

  send(text, onDelta = () => {}) {
    if (!this.isAlive) return Promise.reject(new Error('Claude Code 已经退出，再试一次'))
    return new Promise((resolve, reject) => {
      const timer = stallTimer(() => { this.#end(new Error('等太久没有回音，再试一次')); this.child.kill() })
      this.pending = { resolve, reject, onDelta, timer, text: '' }
      this.child.stdin.write(encodeUserLine(text))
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
    if (event.error) this.#settle(() => pending.reject(new Error(/login|authenticat|api key/i.test(event.error) ? 'Claude Code 还没登录。打开终端运行一次 claude，登录好再试' : event.error)))
  }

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
