import { randomUUID } from 'node:crypto'
import { clockLabel, dateKey, dayLabel } from '../days.js'
import { findPlace, findPlaces, tidyPlace } from '../look/weather.js'
import { t } from '../words.js'
import { formFrom, tidyForm } from './form.js'
import { choicesWith, isScheduleTool, scheduleTools, startersFor } from './offer.js'
import { due, momentText, nextAfter, spokenWhen, timing } from './when.js'

const DAY = 86_400_000
/** 最多定这么多件；只一次的办过之后留一周给你看 */
const [MAX_ITEMS, KEEP_OVER_MS, JITTER_MS] = [10, 7 * DAY, 60_000]
const TIMES = { firstMs: 5_000, tickMs: 30_000 }
const ID = /^s[0-9a-z]{1,20}$/

export const isScheduleID = (id) => ID.test(String(id ?? ''))
const isToday = (at, now) => new Date(at).toDateString() === new Date(now).toDateString()

/**
 * 定时：到点叫你一声，或者到点生成一件事交给 `tasks` 去办。
 *
 * 隔一会儿看一次钟，不靠长倒计时：睡醒、改时区、拨时钟都不会漏办，也不会重办。每件记着上次处理到哪（`since`）、办过的是哪一天（`ranOn`），先记下再动手。
 * `shell.remind({ text, isTainted })` 是到点说一句；`tasks.accept(…)` 是接下一件事，返回编号，接不下就抛错（`why` 是原因）。
 * `asksFirst` 是用的模型到点要不要先问你一声，没单独设过的都照它。`extras` 是桌宠那边多出来的工具
 */
export class Planner {
  constructor({ book, tasks, shell, fetch = globalThis.fetch, log = () => {}, now = Date.now, times = {} }) {
    Object.assign(this, { book, tasks, shell, fetch, log, now, times: { ...TIMES, ...times }, owner: null, asksFirst: true, extras: [], timers: [], places: new Map() })
  }

  // —— 开关 ——

  start() {
    this.stop()
    this.#tidy()
    const tick = () => this.tick()
    this.timers = [setTimeout(tick, this.times.firstMs).unref(), setInterval(tick, this.times.tickMs).unref()]
  }

  stop() {
    this.timers.forEach((timer) => clearTimeout(timer))
    this.timers = []
  }

  change({ owner = this.owner, asksFirst = this.asksFirst, extras = this.extras }) { Object.assign(this, { owner, asksFirst, extras }) }

  #tidy() {
    const now = this.now()
    for (const item of this.book.items) if (this.#isOver(item) && now - item.since > KEEP_OVER_MS) this.book.drop(item.id)
  }

  // —— 看钟 ——

  tick() {
    const now = this.now()
    for (const item of this.book.items) try { this.#check(item, now) } catch (error) { this.log(`定时「${item.id}」没办成：${error.message}`) }
  }

  #check(item, now) {
    // 等你点头只等到当天
    if (item.pending && !isToday(item.pending.at, now)) {
      this.#put(this.#noted({ ...item, pending: null }, { at: item.pending.at, how: item.pending.how, state: 'skipped', why: 'silent' }))
      return this.#check(this.book.find(item.id), now)
    }
    if (!item.isOn) return null
    // 时钟被往后拨过又拨回来的，从现在算起；拨到以后哪天时办过的，不算那天已经办了
    if (item.since > now + JITTER_MS) return this.#check(this.#put({ ...item, since: now, ranOn: item.ranOn > dateKey(new Date(now)) ? null : item.ranOn }), now)
    const { since } = item
    const found = due(item.when, since, now)
    if (found?.skipped) return this.#put(this.#noted({ ...item, since: found.skipped }, { at: found.skipped, state: 'skipped', why: 'away' }))
    if (!found) return null
    const day = dateKey(new Date(found.run))
    // 往西换了时区，同一个钟点当天会再来一次
    if (item.ranOn === day) return this.#put({ ...item, since: found.run })
    return this.#ring({ ...item, since: found.run, ranOn: day }, { due: found.run, how: found.isLate ? 'late' : null })
  }

