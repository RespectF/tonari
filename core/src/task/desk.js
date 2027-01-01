import { randomUUID } from 'node:crypto'
import { openSession } from '../brain/session.js'
import { t } from '../words.js'
import { clockLabel } from '../days.js'
import { chatTools, isChatTool, isUsable } from './offer.js'
import { taskMessage, taskPrompt } from './prompt.js'
import { isOver } from './record.js'

/** 一件事最多用这么多次工具；同时没办完的最多这么多件 */
const [MAX_STEPS, MAX_OPEN] = [30, 10]
const [MAX_TITLE, MAX_BRIEF] = [60, 4000]
/** 每天默认最多接几件 */
export const PER_DAY = 10

const TIMES = {
  /** 卡片弹出来后，模型先等你这么久；没等到就先放下，你点了再接着办 */
  holdMs: 60_000,
  /** 没接上话、断网这些，隔一会儿自己再试。用完了就算没办成 */
  retryMs: [5_000, 60_000],
  /** 一口气最多办这么久 */
  runMs: 30 * 60_000,
  /** 等你、等工具的时候隔一会儿报一声，免得被当成卡住 */
  beatMs: 20_000,
}

/** 到点做一件事；不为等它拖住整个程序退出 */
const later = (work, ms) => setTimeout(work, ms).unref()

/** 接不下了；`why` 是到上限了（perDay）还是没办完的太多（open） */
class Full extends Error { constructor(why, message) { super(message); this.why = why } }

/** 再试也没用的 */
class Hopeless extends Error {}

/**
 * 交代的事都在这里排队办，一次办一件；等你点头的先放下，办后面的。
 *
 * 碰电脑、碰密钥、跟你说话都由 `shell`（桌宠那边）来：
 * - `prepare(编号, 谁)` → `{ brain, key?, program?, folder?, environment?, person, definitions }`，用哪个模型、她是谁、有哪些工具；
 *   已经换了人、还没来得及告诉这边的，返回 `{ isAway: true }`
 * - `look(名字, 参数, { isTainted, at, owner })` → `{ question, activity, again? }`，要不要你点头；参数不对就抛错。`at` 是她提出来的时间，你可能过很久才点头。
 *   `again`：不用问、但会改东西的，万一正好断在动手那一下，拿这张卡片问你要不要再做
 * - `run(名字, 参数, { step, isTainted, at, approved, isAlways, title, owner, signal })` → `{ text, label?, isError?, isOutside? }`，真的去做。
 *   `approved` 是你点头时看到的那张卡片；`step` 是这一步的编号；`signal` 中止了就是喊停
 * - `report(结果)` 告诉你办完了或没办成，它答应了才算说过；`changed()` 是进度变了
 *
 * `owner` 是眼下桌面上的是谁，`{ id, name }`。每个角色有自己的模型和记忆，所以各办各的，换了人先放着。
 *
 * `onSettled(这件事)` 是办完、没办成、喊停了说一声；`pipe` 是给 Claude Code 的工具通道
 */
