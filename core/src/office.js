import path from 'node:path'
import { Looks } from './look/looks.js'
import { WorkLog } from './look/worklog.js'
import { ScheduleBook } from './schedule/book.js'
import { Planner, isScheduleID, isScheduleTool } from './schedule/planner.js'
import { TaskDesk } from './task/desk.js'
import { isChatTool } from './task/offer.js'
import { TaskShelf } from './task/shelf.js'
import { t } from './words.js'

/**
 * 桌宠用的就是它：交代的事（`tasks`）、定时（`planner`）、只看不改的几样（`looks`）合在一起。
 * `shell` 见 `TaskDesk`，多一样 `remind({ text })`：到点叫你一声。`folder` 是东西记在哪
 */
export class Office {
  constructor({ folder, shell, fetch = globalThis.fetch, log = () => {}, now = Date.now, planTimes, ...more }) {
    this.shell = shell
    this.looks = new Looks({ worklog: new WorkLog({ file: path.join(folder, 'worklog.jsonl'), log, now }), fetch, now })
    this.tasks = new TaskDesk({ shelf: new TaskShelf({ folder, log, now }), shell: this.#withLooks(shell), fetch, log, now, onSettled: (task) => this.planner.settled(task), ...more })
    this.planner = new Planner({ book: new ScheduleBook({ file: path.join(folder, 'schedules.json'), log, now }), tasks: this.tasks, shell, fetch, log, now, times: planTimes })
  }

  /** 核心自己就能办的几样，不用去问桌宠 */
  #withLooks(shell) {
    const { looks } = this
    return {
      ...shell,
      prepare: async (id, owner, { place }) => { const setup = await shell.prepare(id, owner); return setup.isAway ? setup : { ...setup, definitions: [...setup.definitions, ...looks.definitions({ place })] } },
      look: async (name, args, how) => (looks.has(name) ? { question: null, activity: looks.activity(name) } : shell.look(name, args, how)),
      run: async (name, args, { place, ...how }) => (looks.has(name) ? { text: await looks.run(name, args, { place, signal: how.signal }) } : shell.run(name, args, how)),
      report: (result) => shell.report(result), used: (used) => shell.used?.(used), changed: () => shell.changed(),
    }
  }

  async start() {
    await this.tasks.start()
    // 还没开好就又关了的，别再看钟
    if (this.tasks.isOpen) this.planner.start()
  }

  close() {
    this.planner.stop()
    this.tasks.close()
  }

  /** 桌面上的是谁、每天几件、到点要不要先问、桌宠那边多出来的工具；没给的不变 */
  change({ perDay, owner, asksFirst, extras }) {
    this.planner.change({ owner, asksFirst, extras })
    this.tasks.change({ perDay, owner })
  }

  forget(owner) { this.tasks.forget(owner) }
  /** 编程助手跑完了一件 */
  worked(job) { this.looks.worklog.add(job) }

  // —— 聊天时她能用的 ——

  get chatTools() { return [...this.tasks.chatTools, ...this.planner.chatTools, ...this.looks.definitions()] }

  /** 先看要不要弹卡片：`{ question, activity }`；填得不对就抛错 */
  async check(name, args, { isTainted = false } = {}) {
    if (this.looks.has(name)) return { question: null, activity: this.looks.activity(name) }
    if (isScheduleTool(name)) return { question: await this.planner.question(name, args, { isTainted }), activity: t('正在记下来…') }
    // 聊天里有外面来的内容时，可能是它在使唤她，先问你
    const detail = [args?.title, args?.brief].filter((value) => typeof value === 'string').join('\n')
    return { question: name === 'start_task' && isTainted ? { title: t('在后台办一件事'), detail } : null, activity: t('正在记下来…') }
  }

  /** 返回 `{ text, isError, isOutside, note? }`；`note` 是要在聊天里留的一行 */
  async use(name, args, { isTainted = false } = {}) {
    if (isChatTool(name)) return this.tasks.use(name, args, { isTainted })
    try {
      if (this.looks.has(name)) return { text: await this.looks.run(name, args), isError: false, isOutside: false }
      if (isScheduleTool(name)) return { isError: false, ...await this.planner.use(name, args, { isTainted }) }
      throw new Error(`没有「${name}」这个工具`)
    } catch (error) { return { text: `没做成：${error.message}`, isError: true, isOutside: false } }
  }

  // —— 你点的 ——

  answer(id, call, answer) { if (isScheduleID(id)) this.planner.answer(id, call, answer !== 'declined'); else this.tasks.answer(id, call, answer) }
  stop(id) { if (isScheduleID(id)) this.planner.decline(id); else this.tasks.stop(id) }
  retry(id) { this.tasks.retry(id) }
  dismiss(id) { this.tasks.dismiss(id) }

  /** 「定时」那一页上的操作；不对就抛错，把原因给你看 */
  arrange({ action, id = null, form, isOn, when, city }) {
    const actions = {
      save: () => this.planner.save(id, form), remove: () => this.planner.remove(id), turn: () => this.planner.turn(id, isOn), run: () => this.planner.runNow(id),
      timing: () => this.planner.timing(when), places: () => this.planner.choosePlaces(city),
    }
    if (!Object.hasOwn(actions, action)) throw new Error(`没有「${action}」`)
    return actions[action]() ?? null
  }

  /** 给界面的：要你点头的定时排在前面，和办着的事放在一起 */
  view() { return { tasks: [...this.planner.asks, ...this.tasks.view()], schedule: this.planner.view() } }
}
