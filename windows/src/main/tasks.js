import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { Office } from '../../../core/src/office.js'
import { momentLabel } from '../core/days.js'
import { t } from '../core/lang.js'
import { kept } from '../core/outside.js'
import { ToolError, activityOf, bringsOutside, parseCall, questionFor, visible } from '../core/tools.js'

/** 说“多少分钟后”的两样：分钟数和内容写在哪 */
const AHEAD = { set_timer: ['minutes', 'text'], add_todo: ['minutes_from_now', 'title'] }

/** 你可能过很久才点头，所以时间从她提出来那一刻（`at`）算起，卡片上写几点几分，不写“多久以后” */
function timed({ name, input }, at) {
  const [minutes, text] = AHEAD[name] ?? []
  if (input[minutes] === undefined) return null
  const due = at + input[minutes] * 60_000
  return {
    detail: t('{time} 提醒：{text}', { time: momentLabel(due, at), text: input[text] }),
    now: () => {
      const left = (due - Date.now()) / 60_000
      if (left <= 0) throw new ToolError('定的时间已经过了，这个提醒没定成')
      return { name, input: { ...input, [minutes]: left } }
    },
  }
}

/** 快捷方式、替身要看它真正指向哪个文件，卡片上写的、之后看的都是那个。再过一遍检查，免得指到网络上去 */
function readCall(name, args) {
  const call = parseCall(name, args, { isOnTask: true })
  if (name !== 'read_file') return call
  let real = call.input.path
  try { real = fs.realpathSync(real) } catch { /* 没有这个文件，看的时候会说清楚 */ }
  return parseCall(name, { path: real }, { isOnTask: true })
}

/** `mark` 是卡片上写不下、但也得对得上的：哪家服务、工具说明是哪一版 */
const isSame = (one, other) => ['title', 'detail', 'to', 'mark'].every((key) => (one[key] ?? null) === (other[key] ?? null))

/**
 * 你交代给她、她在后台办的事，和定好时间的事。怎么排、怎么记在共用核心里；这边只管替它动手，把进度交给界面。
 * 事件：change（进度变了）、tools（能不能交代变了）、schedule（定时那一页要重画）、needsYou(哪件事)（有一步等你点头，第一次见到时说一次）
 */
export class TaskKeeper extends EventEmitter {
  /**
   * `setting()` 是用哪个模型、她是谁、有哪些工具；`mine()` 是桌面上的是谁（`owner`）、到点要不要先问（`asksFirst`）、另外有哪些工具能挑（`extras`）；`jobFor(名字, 参数, 碰没碰过外面的内容)` 给外接工具和翻做法的办法；
   * `question(call)` 是会留下东西的小事要问的；`act(call)` 真正动手；`report(结果)` 说给你听；`remind(要说的话, 是不是外面来的)` 是到点叫一声；`note(文字)` 在聊天里留一行；`used(用量)` 是模型又花了多少
   */
  constructor({ folder, setting, mine = () => ({}), jobFor, question, act, report, remind, used, note = () => {}, fetch, makePipe = null, log }) {
    super()
    Object.assign(this, { folder, mine, jobFor, question, act, note, log, desk: null, isOn: false, seen: new Set(), drawn: '' })
    this.parts = {
      fetch, log, makePipe,
      shell: { prepare: async () => setting(), look: async (name, args, how) => this.#look(name, args, how), run: (name, args, how) => this.#run(name, args, how), report: async (result) => report(result), remind: async ({ text, isTainted }) => remind(text, isTainted === true), used, changed: () => this.#changed() },
    }
  }

  // —— 开关 ——

  start(perDay) {
    if (this.isOn) { this.desk.change({ perDay }); return }
    this.isOn = true
    try {
      this.desk ??= new Office({ ...this.parts, folder: this.folder })
      this.desk.change({ perDay, ...this.mine() })
      this.desk.start().catch((error) => this.log(`后台没开起来：${error.message}`))
    } catch (error) {
      this.isOn = false
      this.log(`交代的事读不出来：${error.message}`)
    }
    this.emit('tools')
  }

  /** 没办完的留着，下次打开接着办 */
  stop() {
    if (!this.isOn) return
    this.isOn = false
    this.desk.close()
    this.emit('tools')
    this.emit('change')
    this.emit('schedule')
  }

  /** 换了角色、改了名字或模型、接的工具变了 */
  hand() { this.desk?.change(this.mine()) }

  /** 这个角色删掉了 */
  forget(id) { this.desk?.forget(id) }

  // —— 给界面和聊天的 ——

  /** 没办完的，加上没办成、你还没收起来的 */
  get tasks() { return this.isOn ? this.desk.view().tasks : [] }
  /** 「定时」那一页；关着的时候是 null */
  get schedule() { return this.isOn ? this.desk.view().schedule : null }
  /** 聊天时她多出来的几样：接下一件事、定时、查天气这些 */
  get tools() { return this.isOn ? this.desk.chatTools : [] }
  get isBusy() { return this.tasks.some((task) => task.state === 'running') }
  get needsYou() { return this.tasks.some((task) => task.ask) }

  /** 聊天时她用了那几样工具；不认得返回 null。要不要先问你由核心说了算；这段聊天里有外面来的内容时问得更严 */
  async job(name, args, { hasOutsideContent: isTainted }) {
    if (!this.tools.some((tool) => tool.name === name)) return null
    // 卡片上写的和记下来的是同一份，看不见的字先去掉
    const order = Object.fromEntries(Object.entries(args ?? {}).filter(([, value]) => ['string', 'number'].includes(typeof value)).map(([key, value]) => [key, visible(value)]))
    const { question, activity } = await this.desk.check(name, order, { isTainted })
    return {
      question, activity,
      run: async () => {
        const { note, ...outcome } = await this.desk.use(name, order, { isTainted })
        if (note) this.note(note)
        return outcome
      },
    }
  }

  /** 「定时」那一页上的操作，见 `Office.arrange` */
  arrange(order) {
    if (!this.isOn) throw new Error(t('「在后台办交代的事」关着，定时也停了。'))
    return this.desk.arrange(order ?? {})
  }

  /** 编程助手跑完了一件 */
  worked(job) { if (this.isOn) this.desk.worked(job) }

  answer({ id, call, isAllowed, isAlways } = {}) {
    const ask = this.tasks.find((task) => task.id === id)?.ask
    if (ask?.id === call) this.desk.answer(id, call, isAllowed !== true ? 'declined' : isAlways === true && ask.canAlways === true ? 'always' : 'allowed')
  }

  cancel(id) { if (this.isOn) this.desk.stop(id) }
  retry(id) { if (this.isOn) this.desk.retry(id) }
  dismiss(id) { if (this.isOn) this.desk.dismiss(id) }

  #changed() {
    if (!this.desk) return
    this.emit('change')
    const drawn = JSON.stringify(this.schedule)
    if (drawn !== this.drawn) { this.drawn = drawn; this.emit('schedule') }
    for (const task of this.tasks) {
      if (!task.ask || this.seen.has(task.ask.id)) continue
      this.seen.add(task.ask.id)
      this.emit('needsYou', task)
    }
  }

