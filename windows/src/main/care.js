import { EMPTY_CARE, acceptCare, addCare, askedCare, careFallback, careMaterial, careSystem, dueCare, pruneCare, removeCare, tidyCare } from '../core/followup.js'
import { ToolError } from '../core/tools.js'
import { readJSON, writeJSON } from './files.js'

/** 惦记清单：聊天里记下的事，到了时候请模型用她的口吻问一句。 */
export class CareKeeper {
  constructor({ paths, ask, log }) {
    Object.assign(this, { file: paths.followUps, ask, log, isAsking: false, isUsable: true, ready: null, rounds: 0 })
    const saved = readJSON(this.file, log)
    this.book = saved ? tidyCare(saved) : EMPTY_CARE
  }

  add(wish, now) {
    const { item, book } = addCare(pruneCare(this.book, now), wish, now)
    this.#save(book)
    return item
  }

  remove(id) { this.#save(removeCare(this.book, id)) }

  /** 正在写的、写好没说的都作废 */
  stop() {
    this.rounds += 1
    this.ready = null
  }

  /**
   * 只在你有空、她能开口时调用，返回该说的话，没有就是 null。
   * 话要请模型写，写好时你可能已经在忙，所以先存着，下次有空再说。
   */
  nextLine({ now, sheet, me, memories }) {
    if (!this.isUsable || this.isAsking) return null
    this.#dropStale(now)
    const { ready } = this
    this.ready = null
    if (ready && this.book.items.some((item) => item.id === ready.item.id)) return this.#say(ready, now)
    const item = dueCare(this.book, now)
    if (item) this.#compose(item, { sheet, me, memories, now: new Date(now) })
    return null
  }

  async #compose(item, { sheet, me, memories, now }) {
    this.isAsking = true
    const { rounds } = this
    let text = null
    try {
      text = acceptCare(await this.ask({ brain: sheet.brain, system: careSystem(sheet) }, careMaterial(item, { memories, me, now })))
    } catch (error) {
      this.log(`惦记的话没写成，用备用的：${error.message}`)
    }
    this.isAsking = false
    if (rounds === this.rounds) this.ready = { item, text: text ?? careFallback(item) }
  }

  #say({ item, text }, now) {
    try { this.#save(askedCare(this.book, item.id, now)) } catch (error) {
      // 存不上就不再问，免得每秒都重复同一句
      this.isUsable = false
      this.log(`惦记清单没存上：${error.message}`)
    }
    return text
  }

  /** 错过太久的不再问，也别留在清单里 */
  #dropStale(now) {
    const next = pruneCare(this.book, now)
    if (next === this.book) return
    try { this.#save(next) } catch (error) { this.log(`惦记清单没存上：${error.message}`) }
  }

  #save(next) {
    if (!this.isUsable) throw new ToolError('惦记清单存不上，检查一下磁盘空间')
    writeJSON(this.file, next)
    this.book = next
  }
}
