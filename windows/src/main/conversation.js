import { EventEmitter } from 'node:events'
import { RECALLED_MESSAGES, cleanReply } from '../core/prompt.js'
import { isSharedNote, sharedNote } from '../core/label.js'
import { sharedMessage } from '../core/shared.js'
import { readJSON, writeJSON } from './files.js'
import { openSession } from './session.js'
import { Stopped } from '../../../core/src/brain/stall.js'
import { t } from '../core/lang.js'

const MAX_HISTORY = 200
const MAX_TYPED = 8000
const IDLE_CLOSE_MS = 600_000
const TURNS_PER_SESSION = 30

export const tip = (text) => ({ text, isError: false })

/** 和她的一段聊天：记录、正在说的话、附件、出错后重试。事件：change、replied(她说完的话)、failed。 */
export class Conversation extends EventEmitter {
  /**
   * `briefing(聊天记录, 能不能动手)` 返回 `{ brain, system }`；`host` 是工具，`toolServer()` 是给 Claude Code 的工具通道，
   * `canAct()` 是「动手帮忙」开没开，`definitions()` 是她这会儿能用的全部工具
   */
  constructor({ paths, vault, fetch, usage, desk, host, toolServer, canAct, definitions, briefing, log }) {
    super()
    Object.assign(this, { paths, vault, fetch, usage, desk, host, toolServer, canAct, definitions, briefing, log, session: null, isOutdated: false, turns: 0, lastTalk: 0, hasOutsideContent: false, metOutside: false })
    desk.on('change', () => this.emit('change'))
    desk.on('problem', (error) => this.say({ text: error.message, isError: true }))
  }

  /** 换到某个角色名下 */
  enter(character) {
    this.close()
    this.file = this.paths.history(character)
    const saved = readJSON(this.file, this.log)
    this.history = (Array.isArray(saved) ? saved : []).filter((item) => typeof item?.text === 'string')
    this.#reset()
  }