  #ring(item, { due: time, how }) {
    const now = this.now()
    if (item.kind === 'remind') {
      this.#put(this.#noted(item, { at: now, how, state: 'done' }))
      const text = how === 'late' ? t('{text}（本来是 {time} 的）', { text: item.brief, time: clockLabel(time) }) : item.brief
      this.#say(text, item)
      return
    }
    if (this.#isRunning(item)) { this.#put(this.#noted(item, { at: now, how, state: 'skipped', why: 'busy' })); return }
    if (this.#isMine(item) && this.#modeOf(item) === 'go') this.#launch(item, { due: time, how })
    else this.#put({ ...item, pending: { id: randomUUID(), at: now, due: time, how } })
  }

  #say(text, { isTainted }) { Promise.resolve(this.shell.remind({ text, isTainted })).catch((error) => this.log(`到点没叫成：${error.message}`)) }

  /** 先记下再去办：正好断在中间，宁可少办一次，也不办两次。没接下的返回原因 */
  #launch(item, { due: time, how }) {
    const kept = this.#put({ ...item, pending: null })
    const { title, brief, isTainted, uses, canNote, place } = kept
    let entry = { at: this.now(), how }
    try { entry = { ...entry, state: 'queued', task: this.tasks.accept({ title, brief, isTainted, uses, canNote, place, lateFrom: how === 'late' ? time : null }) } } catch (error) {
      this.log(`定时「${item.id}」没接下：${error.message}`)
      entry = { ...entry, state: 'skipped', why: error.why ?? 'failed', text: error.message }
    }
    this.#put(this.#noted(kept, entry))
    return entry.state === 'skipped' ? this.#whyNot(entry) : null
  }

  /** 办完了、没办成、喊停了，记到那一次上 */
  settled({ id, state, steps, text }) {
    const item = this.book.items.find((one) => one.history.some((entry) => entry.task === id))
    if (!item) return
    this.#put({ ...item, history: item.history.map((entry) => (entry.task === id ? { ...entry, state, count: steps.length, text: state === 'failed' ? text : null } : entry)) })
  }

