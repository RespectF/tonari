import fs from 'node:fs'
import path from 'node:path'
import { after, isOver, replay } from './record.js'

const DAY = 86_400_000
/** 办完的留这么多天，最多留这么多件 */
const [KEEP_MS, KEEP_COUNT] = [30 * DAY, 50]
const ENDING = '.jsonl'
const ID = /^t[0-9a-z]{1,20}$/

/** 每件事一个文件，一行一条记录，只往后加。写完落盘了才算数 */
export class TaskShelf {
  constructor({ folder, log = () => {}, now = Date.now }) {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
    Object.assign(this, { folder, log, now, tasks: new Map() })
    for (const name of fs.readdirSync(folder).filter((name) => name.endsWith(ENDING)).sort()) this.#load(name.slice(0, -ENDING.length))
    this.#tidy()
  }

  #file(id) { return path.join(this.folder, `${id}${ENDING}`) }

  #load(id) {
    if (!ID.test(id)) return
    try {
      const lines = fs.readFileSync(this.#file(id), 'utf8').split('\n')
      // 断电时最后一行可能只写了一半，这条不算；后面再写时另起一行
      const events = lines.flatMap((line) => { try { return line ? [JSON.parse(line)] : [] } catch { return [] } })
      if (lines.at(-1) !== '') fs.appendFileSync(this.#file(id), '\n')
      const task = replay(events)
      if (task?.id === id) this.tasks.set(id, task); else this.log(`${id} 的记录看不懂，没有用上`)
    } catch (error) { this.log(`${id} 的记录读不出来：${error.message}`) }
  }

  #tidy() {
    const settled = this.all.filter((task) => isOver(task) && task.isTold).sort((one, other) => other.createdAt - one.createdAt)
    for (const [index, task] of settled.entries()) {
      if (index < KEEP_COUNT && this.now() - task.createdAt < KEEP_MS) continue
      fs.rmSync(this.#file(task.id), { force: true })
      this.tasks.delete(task.id)
    }
  }

  /** 按交代的先后 */
  get all() { return [...this.tasks.values()].sort((one, other) => one.createdAt - other.createdAt || (one.id < other.id ? -1 : 1)) }
  find(id) { return this.tasks.get(id) ?? null }

  create({ title, brief, isTainted, owner = null, ...limits }) {
    const at = this.now()
    let id = `t${at.toString(36)}`
    while (this.tasks.has(id)) id = `${id}x`
    this.tasks.set(id, replay([]))
    return this.#write(id, { kind: 'created', id, title, brief, isTainted, owner, ...limits, at })
  }

  /** 记一条，返回记完之后的样子。没写进去就抛错，这件事也就不能往下办 */
  add(id, event) { return this.#write(id, { ...event, at: this.now() }) }

  #write(id, event) {
    const next = event.kind === 'created' ? replay([event]) : after(this.tasks.get(id), event)
    fs.appendFileSync(this.#file(id), `${JSON.stringify(event)}\n`, { mode: 0o600, flush: true })
    this.tasks.set(id, next)
    return next
  }
}
