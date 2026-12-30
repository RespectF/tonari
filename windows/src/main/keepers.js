import { WRITING_HOUR, acceptDiary, diaryMaterial, diarySystem, dueLog, isTodays, isWorthWriting, recordEvent } from '../core/diary.js'
import { EMPTY_BOOK, MEMORY_SYSTEM, WORTH_TIDYING, applyTidying, describeChanges, freshLines, markTidied, memoryMaterial } from '../core/memory.js'
import { readDiary, readJSON, saveDiary, writeJSON } from './files.js'

const RETRY_MS = 30 * 60_000
const QUIET_MS = 180_000

/** 每晚 22 点写一篇，关机错过的下次补上。 */
export class DiaryKeeper {
  constructor({ paths, ask, log }) {
    Object.assign(this, { paths, ask, log, isWriting: false, retryAt: 0, unread: null, unsaved: 0, rounds: 0 })
    const saved = readJSON(paths.dayLog, log)
    this.logs = Array.isArray(saved) ? saved : []
  }

  entries(character) { return readDiary(this.paths.diary(character)) }

  record(event, now = new Date()) {
    this.logs = recordEvent(this.logs, event, now)
    // 用电脑的时长每秒加一次，攒一分钟再写盘
    this.unsaved = event.kind === 'active' ? this.unsaved + event.seconds : 60
    if (this.unsaved >= 60) this.save()
  }

  save() {
    this.unsaved = 0
    try { writeJSON(this.paths.dayLog, this.logs) } catch (error) { this.log(`当天记录没存上：${error.message}`) }
  }

  /** 不写日记了：攒着的当天记录清掉，正在写的那篇作废 */
  forget() {
    this.rounds += 1
    this.logs = []
    this.save()
  }

  /** 该写就写；写好了返回 true */
  async tryWriting({ now, idleSeconds, character, sheet, me, brain, history }) {
    if (this.isWriting || now.getTime() < this.retryAt || idleSeconds < 20) return false
    const log = dueLog(this.logs, now)
    if (!log) return false
    const earlier = this.entries(character)
    if (earlier.some((entry) => entry.day === log.day) || !isWorthWriting(log, history)) {
      this.#drop(log.day)
      return false
    }
    this.isWriting = true
    const { rounds } = this
    try {
      const text = acceptDiary(await this.ask({ brain, system: diarySystem(sheet, me) }, diaryMaterial({ log, character, history, earlier })))
      if (rounds !== this.rounds) return false
      if (!text) throw new Error('写出来的长度不对')
      saveDiary(this.paths.diary(character), { day: log.day, text })
      this.#drop(log.day)
      this.unread = { character, day: log.day, isAnnounced: false, isToday: isTodays(log.day, now) }
      return true
    } catch (error) {
      this.retryAt = Date.now() + RETRY_MS
      this.log(`日记没写成：${error.message}`)
      return false
    } finally {
      this.isWriting = false
    }
  }

  #drop(day) {
    this.logs = this.logs.filter((log) => log.day !== day)
    this.save()
  }
}

/** 长期记忆：聊天攒多了请模型整理一次，你也可以在设置里直接改。 */
export class MemoryKeeper {
  constructor({ paths, ask, log }) {
    Object.assign(this, { paths, ask, log, isTidying: false, retryAt: 0, edits: 0 })
    const saved = readJSON(paths.memory, log)
    this.book = Array.isArray(saved?.notes) ? { ...EMPTY_BOOK, ...saved } : EMPTY_BOOK
  }

  /** 正在整理的那次作废 */
  cancel() { this.edits += 1 }

  /** 你亲手改的 */
  edit(change) {
    this.edits += 1
    this.#save(change(this.book))
  }

  #save(next) {
    if (next === this.book) return
    writeJSON(this.paths.memory, next)
    this.book = next
  }

  /** 安静 3 分钟、攒够新话才整理；返回改了什么，没改返回 null */
  async tryTidying({ now, character, history, me, brain }) {
    const last = history.at(-1)?.date
    if (this.isTidying || now.getTime() < this.retryAt || !last || now.getTime() - last < QUIET_MS) return null
    const lines = freshLines(this.book, character, history)
    if (lines.length < (now.getHours() >= WRITING_HOUR ? 1 : WORTH_TIDYING)) return null
    this.isTidying = true
    const { edits } = this
    try {
      const reply = await this.ask({ brain, system: MEMORY_SYSTEM }, memoryMaterial({ lines, book: this.book, me, now }))
      // 整理期间你改过，这次就作废，免得把旧的写回来
      if (edits !== this.edits) return null
      const next = applyTidying(reply, this.book, now.getTime())
      if (!next) throw new Error('整理结果读不懂')
      const news = describeChanges(this.book, next)
      this.#save(markTidied(next, character, last))
      return news
    } catch (error) {
      this.retryAt = Date.now() + RETRY_MS
      this.log(`记忆没整理成：${error.message}`)
      return null
    } finally {
      this.isTidying = false
    }
  }
}
