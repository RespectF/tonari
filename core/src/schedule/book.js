import fs from 'node:fs'
import { tidyPlace } from '../look/weather.js'
import { tidyWhen } from './when.js'

/** 每件最多留这么多次记录 */
const MAX_HISTORY = 6
/** 真能当时间用的。手改过的文件里可能写着天文数字 */
const isMoment = (value) => typeof value === 'number' && !Number.isNaN(new Date(value).getTime())
/** 还没办完的那次不管多久以前都留着，不然认不出上一次还没完 */
const trimmed = (history) => history.filter((entry, index) => index < MAX_HISTORY || entry.state === 'queued')
const isText = (value) => typeof value === 'string' && value !== ''

/** 从文件里读回来的一件；缺了要紧的就不要，返回 null */
function revive(raw) {
  if (!isText(raw?.id) || !['task', 'remind'].includes(raw.kind) || !isText(raw.title) || !isText(raw.brief) || !isMoment(raw.since)) return null
  try {
    return {
      id: raw.id, kind: raw.kind, title: raw.title, brief: raw.brief, when: tidyWhen(raw.when), uses: (Array.isArray(raw.uses) ? raw.uses : []).filter(isText), canNote: raw.canNote === true, place: tidyPlace(raw.place),
      mode: ['ask', 'go'].includes(raw.mode) ? raw.mode : null, owner: isText(raw.owner?.id) ? { id: raw.owner.id, name: String(raw.owner.name ?? '') } : null,
      // 没说清楚的，按碰过外面的内容算
      isTainted: raw.isTainted !== false, isOn: raw.isOn === true, since: raw.since, ranOn: isText(raw.ranOn) ? raw.ranOn : null, createdAt: isMoment(raw.createdAt) ? raw.createdAt : raw.since,
      pending: isText(raw.pending?.id) && isMoment(raw.pending.due) && isMoment(raw.pending.at) ? raw.pending : null, history: trimmed((Array.isArray(raw.history) ? raw.history : []).filter((entry) => isMoment(entry?.at))),
    }
  } catch { return null }
}

/** 定好的都在一个文件里。改一次整个换一遍：先写到旁边再换过来，写到一半断电也还是旧的那份 */
export class ScheduleBook {
  constructor({ file, log = () => {}, now = Date.now }) {
    Object.assign(this, { file, log, items: [] })
    if (!fs.existsSync(file)) return
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')).items
      const items = saved.map(revive)
      if (items.includes(null)) { log(`定时里有 ${items.filter((one) => !one).length} 件看不懂，原来那份留了底`); this.#keep(now()) }
      this.items = items.filter(Boolean)
    } catch (error) {
      log(`定时读不出来，原来那份留了底：${error.message}`)
      this.#keep(now())
    }
  }

  /** 留底，免得下次存的时候把它盖掉 */
  #keep(now) { try { fs.copyFileSync(this.file, this.file.replace(/\.json$/, `.broken-${now}.json`)) } catch (error) { this.log(`留底没成：${error.message}`) } }

  find(id) { return this.items.find((item) => item.id === id) ?? null }

  /** 没写进去就抛错，手上的也还是原来的 */
  #save(items) {
    const draft = `${this.file}.tmp`
    fs.writeFileSync(draft, JSON.stringify({ items }, null, 1), { mode: 0o600, flush: true })
    fs.renameSync(draft, this.file)
    this.items = items
  }

  put(item) {
    const next = { ...item, history: trimmed(item.history) }
    this.#save(this.find(item.id) ? this.items.map((one) => (one.id === item.id ? next : one)) : [...this.items, next])
    return next
  }

  drop(id) { this.#save(this.items.filter((item) => item.id !== id)) }
}
