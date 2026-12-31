import { spawn } from 'node:child_process'
import { lineReader } from '../core/api.js'
import { childEnvironment, claudeArguments, encodeUserLine, parseClaudeLine } from '../core/claude.js'
import { CODEX_ARGUMENTS, CodexTalk } from '../core/codex.js'
import { t } from '../core/lang.js'
import { findClaude, findCodex } from './programs.js'
import { Stopped, stallTimer } from './stall.js'

/** 和本机的命令行工具聊天：一个进程聊一段，第一句之后就不用再等启动。各家怎么说话由子类管 */
class CommandSession {
  constructor({ name, program, values, paths }) {
    Object.assign(this, { name, pending: null, isAlive: true, errors: '' })
    this.child = spawn(program, values, { cwd: paths.chatHome, env: childEnvironment(process.env, paths.chatPlugins), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const read = lineReader()
    this.child.stdout.on('data', (chunk) => read(chunk).forEach((line) => { if (this.isAlive) this.readLine(line) }))
    this.child.stderr.on('data', (chunk) => { this.errors = (this.errors + chunk).slice(-400) })
    this.child.stdin.on('error', () => {})
    this.child.on('error', (error) => this.end(new Error(t('{name} 没启动起来：{reason}', { name, reason: error.message }))))
    this.child.on('exit', () => this.end(new Error(this.errors.trim() || t('{name} 中途退出了，再试一次', { name }))))
  }

  write(lines) { for (const line of lines) this.child.stdin.write(line) }

  send(text, onDelta = () => {}, { jpeg = null } = {}) {
    if (!this.isAlive) return Promise.reject(this.reason ?? new Error(t('{name} 已经退出，再试一次', { name: this.name })))
    return new Promise((resolve, reject) => {
      const timer = stallTimer(() => this.fail(new Error(t('等太久没有回音，再试一次'))))
      this.pending = { resolve, reject, onDelta, timer, text: '' }
      this.write(this.asking(text, jpeg))
    })
  }

  hear(event) {
    const { pending } = this
    if (!event || !pending) return
    pending.timer.touch()
    if (event.began) this.pending = { ...pending, text: '' }
    if (event.delta) {
      this.pending = { ...pending, text: pending.text + event.delta }
      pending.onDelta(this.pending.text)
    }
    if (event.finished) this.#settle(() => pending.resolve(event.finished))
    if (event.error) this.#settle(() => pending.reject(new Error(event.error)))
  }

  keepAlive() { this.pending?.timer.touch() }

  #settle(finish) {
    this.pending?.timer.clear()
    this.pending = null
    finish()
  }

  /** `error` 留着：还没开口就停了的，下一句要告诉你为什么 */
  end(error) {
    if (!this.isAlive) return
    Object.assign(this, { isAlive: false, reason: error })
    const { pending } = this
    if (pending) this.#settle(() => pending.reject(error))
  }

  /** 先停再报错，免得界面收到失败后对方还在跑 */
  fail(error) {
    this.child.kill()
    this.end(error)
  }

  close() { this.fail(new Stopped()) }
}

/** 本机的 Claude Code，走订阅额度 */
export class ClaudeSession extends CommandSession {
  constructor({ brain, system, tools = null, paths }) {
    const program = findClaude(process.env, brain.path)
    if (!program) throw new Error(t('没找到 claude.exe。先装好 Claude Code，或在设置里填它的位置'))
    super({ name: 'Claude Code', program, values: claudeArguments(brain.model, system, tools?.server), paths })
  }

  asking(text, jpeg) { return [encodeUserLine(text, jpeg)] }

  readLine(line) {
    const event = parseClaudeLine(line)
    this.hear(event?.error && /login|authenticat|api key/i.test(event.error) ? { error: t('Claude Code 还没登录。打开终端运行一次 claude，登录好再试') } : event)
  }
}

/** 本机的 Codex，走 ChatGPT 额度。它的工具直接在对话里请求，不用另开通道 */
export class CodexSession extends CommandSession {
  constructor({ brain, system, tools = null, paths }) {
    const program = findCodex(process.env, brain.path)
    if (!program) throw new Error(t('没找到 codex.exe。先装好 Codex，或在设置里填它的位置'))
    super({ name: 'Codex', program, values: CODEX_ARGUMENTS, paths })
    this.tools = tools
    this.talk = new CodexTalk({ model: brain.model, system, folder: paths.chatHome, tools: tools?.definitions })
    this.write(this.talk.opening())
  }

  asking(text, jpeg) { return this.talk.asking(text, jpeg) }

  readLine(line) {
    // 想得久的时候只有零碎的通知，也算没卡住
    this.keepAlive()
    const { lines, event, call, refused } = this.talk.reading(line)
    if (refused) { this.fail(new Error(refused)); return }
    this.write(lines)
    if (call) this.#use(call)
    this.hear(event)
  }

  async #use(call) {
    const outcome = this.tools ? await this.tools.call(call.name, call.values) : { text: '没有工具可用', isError: true }
    if (this.isAlive) this.write([this.talk.toolReply(call, outcome)])
  }
}
