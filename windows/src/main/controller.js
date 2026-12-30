import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { CHARACTER_IDS, sheetWith, tidyConfig } from '../core/config.js'
import { diaryTitle } from '../core/days.js'
import { isTodays } from '../core/diary.js'
import { OUT, cameOut, isDocked, observe, tuckedAt } from '../core/dock.js'
import { FESTIVALS, dueFestival, festivalOn, greetedMark, isCheerful } from '../core/festival.js'
import { ANNOUNCE_AFTER_SECONDS, duration, pickLine, readingMs } from '../core/lines.js'
import { noteLines } from '../core/memory.js'
import { resolveMood } from '../core/mood.js'
import { chosenOutfit } from '../core/outfit.js'
import { TICKS_PER_SECOND, dockedPose, standingPose } from '../core/pose.js'
import { cleanReply, systemPrompt, userMessage } from '../core/prompt.js'
import { RESTED, advanceReminders } from '../core/reminders.js'
import { CALM, apologized, feeling, isApology, phase, shaken, soothed } from '../core/temper.js'
import { heardFrom, summarize, trackWork, workNews } from '../core/work.js'
import { readJSON, writeJSON } from './files.js'
import { DiaryKeeper, MemoryKeeper } from './keepers.js'
import { Stopped, askOnce, openSession } from './session.js'
import { readStatuses } from './status.js'

const MAX_HISTORY = 200
const IDLE_CLOSE_MS = 600_000
const TURNS_PER_SESSION = 30
const HIDDEN = Object.freeze({ mode: 'hidden' })

/** 她的全部状态。窗口只管画，事件：look、bubble、festival、people。 */
export class PetController extends EventEmitter {
  constructor({ paths, assets, vault, fetch, idleSeconds, log }) {
    super()
    Object.assign(this, { paths, assets, vault, fetch, readIdle: idleSeconds, log })
    const saved = readJSON(paths.config, log)
    this.isFirstRun = saved === undefined
    this.config = tidyConfig(saved)
    this.presets = Object.fromEntries(CHARACTER_IDS.map((id) => [id, JSON.parse(fs.readFileSync(path.join(assets, id, 'character.json'), 'utf8'))]))
    const ask = (options, text) => askOnce({ ...options, vault, fetch, paths }, text)
    this.diary = new DiaryKeeper({ paths, ask, log })
    this.memory = new MemoryKeeper({ paths, ask, log })
    const { unread } = this.config
    this.diary.unread = unread && { ...unread, isAnnounced: false, isToday: isTodays(unread.day, new Date()) }
    Object.assign(this, {
      tick: 0, idle: 0, bubble: HIDDEN, draft: '', isReplying: false, notice: null, failed: null, session: null, isOutdated: false, turns: 0, lastTalk: 0,
      dock: OUT, docked: false, temper: CALM, wasDizzy: false, isDragged: false, isHovered: false, isHeld: false, reminders: RESTED,
      until: { petted: 0, celebrating: 0, caring: 0, speech: 0, greeting: 0 }, summary: summarize([], 0), statuses: [], tracked: null, outfit: null, look: null,
    })
    this.#enter()
  }