  // —— 替它动手 ——

  /** 后台没有你看着，会留下东西的一律要问，不管这段时间有没有碰过外面的内容 */
  #job(name, args, { isTainted, at = Date.now() }) {
    const job = this.jobFor(name, args, isTainted)
    const marked = (question) => question && { ...question, mark: job.mark }
    if (job) return { ...job, question: marked(job.question), again: marked(job.again), run: async (signal) => { const outcome = await job.run(signal); return { text: outcome.text, isError: outcome.isError === true, label: job.trace(outcome).text, isOutside: job.isOutside } } }
    const call = readCall(name, args)
    const time = timed(call, at)
    const question = questionFor(call) ?? this.question(call)
    return { question: time ? { ...question, detail: time.detail } : question, activity: activityOf(call), run: async () => ({ text: await this.act(time?.now() ?? call), isOutside: bringsOutside(call) }) }
  }

  #look(name, args, how) {
    const { question, again, activity } = this.#job(name, args, how)
    return { question, again, activity }
  }

  /** 核心说你点过头了也要对一遍：卡片得是同一张，没点过的不做 */
  async #run(name, args, { approved, isAlways, signal, ...how }) {
    const job = this.#job(name, args, how)
    if (job.question) {
      if (!approved) throw new ToolError('这一步要先问过对方')
      if (!isSame(approved, job.question)) throw new ToolError('内容和对方点头时看到的不一样了，这次没做。重新来一遍，会再问对方')
      if (isAlways && job.question.canAlways) job.always()
    }
    return job.run(signal)
  }
}

/** 办完或没办成时要说的：她说的话，和聊天里留的一行记录（点开能看每一步） */
export function taskNews({ title, brief, isDone, text, steps }, clean) {
  const reply = clean(text)
  const values = { title, count: steps.length }
  return {
    text: isDone ? reply || t('「{title}」办完了', { title }) : t('「{title}」没办成：{reason}', { title, reason: reply }),
    note: steps.length ? { text: `🗂 ${isDone ? t('「{title}」有结果了，用了 {count} 步', values) : t('「{title}」停在第 {count} 步', values)}`, sent: kept(brief), got: kept(steps.map(({ label, isError }) => `${isError ? '✗' : '✓'} ${label}`).join('\n')) } : null,
  }
}