export class TaskDesk {
  constructor({ shelf, shell, makePipe = null, fetch = globalThis.fetch, open = openSession, log = () => {}, now = Date.now, perDay = PER_DAY, onSettled = () => {}, times = {} }) {
    Object.assign(this, { shelf, shell, fetch, open, log, now, perDay, onSettled, times: { ...TIMES, ...times }, isOpen: false, owner: null, run: null, naps: new Map(), telling: new Set() })
    this.pipe = makePipe?.({ host: this.#host(), log }) ?? null
  }

  // —— 开关 ——

  /** 打开后接着办上次没办完的 */
  async start() {
    this.isOpen = true
    await this.pipe?.open()
    if (!this.isOpen) return
    this.shell.changed()
    this.#tell()
    this.#next()
  }

  /** 先放下，没办完的留着，下次打开接着办 */
  close() {
    this.isOpen = false
    this.naps.forEach(clearTimeout)
    this.naps.clear()
    if (this.run) this.#pause(this.run)
    this.pipe?.close()
  }

  /** 每天几件改了、换了角色 */
  change({ perDay = this.perDay, owner = this.owner }) {
    Object.assign(this, { perDay, owner })
    if (this.run && !this.#isMine(this.shelf.find(this.run.id))) this.#pause(this.run)
    this.shell.changed()
    if (!this.isOpen) return
    this.#tell()
    this.#next()
  }

  /** 这个角色删掉了，她手上没办完的也不办了 */
  forget(owner) { for (const task of this.shelf.all) if (task.owner?.id === owner) this.stop(task.id) }

  /** 是眼下这位的事 */
  #isMine({ owner }) { return !owner || !this.owner || owner.id === this.owner.id }

  // —— 聊天时她能用的 ——

  get chatTools() { return chatTools }

  /** `isTainted`：这段聊天里有外面来的内容，交代的话可能被它带偏过。返回的 `isOutside` 是说，这回带回来的话里可能有外面的内容 */
  use(name, args, { isTainted = false } = {}) {
    try {
      if (!isChatTool(name)) throw new Error(`没有「${name}」这个工具`)
      const jobs = { start_task: () => ({ text: this.#accept(args, isTainted) }), check_tasks: () => this.#describe(), stop_task: () => this.#cancel(args?.id) }
      return { isError: false, isOutside: false, ...jobs[name]() }
    } catch (error) { return { text: `没做成：${error.message}`, isError: true, isOutside: false } }
  }

  #accept(args, isTainted) {
    const [title, brief] = [args?.title?.split?.(/\s+/).join(' '), args?.brief].map((value) => (typeof value === 'string' ? value.trim() : ''))
    if (!title || !brief) throw new Error('title 和 brief 都要写')
    // 你可能在卡片上点过头，点的是全文，所以不截短
    if ([...title].length > MAX_TITLE || [...brief].length > MAX_BRIEF) throw new Error(`太长了，title 最多 ${MAX_TITLE} 字，brief 最多 ${MAX_BRIEF} 字`)
    const id = this.accept({ title, brief, isTainted })
    return `接下了，编号 ${id}，${this.run?.id === id ? '已经开始办' : '排在后面，轮到了就办'}。会留下东西的步骤会弹卡片等对方点头。跟对方说一声你去办了就行，结果还没有，别编。`
  }

  /** 接下一件，返回编号。定时的到点了也走这里，`limits` 是它能用什么、本来该几点，见 `record.js` */
  accept({ title, brief, isTainted, ...limits }) {
    const today = new Date(this.now()).toDateString()
    if (this.shelf.all.filter((task) => new Date(task.createdAt).toDateString() === today).length >= this.perDay) throw new Full('perDay', `今天已经接了 ${this.perDay} 件，到上限了。明天再交代，或者让对方在「设置 → 日常」里调高`)
    const ahead = this.shelf.all.filter((task) => !isOver(task) && this.#isMine(task)).length
    if (ahead >= MAX_OPEN) throw new Full('open', `还有 ${ahead} 件没办完，先等办完几件`)
    const { id } = this.shelf.create({ title, brief, isTainted, owner: this.owner, ...limits })
    this.shell.changed()
    this.#next()
    return id
  }

  #describe() {
    const states = { queued: '排着队', running: '正在办', waiting: '等对方点头', done: '办完了', failed: '没办成' }
    const tasks = this.shelf.all.filter((task) => task.state !== 'stopped' && this.#isMine(task)).slice(-MAX_OPEN)
    const lines = tasks.map((task) => {
      const more = isOver(task) ? task.text : task.pending && !task.pending.answer ? task.pending.question.title : task.steps.length ? `用了 ${task.steps.length} 次工具` : ''
      return `${task.id}「${task.title}」${states[task.state]}${more ? `：${more}` : ''}`
    })
    return { text: lines.length ? lines.join('\n') : '没有交代过的事', isOutside: tasks.some((task) => task.isTainted) }
  }

  #cancel(id) {
    const task = this.shelf.find(String(id ?? ''))
    if (!task || isOver(task) || !this.#isMine(task)) throw new Error('没有这个编号，或者已经办完了')
    this.stop(task.id)
    return { text: `「${task.title}」不办了`, isOutside: task.isTainted }
  }

  // —— 你点的 ——

  /** `answer` 是 allowed、always 或 declined；`call` 对不上说明是过期的卡片，忽略 */
  answer(id, call, answer) {
    const task = this.shelf.find(id)
    if (task?.state !== 'waiting' || task.pending?.id !== call || !['allowed', 'always', 'declined'].includes(answer)) return
    this.shelf.add(id, { kind: 'answered', answer })
    this.shell.changed()
    if (this.run?.id === id && this.run.waiter) this.run.waiter(); else this.#next()
  }

  stop(id) {
    const task = this.shelf.find(id)
    if (!task || isOver(task)) return
    this.onSettled(this.shelf.add(id, { kind: 'stopped' }))
    this.#wake(id)
    if (this.run?.id === id) this.#drop(this.run)
    this.shell.changed()
  }

  /** 没办成的再试一次，做过的不重做 */
  retry(id) {
    if (this.shelf.find(id)?.state !== 'failed') return
    this.shelf.add(id, { kind: 'retried' })
    this.shell.changed()
    this.#next()
  }

  dismiss(id) {
    if (this.shelf.find(id)?.state !== 'failed') return
    this.shelf.add(id, { kind: 'dismissed' })
    this.shell.changed()
  }

  /** 给界面的：还没办完的，加上没办成、你还没收起来的。别的角色手上的排在后面，只说一声先放着，不拿卡片问你 */
  view() {
    const shown = this.shelf.all.filter((task) => !isOver(task) || (task.state === 'failed' && !task.isDismissed && this.#isMine(task)))
    return [true, false].flatMap((isMine) => shown.filter((task) => this.#isMine(task) === isMine)).map(({ id, title, state, steps, pending, text, owner }) => {
      if (!this.#isMine({ owner })) return { id, title, state: 'away', steps: steps.length, activity: t('换回{name}再接着办', { name: owner.name }), text: null, ask: null }
      const run = this.run?.id === id ? this.run : null
      const isWaiting = state === 'waiting'
      return {
        id, title, state: state === 'running' && !run ? 'queued' : state, steps: steps.length, activity: run?.activity ?? null, text: state === 'failed' ? text : null,
        ask: isWaiting ? { id: pending.id, ...pending.question, isAgain: pending.isAgain } : null,
      }
    })
  }

  // —— 排队 ——

  #next() {
    if (!this.isOpen || this.run) return
    const task = this.shelf.all.find((one) => (one.state === 'queued' || one.state === 'running') && !this.naps.has(one.id) && this.#isMine(one))
    if (task) this.#work(task.id)
  }

  #wake(id) {
    clearTimeout(this.naps.get(id))
    this.naps.delete(id)
  }

  /** 正常放下，以后接着办 */
  #pause(run) {
    try { if (!run.isLeft) this.shelf.add(run.id, { kind: 'paused' }) } catch (error) { this.log(`交代的事 ${run.id} 没记上：${error.message}`) }
    this.#drop(run)
  }

  /** 放下，正在动手的那步也叫停 */
  #drop(run) {
    run.stopper.abort()
    this.#leave(run)
  }

  /** 从手上放下：模型那边断开，记录留着。正在动手的那步让它做完 */
  #leave(run) {
    run.isLeft = true
    run.waiter?.()
    run.session?.close()
    run.release()
  }

  async #work(id) {
    const run = { id, ticket: randomUUID(), session: null, waiter: null, activity: null, definitions: [], misses: 0, isLeft: false, problem: null, acting: null, line: Promise.resolve(), stopper: new AbortController() }
    // 放下的时候，不管它停在哪一步都马上回来
    const left = new Promise((resolve) => { run.release = resolve })
    this.run = run
    const limit = later(() => this.#giveUp(run, t('办了半个小时还没办完，先停下了')), this.times.runMs)
    let text = null
    try {
      const work = this.#carryOn(run)
      work.catch(() => {})
      text = await Promise.race([work, left])
    } catch (error) { run.problem ??= error }
    clearTimeout(limit)
    const isDone = !run.isLeft && !run.problem
    if (!run.isLeft) this.#leave(run)
    // 手上正做着的那一步等它做完，记下来，免得下次以为没做
    await run.acting?.catch(() => {})
    this.run = null
    try { if (isDone) this.onSettled(this.shelf.add(id, { kind: 'finished', text })); else if (run.problem) this.#stumble(id, run.problem) } catch (error) { this.log(`交代的事 ${id} 没记上：${error.message}`) }
    this.shell.changed()
    this.#tell()
    this.#next()
  }

  #giveUp(run, reason) {
    run.problem = new Hopeless(reason)
    this.#drop(run)
  }

  /** 没接上：先隔一会儿再试，试够了才算没办成 */
  #stumble(id, error) {
    this.log(`交代的事 ${id} 断了：${error.message}`)
    const task = this.shelf.find(id)
    if (!task || isOver(task)) return
    const wait = error instanceof Hopeless || error.isHopeless ? undefined : this.times.retryMs[task.starts - 1]
    if (wait === undefined) { this.onSettled(this.shelf.add(id, { kind: 'failed', text: error.message })); return }
    this.naps.set(id, later(() => { this.#wake(id); this.#next() }, wait))
  }

  // —— 办一件 ——

  async #carryOn(run) {
    const task = this.shelf.add(run.id, { kind: 'started' })
    this.shell.changed()
    // 一开始办，核心自己就倒下的，也不能没完没了
    if (task.starts > this.times.retryMs.length + 1) throw new Hopeless(t('试了几次都中途断掉，先停下了'))
    // 上次正好断在动手的那一下，不知道做没做成。只是查东西的重来就好，会改东西的先问你，说过“以后都行”的也一样
    const question = task.broken && (task.broken.question ?? task.broken.again)
    if (question) await this.#ask(run, { ...task.broken, question }, true)
    const { pending } = this.shelf.find(run.id)
    if (pending?.answer && !run.isLeft) await this.#start(run, pending)
    if (run.isLeft) return ''
    return this.#talk(run)
  }

  async #talk(run) {
    const task = this.shelf.find(run.id)
    let setup
    try { setup = await this.shell.prepare(run.id, task.owner?.id ?? null, task) } catch (error) { throw new Hopeless(error.message) }
    if (run.isLeft) return ''
    if (setup.isAway) throw new Error('桌面上已经换了人，等一会儿再看')
    const { brain, person, definitions, ...rest } = setup
    run.definitions = definitions.filter(({ name }) => isUsable(name, task))
    const server = brain.kind === 'claude-code' ? this.pipe?.command ?? null : null
    if (brain.kind === 'claude-code' && !server) throw new Error(t('工具通道没打开，办不了事'))
    // 没填密钥、没填模型名这些，再试也没用
    const open = (options) => { try { return this.open(options) } catch (error) { throw new Hopeless(error.message) } }
    run.session = open({
      ...rest, brain, system: taskPrompt(person), fetch: this.fetch, onUsage: (used) => this.shell.used?.(used), maxRounds: MAX_STEPS + 10, needsTools: true,
      tools: { server, definitions: run.definitions, call: (name, args) => this.#take(run, name, args) },
    })
    return run.session.send(taskMessage(this.shelf.find(run.id), new Date(this.now())))
  }

  /** Claude Code 走通道来，也归到正在办的这件；换了一件以后，旧的那头办不了事 */
  #host() {
    const desk = this
    return {
      get ticket() { return desk.run?.ticket ?? null },
      get definitions() { return desk.run?.definitions ?? [] },
      call: async (name, args, ticket) => (desk.run && desk.run.ticket === ticket ? desk.#take(desk.run, name, args) : { text: '这件事已经停了', isError: true }),
    }
  }

  /** 模型可能一次要用好几样，一样一样来 */
  #take(run, name, args) {
    const turn = run.line.then(() => this.#use(run, name, args ?? {}))
    run.line = turn.catch(() => {})
    return turn
  }

  async #use(run, name, args) {
    const over = { text: '这件事已经停了', isError: true }
    if (run.isLeft) return over
    const task = this.shelf.find(run.id)
    if (task.steps.length + run.misses >= MAX_STEPS) {
      run.misses += 1
      if (run.misses > MAX_STEPS + 3) this.#giveUp(run, t('试了太多次都没办完，先停下了'))
      return { text: '用工具的次数到上限了，不能再用。现在就收尾：办成了什么、还差什么，照实告诉对方。', isError: true }
    }
    const at = this.now()
    let job
    try {
      if (!isUsable(name, task)) throw new Error(`办这件事时没有「${name}」这个工具`)
      job = await this.shell.look(name, args, { isTainted: task.isTainted, at, owner: task.owner?.id ?? null })
    } catch (error) {
      run.misses += 1
      return { text: `没做成：${error.message}`, isError: true }
    }
    if (run.isLeft) return over
    const call = { id: randomUUID(), at, name, args, question: job.question ?? null, again: job.again ?? null, activity: job.activity ?? null }
    // 你在定时里设过写笔记不用再问的。断在动手那一下的，接着办时还是会问
    if (!call.question || (name === 'add_note' && task.canNote)) return this.#start(run, call)
    await this.#ask(run, call)
    const { pending } = this.shelf.find(run.id)
    return run.isLeft || !pending?.answer ? over : this.#start(run, pending)
  }

  /** 弹卡片等你。等久了就先放下这件，去办后面的 */
  async #ask(run, call, isAgain = false) {
    this.shelf.add(run.id, { kind: 'waiting', call, isAgain })
    run.activity = null
    this.shell.changed()
    const isAnswered = await this.#beating(run, new Promise((resolve) => {
      const timer = later(() => resolve(false), this.times.holdMs)
      run.waiter = () => { clearTimeout(timer); resolve(true) }
    }))
    run.waiter = null
    if (!isAnswered && !run.isLeft) this.#leave(run)
  }

  #start(run, call) {
    run.acting = this.#act(run, call)
    return run.acting
  }