  get sheet() { return this.#sheetOf(this.config.character) }
  #sheetOf(id) { return sheetWith(this.presets[id], this.config.changes[id]) }
  get seed() { return Math.floor(this.tick / 7) }

  start() {
    this.#saveConfig({})
    this.timer = setInterval(() => this.#step(), 1000 / TICKS_PER_SECOND)
    if (!this.history.length) this.speak(this.#line('greeting', { name: this.sheet.name }))
  }

  stop() {
    clearInterval(this.timer)
    this.#closeSession()
    this.diary.save()
  }

  // —— 设置 ——

  #saveConfig(changes) {
    this.config = tidyConfig({ ...this.config, ...changes })
    try { writeJSON(this.paths.config, this.config) } catch (error) { this.log(`设置没存上：${error.message}`) }
  }

  /** 开关、大小这些改了马上生效 */
  update(changes) {
    this.#saveConfig(changes)
    if ('outfit' in changes) this.#changeClothes(new Date())
    if ('height' in changes) this.emit('look', this.look)
    if ('me' in changes) this.#renewSession()
    // 关掉的意思是别再记了：攒着的材料清掉，正在写的、正在整理的作废
    if (changes.diary === false) this.diary.forget()
    if (changes.memory === false) this.memory.cancel()
    this.#notify()
  }

  #enter() {
    this.#closeSession()
    const saved = readJSON(this.paths.history(this.config.character), this.log)
    this.history = (Array.isArray(saved) ? saved : []).filter((item) => typeof item?.text === 'string')
    Object.assign(this, { draft: '', isReplying: false, notice: null, failed: null, temper: CALM, wasDizzy: false })
    this.outfit = chosenOutfit(this.config.outfit, new Date())
  }

  switchTo(character) {
    if (character === this.config.character || !CHARACTER_IDS.includes(character)) return
    this.#saveConfig({ character })
    this.#enter()
    this.emit('people')
    if (this.bubble.mode === 'speech') this.#setBubble(HIDDEN)
    this.speak(this.#line('greeting', { name: this.sheet.name }))
    this.#notify()
  }

  /** 改一个角色的名字、外貌、性格或模型；`changes` 为 null 是恢复预设 */
  reshape(character, changes) {
    const { [character]: _old, ...others } = this.config.changes
    this.#saveConfig({ changes: changes ? { ...others, [character]: changes } : others })
    if (character === this.config.character) {
      this.#renewSession()
      this.emit('people')
    }
    this.#notify()
  }

  editMemory(change) {
    this.memory.edit(change)
    this.#renewSession()
    this.#notify()
  }

  async trial(character, changes) {
    const sheet = sheetWith(this.presets[character], changes)
    const system = systemPrompt({ sheet, me: this.config.me })
    const reply = await askOnce({ brain: sheet.brain, system, vault: this.vault, fetch: this.fetch, paths: this.paths }, userMessage('打个招呼吧', { now: new Date() }))
    return cleanReply(reply)
  }

  // —— 每帧 ——

  #step() {
    this.tick += 1
    const now = Date.now()
    if (this.tick % 4 === 0) this.#refreshWork(now)
    if (this.tick % TICKS_PER_SECOND === 0) this.#everySecond(now)
    const mood = this.#mood(now)
    const isEngaged = this.bubble.mode !== 'hidden' || (!this.config.autoHide && this.dock.edge === null) || (this.isHovered && !this.docked)
    this.dock = observe(this.dock, { mood, isEngaged, now })
    this.#refreshLook(mood, isDocked(this.dock, now))
  }

  #mood(now) {
    return resolveMood({
      isDragged: this.isDragged, isPetted: now < this.until.petted, isTalking: this.isReplying && this.draft !== '', isThinking: this.isReplying && this.draft === '',
      isCelebrating: now < this.until.celebrating, isCaring: now < this.until.caring, someoneWaiting: this.summary.waiting.length > 0, someoneWorking: this.summary.working.length > 0,
      temper: phase(this.temper, now), isWriting: this.diary.isWriting || this.bubble.mode === 'diary', idleSeconds: this.idle,
    })
  }

