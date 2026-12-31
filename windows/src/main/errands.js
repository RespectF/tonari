import { askingHour, careLines, whenOf } from '../core/followup.js'
import { addNote, removeNote } from '../core/memory.js'
import { addTimer, cancelTimer, describeTimers, fireTimers, tidyTimers } from '../core/timers.js'
import { NOTES_FOLDER, ToolError, spoken } from '../core/tools.js'
import { readJSON, writeJSON } from './files.js'

const time = (at) => {
  const date = new Date(at)
  const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return date.toDateString() === new Date().toDateString() ? clock : `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${clock}`
}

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
    const find = (list, id, key) => list.find((item) => item.id === id)?.[key] ?? `编号 ${id}`
    const cards = {
      remember: () => ['记住一件事', input.text], forget: () => ['忘掉一件事', find(this.memory.book.notes, input.id, 'text')],
      follow_up: () => ['记下来，到时候问你', `${input.about}\n${input.day} ${askingHour(input.hour)} 点后`], drop_follow_up: () => ['不再惦记一件事', find(this.care.book.items, input.id, 'about')],
      set_timer: () => ['定一个提醒', `${spoken(input.minutes)}后：${input.text}`], cancel_timer: () => ['取消一个提醒', find(this.timers, input.id, 'text')],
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
    this.note(`⏰ ${time(timer.dueAt)} 提醒：${timer.text}`)
    return `记下了，编号 ${timer.id}，${time(timer.dueAt)} 提醒`
  }

  #cancel(id) {
    const timers = cancelTimer(this.timers, id)
    const { text } = this.timers.find((item) => item.id === id)
    this.#saveTimers(timers)
    this.note(`⏰ 已取消提醒：${text}`)
    return '已取消'
  }

  #remember(text, now) {
    if (!this.settings().memory) throw new ToolError('对方关掉了长期记忆')
    const before = this.memory.book
    this.memory.edit((book) => addNote(book, text, now))
    if (this.memory.book === before) return '这件事已经记着了'
    this.note(`📒 已记住：${text}`)
    return '记下了'
  }

  #forget(id) {
    const found = this.memory.book.notes.find((item) => item.id === id)
    if (!found) throw new ToolError(`没有编号 ${id} 的记忆`)
    this.memory.edit((book) => removeNote(book, id))
    this.note(`📒 已忘掉：${found.text}`)
    return '忘掉了'
  }

  #follow(input, now) {
    if (!this.settings().care) throw new ToolError('对方关掉了「惦记我提过的事」')
    const item = this.care.add(input, now)
    this.note(`📌 会惦记着：${item.about}，${whenOf(item)}问你`)
    return `记下了，编号 ${item.id}，${whenOf(item)}你会主动问`
  }

  #drop(id) {
    const found = this.care.book.items.find((item) => item.id === id)
    if (!found) throw new ToolError(`惦记清单里没有编号 ${id}`)
    this.care.remove(id)
    this.note(`📌 不惦记了：${found.about}`)
    return '去掉了'
  }

  #write({ title, content }, now) {
    const file = this.notebook.addNote(title, content, now)
    this.note(`📝 写好了：文档\\${NOTES_FOLDER}\\${file.name}`)
    return `已写进 ${file.path}`
  }

  #todo({ title, minutes_from_now: minutes }, now) {
    // 先看提醒定不定得下，免得待办写进去了却报没做成
    const planned = minutes === undefined ? null : addTimer(this.timers, title, minutes, now)
    const file = this.notebook.addTodo(title, now)
    this.note(`📝 加进了 文档\\${NOTES_FOLDER}\\${file.name}：${title}`)
    return `已加进 ${file.path}${planned ? `。${this.#keep(planned)}` : ''}`
  }

  get careLines() { return careLines(this.care.book) }
}