  #reset() {
    Object.assign(this, { draft: '', isReplying: false, notice: null, attempt: null, metOutside: false })
    this.desk.discard()
  }

  // —— 记录 ——

  #save(history) {
    this.history = history
    try { writeJSON(this.file, history) } catch (error) { this.log(`聊天没存上：${error.message}`) }
    this.emit('change')
  }

  remember(message) {
    // 这段对话里有外来内容时，她的话可能复述过，记下来，换了新对话也认得
    const kept = { date: Date.now(), ...message, ...(this.metOutside ? { fromOutside: true } : {}) }
    this.#save([...this.history, kept].slice(-MAX_HISTORY))
    return kept
  }

  /** 程序留的一行小字，不算谁说的话。`more` 是点开能看的：发了什么、收到什么 */
  note(text, more = {}) {
    this.markActed()
    this.remember({ role: 'pet', text, isNote: true, ...more })
  }

  /** 这句话已经让她动过手了，没说成也不能原样再来一遍 */
  markActed() { if (this.attempt) this.attempt = { ...this.attempt, hasActed: true } }

  clear() {
    this.close()
    this.#reset()
    this.#save([])
  }

  say(notice) {
    this.notice = notice
    this.emit('change')
  }

  /** 关掉提示就不再重试；没发成的附件也丢掉 */
  dismiss() {
    this.attempt = null
    this.say(null)
  }

  /** 聊天窗关了：等着确认的附件、没发成的附件都丢掉；没发成的字留着，打开还能再试 */
  putAway() {
    this.desk.discard()
    if (this.isReplying) return
    const hadPeek = Boolean(this.attempt?.peek)
    if (hadPeek) this.attempt = null
    if (hadPeek || !this.notice?.isError) this.notice = null
  }

  /** 看了文件、截图，找到了文件，或者外接工具带了东西回来：里面的话不是你说的 */
  meetOutside() { Object.assign(this, { hasOutsideContent: true, metOutside: true }) }

  // —— 对话的开始和结束 ——

  close() {
    const old = this.session
    Object.assign(this, { session: null, isOutdated: false, turns: 0 })
    old?.close()
    this.host.endSession()
  }

  /** 她该知道的事变了，下一句换个新对话；正在说的这句先让她说完 */
  renew() { if (this.isReplying) this.isOutdated = true; else this.close() }

  closeIfIdle(now) { if (this.session && !this.isReplying && now - this.lastTalk > IDLE_CLOSE_MS) this.close() }

  /** 她在用工具、在等你点卡片时，别当成卡住 */
  keepAlive() { this.session?.keepAlive?.() }

  ready() {
    if (this.session?.isAlive && !this.isOutdated && this.turns < TURNS_PER_SESSION) return this.session
    this.close()
    // 看过的文件，新对话里已经没有了；不过她复述过的话还在记录里，会跟着提示词带进去，那就还算有外来内容
    this.hasOutsideContent = this.history.filter((item) => !item.isNote).slice(-RECALLED_MESSAGES).some((item) => item.fromOutside === true || isSharedNote(item))
    this.metOutside = false
    const { brain, system: plainSystem } = this.briefing(this.history, false)
    const tools = this.#tools(brain)
    const system = tools ? this.briefing(this.history, true).system : plainSystem
    this.session = openSession({ brain, system, plainSystem, tools, vault: this.vault, fetch: this.fetch, paths: this.paths, usage: this.usage })
    this.lastTalk = Date.now()
    return this.session
  }

  /** Claude Code 走单独的工具通道，通道没开就只聊天；Codex 和 API 直接在对话里请求 */
  #tools(brain) {
    if (!this.canAct()) return null
    const needsServer = brain.kind === 'claude-code'
    const server = needsServer ? this.toolServer() : null
    if (needsServer && !server) return null
    const { host } = this
    const { ticket } = host
    host.definitions = this.definitions()
    return {
      server, definitions: host.definitions, call: (name, args) => host.call(name, args, ticket),
      onRefused: () => this.say(tip(t('这个模型的接口不收外接工具的写法，这段聊天先不带它们'))),
    }
  }

  // —— 一问一答 ——

  /** `wrap(文字)` 给这句话加上时间、心情这些；`bringsOutside` 是带上了外面的内容，例如点名的做法 */
  async send(raw, wrap, { bringsOutside = false } = {}) {
    const typed = String(raw ?? '').trim().slice(0, MAX_TYPED)
    const { peek, isBusy } = this.desk
    if ((!typed && !peek) || this.isReplying || isBusy) return
    const question = typed || t('你看看这个')
    const text = peek ? sharedNote(peek, question) : question
    // 先准备对话再记这句，免得它在“旧对话”里又出现一遍
    let session = null
    let failure = null
    try { session = this.ready() } catch (error) { failure = error }
    Object.assign(this, { isReplying: true, draft: '', notice: null })
    this.attempt = { typed, peek, wrap, bringsOutside, hasActed: false, messages: [this.remember({ role: 'user', text })] }
    this.desk.put(null)
    if (peek || bringsOutside) this.meetOutside()
    try {
      if (failure) throw failure
      const asked = wrap(text)
      const reply = cleanReply(await session.send(peek?.text ? sharedMessage(asked, peek.text) : asked, (partial) => this.#hear(session, partial), { jpeg: peek?.jpeg ?? null }))
      if (session !== this.session) return
      Object.assign(this, { turns: this.turns + 1, lastTalk: Date.now(), isReplying: false, draft: '', attempt: null })
      this.remember({ role: 'pet', text: reply || '……' })
      this.emit('replied', reply)
    } catch (error) {
      if (session === this.session) this.#fail(error)
    }
  }

  #hear(session, partial) {
    if (session !== this.session) return
    this.draft = cleanReply(partial)
    this.emit('change')
  }

  /** 已经说出来的半句留在聊天里 */
  #cutOff() {
    const said = this.draft
    this.close()
    Object.assign(this, { isReplying: false, draft: '' })
    if (!said) return
    const half = this.remember({ role: 'pet', text: said })
    if (this.attempt) this.attempt = { ...this.attempt, messages: [...this.attempt.messages, half] }
  }

  #fail(error) {
    this.#cutOff()
    if (error instanceof Stopped) { this.dismiss(); return }
    // 她可能已经定好提醒、写完笔记了，原样再来一遍会重复
    const hasActed = this.attempt?.hasActed ?? false
    if (hasActed) this.attempt = null
    this.say({ text: hasActed ? `${error.message}\n${t('刚才那件事可能已经办了，先看一眼再决定要不要重说。')}` : error.message, isError: true, canRetry: !hasActed })
    this.emit('failed')
  }

  /** 打断她，说过的留着 */
  stop() {
    if (!this.isReplying) return
    this.#cutOff()
    this.dismiss()
  }

  /** 把刚才没成的那句原样再发一次，聊天里不留两遍 */
  retry() {
    const { attempt } = this
    if (!attempt || this.isReplying || this.desk.isBusy) return undefined
    this.#save(this.history.filter((item) => !attempt.messages.includes(item)))
    if (attempt.peek) this.desk.put(attempt.peek)
    return this.send(attempt.typed, attempt.wrap, attempt)
  }

  view() {
    const { history, draft, isReplying, notice } = this
    return { messages: history, draft, isReplying, notice, ...this.desk.view() }
  }
}