  #refreshLook(mood, docked) {
    const pose = docked ? dockedPose(mood, this.tick) : standingPose(mood, this.tick)
    const next = { mood, pose, docked, edge: this.dock.edge ?? 'right' }
    if (this.look && Object.entries(next).every(([key, value]) => this.look[key] === value)) return
    this.docked = docked
    this.look = next
    this.emit('look', next)
  }

  /** 立刻从边上出来，保证气泡贴着她 */
  #comeOut() {
    this.dock = cameOut(this.dock)
    this.#refreshLook(this.#mood(Date.now()), false)
  }

  tuck(edge) {
    if (this.bubble.mode === 'speech') this.#setBubble(HIDDEN)
    const now = Date.now()
    this.dock = observe(tuckedAt(edge), { mood: this.#mood(now), isEngaged: this.bubble.mode !== 'hidden', now })
    this.#refreshLook(this.#mood(now), isDocked(this.dock, now))
  }

  #everySecond(now) {
    const date = new Date(now)
    this.idle = this.readIdle()
    this.#expireSpeech(now)
    if (this.wasDizzy && phase(this.temper, now) !== 'dizzy') {
      this.wasDizzy = false
      this.speak(this.#line('sulk'))
    }
    if (this.config.diary && this.idle < 60) this.diary.record({ kind: 'active', seconds: 1 }, date)
    this.#keepBooks(date)
    this.#changeClothes(date)
    this.#greetFestival(date)
    if (this.session && !this.isReplying && now - this.lastTalk > IDLE_CLOSE_MS) this.#closeSession()
    // 零点的祝福别被“这么晚还不睡”顶掉
    if (now >= this.until.greeting) this.#remind(now)
  }

  #remind(now) {
    const { unread } = this.diary
    if (unread && !unread.isAnnounced && unread.character === this.config.character && this.#isFree) {
      this.diary.unread = { ...unread, isAnnounced: true }
      this.speak(this.#line(unread.isToday ? 'diaryToday' : 'diaryLate'), { seconds: 20, opensDiary: true })
    }
    const step = advanceReminders(this.reminders, { now, idleSeconds: this.idle, breakMinutes: this.config.breakMinutes })
    this.reminders = step.state
    if (!step.reminder || this.config.quiet) return
    if (step.reminder.kind === 'break') this.#note({ kind: 'break' })
    this.until.caring = now + 10_000
    this.speak(this.#line(step.reminder.kind, { minutes: step.reminder.minutes }))
  }

  #keepBooks(now) {
    const { character, me } = this.config
    const { sheet, history } = this
    if (this.config.diary) {
      this.diary.tryWriting({ now, idleSeconds: this.idle, character, sheet, me, brain: sheet.brain, history }).then((isDone) => { if (isDone) this.#diaryWritten() })
    }
    if (!this.config.memory || this.isReplying) return
    this.memory.tryTidying({ now, character, history, me, brain: sheet.brain }).then((news) => {
      if (!news) return
      this.#renewSession()
      if (character === this.config.character) this.#remember({ role: 'pet', text: `📒 整理了小本子：${news}。在设置里能看能改`, isNote: true })
      this.#notify()
    })
  }

  #diaryWritten() {
    const { character, day } = this.diary.unread
    this.#saveConfig({ unread: { character, day } })
    this.#renewSession()
    this.#notify()
  }

  #refreshWork(now) {
    const seconds = now / 1000
    this.statuses = readStatuses(this.paths.sessions, seconds)
    const before = workNews(this.summary)
    this.summary = summarize(this.statuses, seconds)
    const { states, events } = trackWork(this.tracked, this.statuses)
    this.tracked = states
    events.forEach((event) => this.#announce(event, now))
    if (before !== workNews(this.summary)) this.#notify()
  }

  #announce(event, now) {
    if (event.kind === 'finished') {
      this.until.celebrating = now + 4000
      if (event.seconds < ANNOUNCE_AFTER_SECONDS) return
      this.#note({ kind: 'finished', project: event.project, seconds: event.seconds })
    }
    if (this.config.quiet) return
    this.speak(this.#line(event.kind, { project: event.project, duration: duration(event.seconds ?? 0) }), { seconds: event.kind === 'needsYou' ? 20 : 10 })
  }

  get heard() { return heardFrom(this.statuses, Date.now() / 1000) }
  #line(key, values = {}) { return pickLine(this.sheet.lines, key, values, this.seed) }
  #note(event) { if (this.config.diary) this.diary.record(event) }

  // —— 气泡 ——

  #setBubble(bubble) {
    this.bubble = bubble
    this.#notify()
  }

  /** 正在聊天或翻日记时不打断 */
  speak(text, { seconds = 10, opensDiary = false } = {}) {
    if (!text || ['chat', 'diary'].includes(this.bubble.mode)) return
    this.until.speech = Date.now() + readingMs(text, seconds)
    this.isHeld = false
    this.#comeOut()
    this.#setBubble({ mode: 'speech', text, opensDiary })
  }

  /** 鼠标停在气泡上、或你不在电脑前，都先别收 */
  #expireSpeech(now) {
    if (this.bubble.mode !== 'speech') return
    if (this.isHeld || this.idle >= 30) this.until.speech = Math.max(this.until.speech, now + 6000)
    if (now >= this.until.speech) this.#setBubble(HIDDEN)
  }

  tapSpeech() { if (this.bubble.opensDiary) this.openDiary(); else this.openChat() }
  toggleChat() { if (['chat', 'diary'].includes(this.bubble.mode)) this.closeBubble(); else this.openChat() }

  openChat() {
    this.#comeOut()
    this.#setBubble({ mode: 'chat' })
    // 先把对话准备好，发第一句时不用等；准备不了等发的时候再说
    if (this.sheet.brain.kind === 'claude-code') try { this.#ready() } catch (error) { this.notice = { text: error.message, isError: true }; this.#notify() }
  }

  openDiary() {
    this.#comeOut()
    if (this.diary.unread?.character === this.config.character) {
      this.diary.unread = null
      this.#saveConfig({ unread: null })
    }
    this.#setBubble({ mode: 'diary' })
  }

  closeBubble() { this.#setBubble(HIDDEN) }
  get #isFree() { return this.idle < 30 && this.bubble.mode === 'hidden' && !this.config.quiet && !this.isDragged }

  // —— 互动 ——

  dragChanged(isDragged) {
    this.isDragged = isDragged
    const now = Date.now()
    // 一直晃到松手，从松手开始算
    if (!isDragged && phase(this.temper, now) === 'dizzy') this.temper = shaken(now)
    this.dock = OUT
    this.#comeOut()
  }

  petted() {
    const now = Date.now()
    if (phase(this.temper, now) === 'calm') { this.until.petted = now + 2500; return }
    const { temper, reaction } = soothed(this.temper, now)
    this.temper = temper
    if (reaction === 'forgiven') this.#forgive(now)
    if (reaction) this.speak(this.#line(reaction), { seconds: 5 })
  }

  #forgive(now) {
    this.until.petted = now + 3000
    this.#note({ kind: 'forgiven', who: this.config.character })
  }

  shaken() {
    const now = Date.now()
    if (phase(this.temper, now) !== 'dizzy') this.#note({ kind: 'dizzy', who: this.config.character })
    this.temper = shaken(now)
    this.wasDizzy = true
    if (this.bubble.mode === 'speech') this.#setBubble(HIDDEN)
  }

  #changeClothes(now) {
    const next = chosenOutfit(this.config.outfit, now)
    if (next === this.outfit || this.isDragged) return
    this.outfit = next
    this.emit('people')
  }

  #greetFestival(now) {
    const isChatting = this.bubble.mode === 'chat' && !this.isReplying && this.idle < 30 && !this.config.quiet
    const festival = this.config.festivals && (this.#isFree || isChatting) ? dueFestival(now, this.config.greeted) : null
    if (!festival) return
    this.#saveConfig({ greeted: greetedMark(festival, now) })
    this.celebrate(festival)
  }

  celebrate(festival = festivalOn(new Date())) {
    if (!festival) return
    const now = Date.now()
    if (isCheerful(festival)) this.until.celebrating = now + 8000
    this.until.greeting = now + 15_000
    const text = this.#line(`fest.${festival}`)
    if (this.bubble.mode === 'chat') this.#remember({ role: 'pet', text }); else this.speak(text, { seconds: 15 })
    this.emit('festival', FESTIVALS[festival])
  }

  // —— 聊天 ——

  #remember(message) {
    this.history = [...this.history, { date: Date.now(), ...message }].slice(-MAX_HISTORY)
    try { writeJSON(this.paths.history(this.config.character), this.history) } catch (error) { this.log(`聊天没存上：${error.message}`) }
    this.#notify()
  }

  clearChat() {
    this.#closeSession()
    Object.assign(this, { history: [], draft: '', isReplying: false, notice: null, failed: null })
    try { writeJSON(this.paths.history(this.config.character), []) } catch (error) { this.log(`聊天没清掉：${error.message}`) }
    this.#notify()
  }

  #closeSession() {
    const old = this.session
    Object.assign(this, { session: null, isOutdated: false, turns: 0 })
    old?.close()
  }

  /** 她该知道的事变了，下一句换个新对话；正在说的这句先让她说完 */
  #renewSession() {
    if (this.isReplying) this.isOutdated = true; else this.#closeSession()
  }

  #ready() {
    if (this.session?.isAlive && !this.isOutdated && this.turns < TURNS_PER_SESSION) return this.session
    this.#closeSession()
    const { sheet, config } = this
    const memories = config.memory ? noteLines(this.memory.book) : []
    const diary = this.diary.entries(config.character).at(-1) ?? null
    const system = systemPrompt({ sheet, me: config.me, memories, diary, history: this.history })
    this.session = openSession({ brain: sheet.brain, system, vault: this.vault, fetch: this.fetch, paths: this.paths })
    this.lastTalk = Date.now()
    return this.session
  }

  async send(raw) {
    const text = String(raw ?? '').trim().slice(0, 8000)
    if (!text || this.isReplying) return
    const now = Date.now()
    const mood = feeling(this.temper, now)
    // 先准备对话再记这句，免得它在“旧对话”里又出现一遍
    let session = null
    let failure = null
    try { session = this.#ready() } catch (error) { failure = error }
    Object.assign(this, { isReplying: true, draft: '', notice: null, failed: null })
    this.#remember({ role: 'user', text })
    if (isApology(text) && apologized(this.temper, now).reaction) { this.temper = CALM; this.#forgive(now) }
    try {
      if (failure) throw failure
      const reply = cleanReply(await session.send(userMessage(text, { now: new Date(now), work: workNews(this.summary), feeling: mood }), (partial) => {
        if (session !== this.session) return
        this.draft = cleanReply(partial)
        this.#notify()
      }))
      if (session !== this.session) return
      Object.assign(this, { turns: this.turns + 1, lastTalk: Date.now(), isReplying: false, draft: '' })
      this.#remember({ role: 'pet', text: reply || '……' })
    } catch (error) {
      if (session !== this.session) return
      this.#fail(error, text)
    }
  }

  #fail(error, text) {
    const said = this.draft
    this.#closeSession()
    Object.assign(this, { isReplying: false, draft: '', failed: text, notice: error instanceof Stopped ? null : { text: error.message, isError: true, canRetry: true } })
    if (said) this.#remember({ role: 'pet', text: said }); else this.#notify()
  }

  /** 打断她，说过的留着 */
  stopReply() {
    if (!this.isReplying) return
    const said = this.draft
    this.#closeSession()
    Object.assign(this, { isReplying: false, draft: '' })
    if (said) this.#remember({ role: 'pet', text: said }); else this.#notify()
  }

  retry() {
    const { failed } = this
    if (!failed || this.isReplying) return
    // 上一句已经在记录里了，去掉再发，不会出现两遍
    const index = this.history.findLastIndex((item) => item.role === 'user' && item.text === failed)
    this.history = this.history.filter((_, at) => at !== index)
    this.send(failed)
  }

  dismissNotice() {
    this.notice = null
    this.#notify()
  }

  // —— 给界面的一份快照 ——

  #notify() { this.emit('bubble') }

  view() {
    const { sheet, bubble } = this
    const status = this.isReplying ? (this.draft ? '正在说……' : '正在想……') : (workNews(this.summary) ?? '在旁边陪着你')
    return {
      ...bubble, person: { id: this.config.character, name: sheet.name, accent: sheet.accent, outfit: this.outfit }, status, messages: this.history, draft: this.draft, isReplying: this.isReplying,
      notice: this.notice, entries: bubble.mode === 'diary' ? this.diary.entries(this.config.character).map((entry) => ({ ...entry, title: diaryTitle(entry.day) })) : [],
    }
  }
}
