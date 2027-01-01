import { randomUUID } from 'node:crypto'
import { ToolError, activityOf, parseCall, questionFor } from '../core/tools.js'

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
/** 外面的工具可能要等很久，隔一会儿报一声还在忙，免得被当成卡住 */
const BEAT_MS = 20_000

/** 接收模型的工具请求：校验参数、该问的先问你、再去办。自带的交给 `run`，外接的和翻做法的由 `jobFor` 给出办法。 */
export class ToolHost {
  /**
   * `run(call, isCurrent)` 真正动手，返回给模型看的结果，办到一半可以用 `isCurrent()` 看聊天断了没有；`extraQuestion(call)` 是平时不用问、眼下要多问一句的事；
   * `jobFor(名字, 参数)` 认得就返回 `{ question, activity, run(signal), always(), report(结果, 聊天还在不在) }`，不认得返回 null，可以等一会儿再给；
   * `onAsk(卡片或 null)`、`onActivity(文字或 null)` 告诉界面。换下一张卡片前隔 `pauseMs`，免得连点两下把没看过的也同意了
   */
  constructor({ run, jobFor = () => null, extraQuestion = () => null, onAsk = () => {}, onActivity = () => {}, answerMs = 60_000, pauseMs = 500 }) {
    Object.assign(this, { run, jobFor, extraQuestion, onAsk, onActivity, answerMs, pauseMs, ticket: randomUUID(), stop: new AbortController(), definitions: [], waiting: null, line: Promise.resolve() })
  }

  /** `ticket` 是对话开始时领的号；聊天中断后旧号作废，排着队的请求不再执行 */
  async call(name, args, ticket) {
    try {
      const { text, isError = false } = await this.#perform(await this.jobFor(name, args) ?? this.#own(parseCall(name, args)), ticket)
      return { text, isError }
    } catch (error) {
      return { text: `没做成：${error.message}`, isError: true }
    }
  }

  #own(call) {
    return { question: questionFor(call) ?? this.extraQuestion(call), activity: activityOf(call), run: async (_signal, isCurrent) => ({ text: await this.run(call, isCurrent) }) }
  }

  async #perform(job, ticket) {
    if (job.question) {
      const answer = await this.#ask(job.question, ticket)
      if (answer === 'declined') throw new ToolError('对方点了“不用”，别再试')
      if (answer === 'gone') throw new ToolError('卡片弹出后一分钟没人点，可能走开了')
      if (answer === 'always') job.always()
    }
    const isCurrent = () => ticket === this.ticket
    if (!isCurrent()) throw new ToolError('聊天已中断')
    const { signal } = this.stop
    this.onActivity(job.activity)
    const beat = setInterval(() => { if (isCurrent()) this.onActivity(job.activity) }, BEAT_MS)
    try {
      const outcome = await job.run(signal, isCurrent)
      job.report?.(outcome, isCurrent())
      return outcome
    } finally {
      clearInterval(beat)
      // 聊天已经换了一段，别把新的那句“正在做什么”抹掉
      if (isCurrent()) this.onActivity(null)
    }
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
      this.waiting = { id, resolve, canAlways: question.canAlways === true, timer: setTimeout(() => this.#finish('gone', id), this.answerMs) }
      this.onAsk({ id, ...question })
    })
  }

  /** `isAlways` 只有卡片上真有「以后都行」时才算数 */
  answer(isAllowed, id, isAlways = false) {
    const canAlways = this.waiting?.canAlways === true
    this.#finish(isAllowed !== true ? 'declined' : isAlways === true && canAlways ? 'always' : 'allowed', id)
  }

  /** 编号对不上说明是过期的卡片，忽略 */
  #finish(answer, id) {
    const { waiting } = this
    if (!waiting || waiting.id !== id) return
    clearTimeout(waiting.timer)
    this.waiting = null
    this.onAsk(null)
    waiting.resolve(answer)
  }

  /** 聊天中断时调用：没回答的卡片撤掉，排队的请求作废，正在外面办的喊停 */
  endSession() {
    this.ticket = randomUUID()
    this.stop.abort()
    this.stop = new AbortController()
    this.onActivity(null)
    if (this.waiting) this.#finish('gone', this.waiting.id)
  }
}
