import { t } from '../words.js'
import { apiBase, asFunctions, callValues, describeFailure, describeStatus, endpoint, isLocal, isOutsideName, joinCalls, lineReader, parseSSE, replyMessage, toolResult, userContent } from './api.js'
import { ClaudeSession, CodexSession } from './command.js'
import { Stopped, stallTimer } from './stall.js'

/** 一句话里最多来回用几轮工具，防止绕圈烧钱。外接的工具常要先搜、再翻、再查 */
const MAX_ROUNDS = 10

/** 掐断时立刻报错。不能只靠 fetch 自己停：连接卡住时，读取可能一直等下去 */
function orAborted(signal, work) {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error('已掐断'))
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/** 接口说自己不会用工具。有的模型就是不支持，那就只聊天；`needsTools` 是没工具就办不了的 */
class NoTools extends Error {}

/** OpenAI 兼容接口。一次对话一个实例，记着前面几轮。 */
class ApiSession {
  /**
   * `onUsage({ service, model, input, output, cached })` 每次请求说一声用了多少 token，接口没给数字时后三样是 null。
   * `tools` 是 `{ definitions: 她能用的, call(名字, 参数) → { text }, onRefused: 接口不收外接工具时 }`；`plainSystem` 是不带工具时的提示词
   */
  constructor({ brain, system, plainSystem = system, tools = null, key, fetch, stallMs, maxRounds = MAX_ROUNDS, needsTools = false, onUsage = () => {} }) {
    this.base = apiBase(brain.baseURL)
    this.key = key ?? ''
    if (!this.key && !isLocal(this.base)) throw new Error(t('还没填这个接口的密钥，在设置里填一下'))
    if (!brain.model.trim()) throw new Error(t('还没填模型名，在设置里填一下'))
    Object.assign(this, { model: brain.model.trim(), fetch, stallMs, maxRounds, needsTools, tools, plainSystem, onUsage, asksUsage: true, messages: [{ role: 'system', content: system }], abort: null })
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
      throw error.isHopeless ? error : this.#explain(error)
    }
  }

  async #converse(start, abort, onDelta) {
    let messages = start
    for (let round = 0; round < this.maxRounds; round += 1) {
      const { reply, calls, sent } = await this.#roundWithTools(messages, abort, onDelta)
      messages = [...sent, replyMessage(reply, calls)]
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

  /** 接口不收这些工具：可能是哪个外接工具的写法它不认，先去掉外接的；还不行就只聊天 */
  async #roundWithTools(messages, abort, onDelta) {
    let sent = messages
    for (;;) {
      try { return { ...await this.#round(sent, abort, onDelta), sent } } catch (error) {
        if (!(error instanceof NoTools)) throw error
        const { definitions, onRefused } = this.tools
        const own = definitions.filter(({ name }) => !isOutsideName(name))
        if (own.length < definitions.length) onRefused?.()
        this.tools = own.length < definitions.length ? { ...this.tools, definitions: own } : null
        if (!this.tools && this.needsTools) throw Object.assign(new Error(t('这个模型不会用工具，交代的事办不了，在设置里换一个')), { isHopeless: true })
        if (!this.tools) sent = [{ role: 'system', content: this.plainSystem }, ...sent.slice(1)]
      }
    }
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
    const reason = describeFailure(error)
    // 有的服务会把密钥原样写进报错里
    return new Error(this.key.length >= 8 ? reason.replaceAll(this.key, t('[密钥]')) : reason)
  }

  #request(messages, signal) {
    return orAborted(signal, this.fetch(endpoint(this.base, 'chat/completions'), {
      method: 'POST', signal, redirect: 'error', body: JSON.stringify({ model: this.model, messages, stream: true, ...(this.asksUsage ? { stream_options: { include_usage: true } } : {}), ...(this.tools ? { tools: asFunctions(this.tools.definitions) } : {}) }),
      headers: { 'content-type': 'application/json', ...(this.key ? { authorization: `Bearer ${this.key}` } : {}) },
    }))
  }

  async #stream(messages, signal, timer, onDelta) {
    const response = await this.#request(messages, signal)
    if (!response.ok) {
      const detail = await orAborted(signal, response.text().catch(() => ''))
      // 报错时可能把整个请求抄回来，里面也有工具，所以先看是不是「报用量」的事
      const isAboutUsage = this.asksUsage && detail.includes('stream_options')
      if (!isAboutUsage && this.tools && [400, 404, 422].includes(response.status) && /tool|function.?call/i.test(detail)) throw new NoTools(detail)
      if (this.asksUsage && [400, 422].includes(response.status)) return this.#streamWithoutUsage(messages, signal, timer, onDelta)
      throw new Error(describeStatus(response.status, detail))
    }
    const reader = response.body.getReader()
    let usage = null
    // 每一段都报的，报的是到这一刻的总数，留最后一次
    try { return await this.#read(reader, signal, timer, onDelta, (latest) => { usage = latest }) } finally {
      reader.cancel().catch(() => {})
      this.onUsage({ service: this.base.host, model: this.model, ...(usage ?? { input: null, output: null, cached: null }) })
    }
  }

  /** 有的接口不认「顺便报用量」这一项，去掉再试一次：能聊要紧。还是不行，就不是它的错 */
  async #streamWithoutUsage(...order) {
    this.asksUsage = false
    try { return await this.#stream(...order) } catch (error) { this.asksUsage = true; throw error }
  }

  async #read(reader, signal, timer, onDelta, onUsage) {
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
        if (event?.usage) onUsage(event.usage)
        if (event?.calls) calls = joinCalls(calls, event.calls)
        if (event?.delta) { reply += event.delta; onDelta(reply) }
      }
    }
  }

  close() { this.abort?.abort() }
  get isAlive() { return true }
}

const SESSIONS = { api: ApiSession, codex: CodexSession, 'claude-code': ClaudeSession }

/** `key` 是接口的密钥，只有 API 用；`program`、`folder`、`environment` 只有命令行工具用 */
export const openSession = (options) => new SESSIONS[options.brain.kind](options)