  /** 点了头、或者本来就不用问的，去做；动手之前先记一笔 */
  async #act(run, { answer = null, isAgain = false, ...call }) {
    const { isTainted, title, owner, place } = this.shelf.find(run.id)
    const label = call.question?.title ?? call.activity ?? call.name
    if (answer === 'declined') {
      const text = isAgain ? '上次正好断在这一步，对方看过之后说不用再做，当它已经办过了' : '对方点了“不用”，别再试'
      this.shelf.add(run.id, { kind: 'did', call, text, label, isError: true })
      return { text, isError: true }
    }
    this.shelf.add(run.id, { kind: 'doing', call })
    run.activity = call.activity
    this.shell.changed()
    const outcome = await this.#beating(run, this.shell.run(call.name, call.args, { step: call.id, isTainted, at: call.at, approved: call.question, isAlways: answer === 'always', title, owner: owner?.id ?? null, place, signal: run.stopper.signal })
      .catch((error) => ({ text: `没做成：${error.message}`, isError: true })))
    const { text, isError = false, isOutside = false } = outcome
    // 被叫停的说不准做没做成，不记成做过。以后接着办时，和断电一样先问你
    if (isError && run.stopper.signal.aborted) return { text, isError }
    this.shelf.add(run.id, { kind: 'did', call, text, label: outcome.label ?? label, isError, isOutside })
    run.activity = null
    this.shell.changed()
    return { text, isError }
  }

  async #beating(run, work) {
    const beat = setInterval(() => run.session?.keepAlive?.(), this.times.beatMs).unref()
    try { return await work } finally {
      clearInterval(beat)
      run.session?.keepAlive?.()
    }
  }

  // —— 告诉你 ——

  /** 补办的说清楚本来该几点 */
  #said({ state, text, lateFrom }) { return state === 'done' && lateFrom ? `${t('（{time} 那会儿电脑没开，刚补上）', { time: clockLabel(lateFrom) })}\n${text}` : text }

  /** 办完的、没办成的说一声。桌宠那边记下了才算说过，没记下的下次打开再说 */
  async #tell() {
    for (const task of this.shelf.all.filter((one) => isOver(one) && !one.isTold && !this.telling.has(one.id) && this.#isMine(one))) {
      this.telling.add(task.id)
      try {
        await this.shell.report({ id: task.id, title: task.title, brief: task.brief, isDone: task.state === 'done', text: this.#said(task), steps: task.steps.map(({ label, isError }) => ({ label, isError })), isTainted: task.isTainted, owner: task.owner?.id ?? null })
        this.shelf.add(task.id, { kind: 'told' })
      } catch (error) { this.log(`「${task.id}」的结果没说出去：${error.message}`) } finally { this.telling.delete(task.id) }
    }
  }
}
