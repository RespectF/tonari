import { momentLabel } from '../core/days.js'
import { afterHour, askingHour, careLines, whenOf } from '../core/followup.js'
import { t } from '../core/lang.js'
import { addNote, removeNote } from '../core/memory.js'
import { addTimer, cancelTimer, describeTimers, fireTimers, tidyTimers } from '../core/timers.js'
import { ToolError, notesFolder, spoken } from '../core/tools.js'
import { readJSON, writeJSON } from './files.js'

const placeOf = ({ name }) => `${t('文档')}\\${notesFolder()}\\${name}`

/** 她自己就能办的事：定提醒、记事、惦记、写笔记。不碰别的程序，也不出本机。 */
export class Errands {
  /** `note(文字)`：办成了由程序在聊天里留一条，不靠她自己说，免得背着你改 */
  constructor({ paths, memory, care, notebook, settings, note, log }) {
    Object.assign(this, { paths, memory, care, notebook, settings, note, log })
    this.timers = tidyTimers(readJSON(paths.timers, log))
  }

  #saveTimers(next) {
    writeJSON(this.paths.timers, next)
    this.timers = next
  }

  /** 到点的提醒；没有就是空的 */
  due(now) {
    const { due, timers } = fireTimers(this.timers, now)
    if (!due.length) return []
    this.timers = timers
    try { writeJSON(this.paths.timers, timers) } catch (error) { this.log(`提醒没存上：${error.message}`) }
    return due
  }

  /** 看过文件或截图后，里面可能藏着骗她的话：会留下来或删掉东西的事都先问你 */
  question({ name, input }) {
    const find = (list, id, key) => list.find((item) => item.id === id)?.[key] ?? t('编号 {id}', { id })
    const cards = {
      remember: () => [t('记住一件事'), input.text], forget: () => [t('忘掉一件事'), find(this.memory.book.notes, input.id, 'text')],
      follow_up: () => [t('记下来，到时候问你'), `${input.about}\n${afterHour(input.day, askingHour(input.hour))}`], drop_follow_up: () => [t('不再惦记一件事'), find(this.care.book.items, input.id, 'about')],
      set_timer: () => [t('定一个提醒'), t('{time}后：{text}', { time: spoken(input.minutes), text: input.text })], cancel_timer: () => [t('取消一个提醒'), find(this.timers, input.id, 'text')],
    }
    if (!cards[name]) return null
    const [title, detail] = cards[name]()
    return { title, detail }
  }

  /** 不归这里管的返回 null */
  run({ name, input }, now) {
    const jobs = {
      set_timer: () => this.#setTimer(input.text, input.minutes, now), list_timers: () => describeTimers(this.timers, now), cancel_timer: () => this.#cancel(input.id),
      remember: () => this.#remember(input.text, now), forget: () => this.#forget(input.id), follow_up: () => this.#follow(input, now), drop_follow_up: () => this.#drop(input.id),
      add_note: () => this.#write(input, now), add_todo: () => this.#todo(input, now),
    }
    return jobs[name]?.() ?? null
  }

  #setTimer(text, minutes, now) {
    return this.#keep(addTimer(this.timers, text, minutes, now))
  }

  #keep({ timer, timers }) {
    this.#saveTimers(timers)
    this.note(`⏰ ${t('{time} 提醒：{text}', { time: momentLabel(timer.dueAt), text: timer.text })}`)
    return `记下了，编号 ${timer.id}，${momentLabel(timer.dueAt)} 提醒`
  }

  #cancel(id) {
    const timers = cancelTimer(this.timers, id)
    const { text } = this.timers.find((item) => item.id === id)
    this.#saveTimers(timers)
    this.note(`⏰ ${t('已取消提醒：{text}', { text })}`)
    return '已取消'
  }

  #remember(text, now) {
    if (!this.settings().memory) throw new ToolError('对方关掉了长期记忆')
    const before = this.memory.book
    this.memory.edit((book) => addNote(book, text, now))
    if (this.memory.book === before) return '这件事已经记着了'
    this.note(`📒 ${t('已记住：{text}', { text })}`)
    return '记下了'
  }

  #forget(id) {
    const found = this.memory.book.notes.find((item) => item.id === id)
    if (!found) throw new ToolError(`没有编号 ${id} 的记忆`)
    this.memory.edit((book) => removeNote(book, id))
    this.note(`📒 ${t('已忘掉：{text}', { text: found.text })}`)
    return '忘掉了'
  }

  #follow(input, now) {
    if (!this.settings().care) throw new ToolError('对方关掉了「惦记我提过的事」')
    const item = this.care.add(input, now)
    this.note(`📌 ${t('会惦记着：{about}，{when}问你', { about: item.about, when: whenOf(item) })}`)
    return `记下了，编号 ${item.id}，${whenOf(item)}你会主动问`
  }

  #drop(id) {
    const found = this.care.book.items.find((item) => item.id === id)
    if (!found) throw new ToolError(`惦记清单里没有编号 ${id}`)
    this.care.remove(id)
    this.note(`📌 ${t('不惦记了：{about}', { about: found.about })}`)
    return '去掉了'
  }

  #write({ title, content }, now) {
    const file = this.notebook.addNote(title, content, now)
    this.note(`📝 ${t('写好了：{place}', { place: placeOf(file) })}`)
    return `已写进 ${file.path}`
  }

  #todo({ title, minutes_from_now: minutes }, now) {
    // 先看提醒定不定得下，免得待办写进去了却报没做成
    const planned = minutes === undefined ? null : addTimer(this.timers, title, minutes, now)
    const file = this.notebook.addTodo(title, now)
    this.note(`📝 ${t('加进了 {place}：{title}', { place: placeOf(file), title })}`)
    return `已加进 ${file.path}${planned ? `。${this.#keep(planned)}` : ''}`
  }

  get careLines() { return careLines(this.care.book) }
}
