import fs from 'node:fs'
import { clockLabel, dateKey, weekdayOf } from '../days.js'

const DAY = 86_400_000
/** 留五周，够写每周、每月的回顾；最多这么多条 */
export const KEEP_DAYS = 35
const MAX_LINES = 5000
const MAX_NAME = 80
const isEntry = (entry) => Number.isFinite(entry?.at) && typeof entry.project === 'string' && entry.project !== '' && Number.isFinite(entry.seconds) && entry.seconds >= 0

const spoken = (seconds) => {
  const minutes = Math.round(seconds / 60)
  if (minutes < 1) return '不到 1 分钟'
  return minutes < 60 ? `${minutes} 分钟` : `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分` : ''}`
}
const total = (entries) => entries.reduce((sum, { seconds }) => sum + seconds, 0)
const groupBy = (entries, key) => [...Map.groupBy(entries, key)]

/** 编程助手跑完的活：哪个项目、几点、跑了多久。没有代码，也没有对话 */
export class WorkLog {
  constructor({ file, log = () => {}, now = Date.now }) {
    Object.assign(this, { file, log, now, entries: [] })
    try {
      const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []
      this.entries = lines.flatMap((line) => { try { const entry = JSON.parse(line); return isEntry(entry) ? [entry] : [] } catch { return [] } })
      if (this.#fresh().length < lines.length) this.#rewrite()
    } catch (error) { log(`干活记录读不出来：${error.message}`) }
  }

  #fresh() { return this.entries.filter(({ at }) => at > this.now() - KEEP_DAYS * DAY).slice(-MAX_LINES) }

  /** 去掉过期的，整个重写一遍。先写到旁边再换过来，写到一半断电也不会丢 */
  #rewrite() {
    this.entries = this.#fresh()
    const draft = `${this.file}.tmp`
    fs.writeFileSync(draft, this.entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''), { mode: 0o600, flush: true })
    fs.renameSync(draft, this.file)
  }

  add({ project, seconds }) {
    const entry = { at: this.now(), project: String(project ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME), seconds: Math.round(Number(seconds)) }
    if (!isEntry(entry)) return
    try {
      this.entries = [...this.entries, entry]
      // 断电时最后一行可能只写了一半，所以每条前面也换行
      fs.appendFileSync(this.file, `\n${JSON.stringify(entry)}\n`, { mode: 0o600 })
      if (this.entries[0].at < this.now() - (KEEP_DAYS + 1) * DAY || this.entries.length > MAX_LINES * 1.1) this.#rewrite()
    } catch (error) { this.log(`干活记录没存上：${error.message}`) }
  }

  /** 最近几天的，按项目理好，给模型看的。1 是只看今天 */
  describe(days) {
    const today = new Date(this.now())
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1)
    const entries = this.entries.filter(({ at }) => at >= from.getTime() && at <= this.now())
    const range = days === 1 ? `今天（${dateKey(today)}）` : `${dateKey(from)} 到 ${dateKey(today)}`
    if (!entries.length) return `${range}：编程助手没有跑完过什么。只记得跑了半分钟以上、她在桌面上时跑完的`
    const projects = groupBy(entries, ({ project }) => project).toSorted(([, one], [, other]) => total(other) - total(one))
    const lines = projects.map(([project, list]) => {
      const byDay = days === 1 ? '' : `。${groupBy(list, ({ at }) => dateKey(new Date(at))).map(([day, some]) => `${day} 周${'一二三四五六日'[weekdayOf(new Date(some[0].at)) - 1]} ${some.length} 次 ${spoken(total(some))}`).join('；')}`
      return `- ${project}：${list.length} 次，共 ${spoken(total(list))}，最后一次 ${days === 1 ? '' : `${dateKey(new Date(list.at(-1).at))} `}${clockLabel(list.at(-1).at)}${byDay}`
    })
    return [`${range}，编程助手跑完了 ${entries.length} 次，共 ${spoken(total(entries))}。按项目：`, ...lines].join('\n')
  }
}
