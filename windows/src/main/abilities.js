import { EventEmitter } from 'node:events'
import { t } from '../core/lang.js'
import { MAX_OPEN, kept, weigh } from '../core/outside.js'
import { READ_SKILL, calledSkill, skillLines } from '../core/skills.js'
import { ToolError, visible } from '../core/tools.js'

/** 「本事」：你接的外面的工具，加上你教的做法。「动手帮忙」关着时全停。事件：change（她会的变了）、state（连接情况变了） */
export class Abilities extends EventEmitter {
  constructor({ outside, shelf, isOn }) {
    super()
    Object.assign(this, { outside, shelf, isOn })
    outside.on('change', () => this.emit('change'))
    outside.on('state', () => this.emit('state'))
  }

  /** 自带工具以外，这段对话还能用的 */
  definitions() { return this.isOn() ? [...(this.shelf.active.length ? [READ_SKILL] : []), ...this.outside.definitions()] : [] }

  /** 定时的事里能挑的 */
  extras() { return this.isOn() ? [...(this.shelf.active.length ? [{ name: READ_SKILL.name, label: t('翻教过的做法'), detail: t('只读说明，不运行里面的脚本') }] : []), ...this.outside.extras()] : [] }

  /** 写进提示词的 */
  briefing() { return this.isOn() ? { skills: skillLines(this.shelf.active), hasOutside: this.outside.definitions().length > 0 } : {} }

  /** 认得的工具返回怎么办，不认得返回 null */
  job(name, args, context) {
    if (!this.isOn()) return null
    return name === READ_SKILL.name ? this.#lookUp(args) : this.outside.job(name, args, context)
  }

  #lookUp(args) {
    const [name, file] = [args?.name, args?.file].map((value) => visible(typeof value === 'string' ? value : '').trim().replace(/^\//, ''))
    if (!name) throw new ToolError('缺少参数 name')
    return {
      question: null, activity: t('正在翻「{name}」…', { name }),
      // 做法也是别处拿来的文字，一样算外面的内容
      isOutside: true,
      run: async () => { const text = this.shelf.read(name, file); return { text, plain: file ? text : this.shelf.body(name) } },
      trace: ({ plain }) => ({ text: t('翻了「{name}」', { name }), sent: file || t('{name} 的说明', { name }), got: kept(plain) }),
    }
  }

  /** 聊天里打了 `/名字`：直接把正文附在这句话后面 */
  called(raw) {
    const found = this.isOn() ? calledSkill(raw, this.shelf.active) : null
    if (!found) return null
    const { name } = found.skill
    try { return `对方点名要用这个做法。\n${this.shelf.read(name)}` } catch { return `对方点名要用「${name}」这个做法，可它的文件读不出来了。照实说，让对方在「设置 → 本事」里重新教一遍。` }
  }

  // —— 你教的做法 ——

  /** 教到一半没成的，前面教会的也算数 */
  teach(names) { try { return this.shelf.addFound(names) } finally { this.emit('change') } }
  teachFolder(folder) { const name = this.shelf.addFolder(folder); this.emit('change'); return name }
  changeSkill(name, changes) { this.shelf.change(name, changes); this.emit('change') }
  forgetSkill(name) { this.shelf.remove(name); this.emit('change') }

  // —— 给页面看的 ——

  view() {
    const { outside, shelf } = this
    const definitions = [...(shelf.active.length ? [READ_SKILL] : []), ...outside.definitions()]
    return {
      servers: outside.view(), skills: shelf.skills.map(({ name, summary, on, hasScripts }) => ({ name, summary, on, hasScripts })), openCount: outside.openCount, maxOpen: MAX_OPEN,
      words: weigh(definitions) + skillLines(shelf.active).join('\n').length,
    }
  }

  /** 输入框里打 `/` 时能挑的 */
  get names() { return this.isOn() ? this.shelf.active.map(({ name, summary }) => ({ name, summary: summary.slice(0, 80) })) : [] }
}
