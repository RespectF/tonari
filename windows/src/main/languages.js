import path from 'node:path'
import { pickLanguage, setLanguage } from '../core/lang.js'
import { readJSON } from './files.js'

/** 按设置换语言。文字表是程序自带的；`preferred()` 是系统里排好顺序的语言 */
export class Languages {
  constructor({ folder, preferred = () => [], log = () => {} }) { Object.assign(this, { folder, preferred, log }) }

  use(choice) {
    const id = pickLanguage(choice, this.preferred())
    const table = id === 'zh-Hans' ? {} : readJSON(path.join(this.folder, `${id}.json`), this.log, { isOurs: true })
    if (!table) this.log(`没有 ${id} 的文字表，先用简体中文`)
    setLanguage(id, table ?? {})
    return id
  }
}
