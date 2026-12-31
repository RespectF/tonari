import { randomUUID } from 'node:crypto'
import { ToolError, activityOf, parseCall, questionFor } from '../core/tools.js'

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

/** 接收模型的工具请求：校验参数、该问的先问你、再交给 `run` 去办。 */
export class ToolHost {
  /**
   * `run(call, isCurrent)` 真正动手，返回给模型看的结果，办到一半可以用 `isCurrent()` 看聊天断了没有；`extraQuestion(call)` 是平时不用问、眼下要多问一句的事；
   * `onAsk(卡片或 null)`、`onActivity(文字或 null)` 告诉界面。换下一张卡片前隔 `pauseMs`，免得连点两下把没看过的也同意了
   */
  constructor({ run, extraQuestion = () => null, onAsk = () => {}, onActivity = () => {}, answerMs = 60_000, pauseMs = 500 }) {
    Object.assign(this, { run, extraQuestion, onAsk, onActivity, answerMs, pauseMs, ticket: randomUUID(), waiting: null, line: Promise.resolve() })
  }

  /** `ticket` 是对话开始时领的号；聊天中断后旧号作废，排着队的请求不再执行 */
  async call(name, args, ticket) {
    try {
      return { text: await this.#perform(parseCall(name, args), ticket), isError: false }
    } catch (error) {
      return { text: `没做成：${error.message}`, isError: true }
    }
  }

  async #perform(call, ticket) {
    const question = questionFor(call) ?? this.extraQuestion(call)
    if (question) {
      const answer = await this.#ask(question, ticket)
      if (answer === 'declined') throw new ToolError('对方点了“不用”，别再试')
      if (answer === 'gone') throw new ToolError('卡片弹出后一分钟没人点，可能走开了')
    }
    const isCurrent = () => ticket === this.ticket
    if (!isCurrent()) throw new ToolError('聊天已中断')
    this.onActivity(activityOf(call))
    try { return await this.run(call, isCurrent) } finally { this.onActivity(null) }
  }

  /** 一次只放一张卡片，后面的排队 */
  #ask(question, ticket) {
    const turn = this.line.then(() => this.#show(question, ticket))
    this.line = turn.then(() => wait(this.pauseMs))
    return turn
  }

  #show(question, ticket) {
    if (ticket !== this.ticket) return 'gone'
    return new Promise((resolve) => {
      const id = randomUUID()
      this.waiting = { id, resolve, timer: setTimeout(() => this.#finish('gone', id), this.answerMs) }
      this.onAsk({ id, ...question })
    })
  }

  answer(isAllowed, id) { this.#finish(isAllowed === true ? 'allowed' : 'declined', id) }

  /** 编号对不上说明是过期的卡片，忽略 */
  #finish(answer, id) {
    const { waiting } = this
    if (!waiting || waiting.id !== id) return
    clearTimeout(waiting.timer)
    this.waiting = null
    this.onAsk(null)
    waiting.resolve(answer)
  }

  /** 聊天中断时调用：没回答的卡片撤掉，排队的请求作废 */
  endSession() {
    this.ticket = randomUUID()
    if (this.waiting) this.#finish('gone', this.waiting.id)
  }
}