  #put(item) {
    const next = this.book.put(item)
    this.shell.changed()
    return next
  }

  /** 一直没办完、天天到点天天记一笔的，只留最近那笔 */
  #noted(item, entry) {
    const [last, ...rest] = item.history
    return { ...item, history: [entry, ...(entry.why === 'busy' && last?.why === 'busy' ? rest : item.history)] }
  }

  #isMine({ owner }) { return !owner || !this.owner || owner.id === this.owner.id }
  #modeOf({ mode }) { return mode ?? (this.asksFirst ? 'ask' : 'go') }
  /** 只一次的，处理过那一次就没有以后了 */
  #isOver({ when, since, pending }) { return !pending && nextAfter(when, since) === null }
  /** 记着在办、那边却找不到的，当是停了，免得以后一直不办 */
  #stateOf({ task, state }) { return (task && this.tasks.shelf.find(task)?.state) || (state === 'queued' ? 'stopped' : state) }
  #isRunning(item) { return item.history.some((entry) => entry.task && ['queued', 'running', 'waiting'].includes(this.#stateOf(entry))) }

  // —— 聊天时她用的 ——

  get chatTools() { return scheduleTools(this.extras) }

  /** 要不要先弹卡片，返回卡片或 null；填得不对就抛错。`isTainted`：聊天里有外面来的内容，可能是它在使唤她 */
  async question(name, args, { isTainted }) {
    if (name === 'stop_schedule') {
      const item = this.#named(args?.id)
      return isTainted ? { title: t('去掉一件定时的事'), detail: `${item.title}\n${spokenWhen(item.when)}` } : null
    }
    if (name !== 'set_schedule') return null
    const { item, old } = await this.#planned(args, isTainted)
    if (item.kind === 'remind' && !isTainted && !old) return null
    const rows = this.#rows(item, old)
    return { title: old ? t('改一件定时的事') : t('定一件定时的事'), detail: rows.map(({ name: key, text, more }) => `${key}：${text}${more ? `（${more}）` : ''}`).join('\n'), rows, icon: 'clock', yes: t('好，定下'), no: t('不用') }
  }

  /** 卡片上那几行。名字也会告诉到时候办事的模型，所以要写；内容可能很长，放最后，别把前面几行挤得看不见 */
  #rows(item, old) {
    const changes = old && [old.title !== item.title && t('原来叫「{title}」', { title: old.title }), !old.isOn && t('现在停着，会重新打开'), !this.#isMine(old) && t('原来归{name}，以后归我', { name: old.owner.name })].filter(Boolean)
    const name = { name: t('叫它'), text: item.title, more: changes?.join(t('；')) ?? '' }
    const when = { name: t('什么时候'), text: spokenWhen(item.when), more: t('下次 {day}', { day: dayLabel(nextAfter(item.when, this.now())) }) }
    if (item.kind === 'remind') return [name, when, { name: t('说什么'), text: item.brief, more: '' }]
    const uses = this.choices.filter((one) => item.uses.includes(one.name)).map((one) => {
      const { label } = one
      if (one.name === 'get_weather' && item.place) return t('{label}：{more}', { label, more: item.place.label })
      const isFree = !one.isAsking || (one.canSkip && item.canNote)
      if (!isFree) return t('{label}（{more}）', { label, more: t('每次先问') })
      return one.canSkip || one.isChange ? t('{label}（{more}）', { label, more: t('不用再问') }) : label
    })
    return [
      name, when, { name: t('会用到'), text: uses.join(t('；')) || t('什么都不用，直接说'), more: t('没列的到时候用不了') },
      { name: t('到点以后'), text: this.#modeOf(item) === 'ask' ? t('先问你一声，你点一下再办') : t('直接去办，办好了告诉你'), more: '' }, { name: t('办什么'), text: item.brief, more: '' },
    ]
  }

  /** 照她填的拟一件，还没存。`id` 填了的是改原来那件 */
  async #planned(args, isTainted) {
    const old = args?.id ? this.#named(args.id) : null
    const form = tidyForm(formFrom(args), { known: this.choices.map(({ name }) => name), now: this.now() })
    const place = form.uses.includes('get_weather') ? await this.#placeOf(args?.city, args?.region) : null
    const owner = form.kind === 'task' ? this.owner : null
    // 「写笔记不用再问」是对原来那件事说的；要办的变了，就得你重新选
    const isSame = old && old.kind === form.kind && old.title === form.title && old.brief === form.brief && String(old.uses) === String(form.uses)
    return { old, item: this.#built({ ...form, place, owner, canNote: isSame === true && old.canNote, mode: old?.mode ?? null }, old, isTainted) }
  }

  /** 弹卡片时查过的城市，点头后不用再查一遍，也保证和卡片上写的是同一个 */
  async #placeOf(city, region) {
    const key = JSON.stringify([city, region])
    if (!this.places.has(key)) this.places = new Map([...this.places, [key, await findPlace({ fetch: this.fetch }, city, region)]].slice(-20))
    return this.places.get(key)
  }

  #built(form, old, isTainted) {
    const now = this.now()
    const isSameTime = old && JSON.stringify(old.when) === JSON.stringify(form.when)
    const base = old ? this.#settledUp(old, isSameTime && form.kind === 'task') : { id: this.#newID(now), createdAt: now, history: [], pending: null }
    // 正等你点头的留着，换个编号：之前弹出来的那张写的是旧内容，点了不算
    const pending = base.pending && { ...base.pending, id: randomUUID() }
    return { ...base, ...form, isTainted: isTainted || old?.isTainted === true, isOn: true, since: isSameTime && old.isOn ? old.since : now, ranOn: isSameTime ? old.ranOn : null, pending }
  }

  /** 正等你点头的那次不等了，记一笔 */
  #settledUp(item, isKept = false) { return !item.pending || isKept ? item : { ...this.#noted(item, { at: this.now(), how: item.pending.how, state: 'skipped', why: 'changed' }), pending: null } }

  #newID(now) {
    let id = `s${now.toString(36)}`
    while (this.book.find(id)) id = `${id}x`
    return id
  }

  #named(id) {
    const item = this.book.find(String(id ?? '').trim())
    if (!item) throw new Error('没有这个编号，先用 list_schedules 看看')
    return item
  }

  #add(item) {
    if (this.book.items.filter((one) => one.id !== item.id && !this.#isOver(one)).length >= MAX_ITEMS) throw new Error(t('最多定 {count} 件，先去掉用不上的', { count: MAX_ITEMS }))
    return this.#put(item)
  }

  async use(name, args, { isTainted }) {
    if (name === 'list_schedules') return this.#describe()
    if (name === 'stop_schedule') {
      const item = this.#named(args?.id)
      this.remove(item.id)
      return { text: `「${item.title}」去掉了`, isOutside: item.isTainted, note: `⏰ ${t('不再定时了：{title}', { title: item.title })}` }
    }
    const { item, old } = await this.#planned(args, isTainted)
    const { id, title, when, kind } = this.#add(item)
    const values = { title, time: spokenWhen(when) }
    const after = kind === 'remind' ? '到点你会弹气泡说那句话' : this.#modeOf(item) === 'ask' ? '到点会先弹气泡问对方一声，对方点一下你再办' : '到点你自己去办，办好告诉对方'
    return { text: `${old ? '改好了' : '定好了'}，编号 ${id}，${values.time}，下次 ${momentText(nextAfter(when, this.now()))}。${after}。跟对方说一声就行，现在不用办。`, isOutside: false, note: `⏰ ${old ? t('改好了：{title}，{time}', values) : t('定好了：{title}，{time}', values)}` }
  }

  #describe() {
    const items = this.book.items.filter((item) => !this.#isOver(item))
    const lines = items.map((item) => {
      const time = nextAfter(item.when, this.now())
      const next = item.isOn && time !== null ? `下次 ${momentText(time)}` : '停着'
      const more = item.kind === 'remind' ? `到点说：${item.brief}` : `到点去办：${item.brief}；会用到：${item.uses.join('、') || '不用工具'}${item.place ? `；城市：${item.place.label}` : ''}`
      return `${item.id}「${item.title}」${spokenWhen(item.when)}，${next}。${more}`
    })
    return { text: lines.length ? lines.join('\n') : '还没有定时的事', isOutside: items.some((item) => item.isTainted) }
  }

  // —— 你点的 ——

  /** 到点等你点头的，界面上和办到一半的事放在一起。`say` 是冒泡时说的，点一下气泡就算点头；`needsCard` 的不算，要看过卡片再点 */
  get asks() {
    return this.book.items.filter((item) => item.pending).map((item) => {
      const { id, due: time, how } = item.pending
      const values = { title: item.title, time: clockLabel(time) }
      const isMine = this.#isMine(item)
      const to = [!isMine && t('这件原来归{name}。点了就交给我，以后也由我办，内容会发给我用的模型', { name: item.owner.name }), how === 'late' && t('本来是 {time} 的，那会儿电脑没开', values)].filter(Boolean).join('\n')
      return {
        id: item.id, title: item.title, state: 'waiting', steps: 0, activity: t('到点了，等你点头，今天内都行'), text: null, needsCard: !isMine,
        say: isMine ? how === 'late' ? t('{time} 的「{title}」还没办，现在办吗？', values) : t('{time} 了，「{title}」现在办吗？', values) : t('{time} 了，「{title}」原来归{name}，这次我来办？', { ...values, name: item.owner.name }),
        ask: { id, title: t('现在办「{title}」', values), detail: item.brief, to: to || null, from: t('到点了'), icon: 'clock', yes: t('好，去吧'), no: t('今天算了'), isAgain: false },
      }
    })
  }

  /** `call` 对不上说明是过期的卡片，忽略 */
  answer(id, call, isYes) {
    const item = this.book.find(id)
    if (!item?.pending || item.pending.id !== call) return
    if (isYes) {
      const reason = this.#launch(this.#isMine(item) ? item : { ...item, owner: this.owner }, item.pending)
      if (reason) this.#say(t('「{title}」没办：{reason}', { title: item.title, reason }), item)
    } else this.#put(this.#noted({ ...item, pending: null }, { at: this.now(), how: item.pending.how, state: 'skipped', why: 'declined' }))
  }

  /** 清单上点了叉，和「今天算了」一样 */
  decline(id) { const item = this.book.find(id); if (item?.pending) this.answer(id, item.pending.id, false) }

  // —— 设置里管的 ——

  /** 填表存下来。`form.place` 是你在候选里挑的城市 */
  save(id, form) {
    const old = id ? this.#named(id) : null
    const tidy = tidyForm(form, { known: [...this.choices.map(({ name }) => name), ...(old?.uses ?? [])], now: this.now() })
    const place = tidy.uses.includes('get_weather') ? tidyPlace(form.place) : null
    if (tidy.uses.includes('get_weather') && !place) throw new Error(t('查天气要先选好城市'))
    // 只有看过风险说明、特意选了直接办的才记下来；和默认一样的不记，以后换了模型能跟着变
    const mode = form.mode === this.#modeOf({ mode: null }) || !['ask', 'go'].includes(form.mode) ? null : form.mode
    const owner = tidy.kind === 'task' ? old?.owner ?? this.owner : null
    const built = this.#built({ ...tidy, place, mode, owner }, old, false)
    const kept = this.#add(old ? { ...built, isOn: old.isOn } : built)
    // 正等你点头时改成「直接去办」，这一次也就不用再问
    if (kept.pending && this.#isMine(kept) && this.#modeOf(kept) === 'go') this.#launch(kept, kept.pending)
  }

  remove(id) {
    this.book.drop(id)
    this.shell.changed()
  }

  /** 停着的时候错过的不补 */
  turn(id, isOn) { this.#put({ ...this.#settledUp(this.#named(id)), isOn: isOn === true, since: this.now() }) }

  /** 你说现在办的，不用再问；原来归别的角色的，还是要先说清楚，返回 `{ isAsking }`。没接下就抛错 */
  runNow(id) {
    const item = this.#named(id)
    if (item.kind !== 'task') return { isAsking: false }
    if (this.#isRunning(item)) throw new Error(t('上一次的还没办完'))
    const now = this.now()
    const pending = item.pending ?? { id: randomUUID(), at: now, due: now, how: 'now' }
    if (!this.#isMine(item)) { this.#put({ ...item, pending }); return { isAsking: true } }
    const reason = this.#launch(item, pending)
    if (reason) throw new Error(t('没办：{reason}', { reason }))
    return { isAsking: false }
  }

  timing(when) { return timing(when, this.now()) }
  choosePlaces(city) { return findPlaces({ fetch: this.fetch }, city) }

  // —— 给界面的 ——

  get choices() { return choicesWith(this.extras) }

  view() {
    return { items: this.book.items.map((item) => this.#shown(item)), choices: this.choices, starters: startersFor(this.choices, this.book.items.map(({ title }) => title)), asksFirst: this.asksFirst, max: MAX_ITEMS }
  }

  #shown(item) {
    const { id, kind, title, brief, when, uses, canNote, place, isOn } = item
    const history = item.history.map((entry) => { const state = this.#stateOf(entry); return { at: entry.at, day: momentText(entry.at), isDone: ['done', 'queued', 'running', 'waiting'].includes(state), text: this.#told(item, entry, state) } })
    const next = nextAfter(when, this.now())
    const last = history[0]
    const isOver = this.#isOver(item)
    const status = !isOn ? t('停着') : item.pending ? t('到点了，等你点头') : last && !last.isDone ? t('上次{what}', { what: last.text }) : next === null ? t('办过了') : t('下次 {day}', { day: dayLabel(next) })
    return { id, kind, title, brief, when, uses, canNote, place, isOn, isOver, mode: this.#modeOf(item), timing: spokenWhen(when), status, owner: this.#isMine(item) ? null : item.owner.name, history }
  }

  #whyNot({ why, text }) {
    const reasons = { changed: t('你改了安排'), away: t('那会儿电脑没开，或者她不在桌面上'), silent: t('一直没等到你点头'), declined: t('你说今天算了'), busy: t('上一次的还没办完'), perDay: t('当天接的事到上限了'), open: t('手上没办完的太多了') }
    return reasons[why] ?? text ?? ''
  }

  #told(item, entry, state) {
    if (state === 'skipped') return t('没办：{reason}', { reason: this.#whyNot(entry) })
    if (state === 'stopped') return t('没办：{reason}', { reason: t('你喊停了') })
    if (state === 'failed') return t('没办成：{reason}', { reason: entry.text ?? '' })
    if (state === 'waiting') return t('办到一半，等你点头')
    if (state === 'queued' || state === 'running') return t('正在办')
    const words = item.kind === 'remind' ? t('说过了') : t('办完了')
    if (!entry.how) return words
    return t('{what}（{more}）', { what: words, more: entry.how === 'late' ? t('补的') : t('你点的') })
  }
}

export { isScheduleTool }
