import { EventEmitter } from 'node:events'
import { addUsage, summarizeUsage, tidyUsage } from '../core/usage.js'
import { readList, writeJSON } from './files.js'

/** 用自己的模型 API 时的用量账本。事件：change */
export class UsageBook extends EventEmitter {
  constructor({ file, log = () => {}, now = Date.now }) {
    super()
    Object.assign(this, { file, log, now, rows: readList(file, tidyUsage, log) })
  }

  /** 存不上也照常聊天，只是少记一笔 */
  add(record) {
    this.rows = addUsage(this.rows, record, this.now())
    try { writeJSON(this.file, this.rows) } catch (error) { this.log(`用量没存上：${error.message}`) }
    this.emit('change')
  }

  view() { return summarizeUsage(this.rows, this.now()) }
}
