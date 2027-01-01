import { EventEmitter } from 'node:events'
import { CHARACTER_IDS, sheetWith, tidyBrain, tidyConfig } from '../core/config.js'
import { diaryTitle } from '../core/days.js'
import { isTodays } from '../core/diary.js'
import { OUT, cameOut, isDocked, observe, tuckedAt } from '../core/dock.js'
import { FESTIVALS, dueFestival, festivalOn, greetedMark, isCheerful } from '../core/festival.js'
import { roomy, speakRule, t } from '../core/lang.js'
import { ANNOUNCE_AFTER_SECONDS, duration, pickLine, readingMs } from '../core/lines.js'
import { noteLines } from '../core/memory.js'
import { resolveMood } from '../core/mood.js'
import { chosenOutfit } from '../core/outfit.js'
import { framed } from '../core/outside.js'
import { TICKS_PER_SECOND, dockedPose, standingPose } from '../core/pose.js'
import { cleanReply, identity, systemPrompt, userMessage } from '../core/prompt.js'
import { profileCard } from '../core/profile.js'
import { RESTED, advanceReminders } from '../core/reminders.js'
import { plainName } from '../core/shared.js'
import { CALM, apologized, feeling, isApology, phase, shaken, soothed } from '../core/temper.js'
import { ToolError, taskDefinitions, toolDefinitions } from '../core/tools.js'
import { heardFrom, summarize, trackWork, workNews } from '../core/work.js'
import { Abilities } from './abilities.js'
import { Aramkit } from './aramkit.js'
import { CareKeeper } from './care.js'
import { Conversation, tip } from './conversation.js'
import { Crib } from './crib.js'
import { AttachmentDesk } from './desk.js'
import { Errands } from './errands.js'
import { readJSON, writeJSON } from './files.js'
import { GameScreen } from './game-screen.js'
import { ItemIcons } from './item-icons.js'
import { DiaryKeeper, MemoryKeeper } from './keepers.js'
import { MatchWatch } from './match.js'
import { OutsideTools } from './outside.js'
import { People } from './people.js'
import { HeroScout } from './scout.js'
import { askOnce, settingFor } from './session.js'
import { SkillShelf } from './skills.js'
import { readStatuses } from './status.js'
import { TaskKeeper, taskNews } from './tasks.js'
import { UsageBook } from './usage.js'
import { ToolHost } from './toolhost.js'

const HIDDEN = Object.freeze({ mode: 'hidden' })
/** 这么多秒没碰电脑，才算走开了 */
const AWAY_SECONDS = 120
/** 气泡里放不下太长的话，点开看全的 */
const MAX_SPOKEN = 120
/** 这几种开着时，她说话不顶掉 */
const PANELS = ['chat', 'diary', 'crib']
const PLAYING = '对方正在打英雄联盟对局：不替对方挑海克斯，不分析局面，问起就让对方看开局前翻好的小抄'

/** 她的全部状态。窗口只管画，事件：look、bubble、festival、people。 */
export class PetController extends EventEmitter {
  /**
   * `hands`、`notebook` 是动手的地方，`read(文件)` 和 `capture(范围)` 取附件，`toolServer()` 是给 Claude Code 的工具通道；
   * `makePipe(设置)` 开后台办事的那条通道；`lookForMatch()` 看你是不是正在打 LOL 对局，`scout` 认你这把玩谁，`gameScreen` 看游戏是不是独占全屏；`languages` 管界面语言，`openLink` 去连外接工具，`home` 是你的个人文件夹；都由外面给，测试时换成假的
   */
  constructor({ paths, assets, vault, fetch, idleSeconds, log, hands, notebook, read, capture, toolServer = () => null, makePipe = null, languages = { use: () => 'zh-Hans' }, openLink, outsideFetch = fetch, lookForMatch, scout = new HeroScout({ log }), gameScreen = new GameScreen({ log }), home = paths.root, env = {} }) {
    super()
    Object.assign(this, { paths, vault, fetch, outsideFetch, readIdle: idleSeconds, log, languages })
    this.usage = new UsageBook({ file: paths.usage, log })
    const saved = readJSON(paths.config, log)
    this.isFirstRun = saved === undefined
    // 以前就在用的人不用再走一遍引导
    this.config = this.isFirstRun ? { ...tidyConfig(saved), guided: false } : tidyConfig(saved)
    languages.use(this.config.language)
    this.people = new People({ assets, own: paths.characters, log })
    // 她的形象文件夹被删了或读不出来
    if (!this.people.has(this.config.character)) this.config = { ...this.config, character: CHARACTER_IDS[0], edge: null }
    this.#learn({ openLink, home, env })
    this.#hire({ hands, notebook, read, capture, toolServer })
    this.#handOver({ hands, read, makePipe })
    this.#sitBeside(lookForMatch, scout, gameScreen)
    const { unread } = this.config
    this.diary.unread = unread && { ...unread, isAnnounced: false, isToday: isTodays(unread.day, new Date()) }
    Object.assign(this, {
      tick: 0, idle: 0, bubble: HIDDEN, ask: null, activity: null, news: null, isNewsOutside: false, isOnTask: false,
      dock: OUT, docked: false, temper: CALM, wasDizzy: false, isDragged: false, isHovered: false, isHeld: false, reminders: RESTED,
      until: { petted: 0, celebrating: 0, caring: 0, speech: 0, greeting: 0, timer: 0 }, summary: summarize([], 0), statuses: [], tracked: null, outfit: null, look: null,
    })
    this.#enter()
  }

  /** 外接的工具和教过的做法。会的变了，下一句换个新对话，她才知道 */
  #learn({ openLink, home, env }) {
    const { paths, vault, outsideFetch, log } = this
    this.abilities = new Abilities({ outside: new OutsideTools({ paths, vault, fetch: outsideFetch, log, open: openLink }), shelf: new SkillShelf({ paths, home, env, log }), isOn: () => this.config.tools })
    this.abilities.on('change', () => { this.tasks.hand(); this.chat.renew(); this.#notify(); this.emit('abilities') })
    this.abilities.on('state', () => this.emit('abilities'))
  }

  /** 日记、记忆、惦记、工具和聊天，各管一摊 */
  #hire({ hands, notebook, read, capture, toolServer }) {
    const { paths, vault, fetch, usage, log } = this
    const ask = (options, text) => askOnce({ ...options, vault, fetch, paths, usage }, text)
    this.diary = new DiaryKeeper({ paths, ask, log })
    this.memory = new MemoryKeeper({ paths, ask, log })
    this.care = new CareKeeper({ paths, ask, log })
    this.errands = new Errands({ paths, memory: this.memory, care: this.care, notebook, settings: () => this.config, note: (text) => this.#jot(text), log })
    this.host = new ToolHost({
      run: (call, isCurrent) => this.#act(call, hands, isCurrent), jobFor: (name, args) => this.#jobFor(name, args),
      // 这段对话里没有外来内容时，这些小事不用问
      extraQuestion: (call) => (this.chat.hasOutsideContent ? this.errands.question(call) : null),
      onAsk: (ask) => this.#showAsk(ask), onActivity: (text) => this.#showActivity(text),
    })
    this.chat = new Conversation({
      paths, vault, fetch, usage, log, host: this.host, toolServer, desk: new AttachmentDesk({ read, capture }), canAct: () => this.config.tools,
      definitions: () => [...toolDefinitions, ...this.tasks.tools, ...(this.config.crib ? this.crib.tools : []), ...this.abilities.definitions()], briefing: (history, tools) => this.#briefing(history, tools),
    })
    this.chat.on('change', () => this.#notify())
    // 你已经把聊天窗收起来了，就冒个泡告诉你
    this.chat.on('replied', (text) => this.speak(text.length > roomy(MAX_SPOKEN) ? `${text.slice(0, roomy(MAX_SPOKEN))}……` : text))
    this.chat.on('failed', () => this.speak(t('刚才那句没接上，点开看看')))
  }

  /** 交代的事：共用核心在后台安排，要动手、要问你、要跟你说的都回到这里 */
  #handOver({ hands, read, makePipe }) {
    const { paths, vault, fetch, log } = this
    this.tasks = new TaskKeeper({
      folder: paths.tasks, fetch, makePipe, log, question: (call) => this.errands.question(call), report: (result) => this.#hear(result), remind: (text, isTainted) => this.#ring(`⏰ ${text}`, isTainted), note: (text) => this.chat.note(text), used: (used) => this.usage.add(used),
      // 用 Claude Code 订阅的，到点先问一声：官方只说额度给普通个人使用，没写自动跑算不算
      mine: () => ({ owner: { id: this.config.character, name: this.sheet.name }, asksFirst: this.sheet.brain.kind === 'claude-code', extras: this.abilities.extras() }),
      jobFor: (name, args, isTainted) => this.abilities.job(name, args, { hasOutsideContent: isTainted }), act: (call) => this.#actOnTask(call, hands, read),
      setting: () => {
        const { sheet, config } = this
        const person = { identity: identity(sheet), card: profileCard(config.me) || null, memories: this.#memories, skills: this.abilities.briefing().skills ?? [], rule: speakRule() }
        return { brain: sheet.brain, ...settingFor(sheet.brain, { vault, paths }), person, definitions: [...taskDefinitions, ...this.abilities.definitions()] }
      },
    })
    this.tasks.on('change', () => this.#notify())
    this.tasks.on('tools', () => this.chat.renew())
    this.tasks.on('schedule', () => this.emit('schedule'))
    // 到点要不要办的，点一下气泡就算点头
    this.tasks.on('needsYou', ({ id, title, say, ask, needsCard }) => this.#pipeUp(say ?? t('「{title}」办到一半，要你点个头', { title }), { seconds: say ? 120 : 40, goes: say && !needsCard ? { id, call: ask.id } : null }))
  }

  /** 打游戏时：开局前翻小抄，对局中不出声、不看屏幕 */
  #sitBeside(lookForMatch, scout, gameScreen) {
    const { paths, vault, fetch, usage, outsideFetch, log } = this
    this.match = new MatchWatch({ look: lookForMatch, log })
    this.match.on('change', (isPlaying, isOver) => this.#matchChanged(isPlaying, isOver))
    this.crib = new Crib({ site: new Aramkit({ folder: paths.crib, fetch: outsideFetch, log }), icons: new ItemIcons({ folder: paths.crib, fetch: outsideFetch, log }), ask: (system, text) => askOnce({ brain: this.sheet.brain, system, vault, fetch, paths, usage }, text), isPlaying: () => this.match.isPlaying || this.scout.step === 'play', log })
    this.crib.on('change', () => { this.#noticeMissed(); this.#notify(); this.emit('note') })
    this.crib.on('missed', () => { if (!this.isHushed) this.speak(t('认出你这把玩谁了，可是没拿到小抄。等会儿自己翻一下试试')) })
    this.scout = scout
    scout.on('hero', (hero) => this.crib.follow(hero))
    scout.on('over', (isOver) => this.crib.unfollow(isOver))
    scout.on('step', () => { this.#watchScreen(); this.crib.catchUp() })
    this.gameScreen = gameScreen
    gameScreen.on('change', () => this.#screenChanged())
    Object.assign(this, { isHolding: false, isTuckedForMatch: false, isNoteMissed: false, hasExplained: false, lateRings: [] })
  }

  /** 游戏独占着全屏：这时弹任何窗口都会把它挤到最小化 */
  get isCovered() { return !this.gameScreen.isClear }
  /** 客户端说开局了，或者进程清单里看到了对局，就开始看 */
  #watchScreen() { if (this.match.isPlaying || this.scout.step === 'play') this.gameScreen.start(); else this.gameScreen.stop() }

  /** 能看见桌面了：憋着没弹的补上。小抄贴不上去的，说一次怎么改 */
  #screenChanged() {
    this.#noticeMissed()
    if (!this.isCovered && this.ask) this.#showAsk(this.ask)
    if (!this.isCovered && this.lateRings.length) {
      const text = this.lateRings.join('\n')
      this.lateRings = []
      this.speak(text, { seconds: 120 })
    } else if (!this.isCovered && this.isNoteMissed) {
      this.isNoteMissed = false
      if (!this.hasExplained && !this.config.quiet) { this.hasExplained = true; this.speak(t('LOL 开着全屏，小抄浮不上去。在游戏设置里改成「无边框」就能看到'), { seconds: 20 }) }
    }
    this.emit('note')
  }

  #noticeMissed() { if (this.isCovered && this.gameScreen.isExclusive && this.crib.pinned) this.isNoteMissed = true }

  /** 开局就躲到边上，打完出来；中间攒下的事提一句。`isOver` 为假是你关了开关，人还在打 */
  #matchChanged(isPlaying, isOver) {
    if (isPlaying) this.#watchScreen()
    if (isPlaying && this.config.hush) {
      if (this.bubble.mode === 'crib') this.closeBubble()
      this.isTuckedForMatch = this.dock.edge === null && !PANELS.includes(this.bubble.mode)
      // 刚响的提醒先让它显示完，她随后自己会躲
      if (this.isTuckedForMatch && this.bubble.mode === 'speech') this.dock = tuckedAt('right')
      else if (this.isTuckedForMatch) this.tuck('right')
    }
    if (!isPlaying) {
      if (this.isTuckedForMatch) { this.dock = OUT; this.#comeOut() }
      if (this.isHolding && isOver && !this.config.quiet) this.speak(t('打完啦？刚才攒了几件事，点开看看'), { seconds: 20 })
      Object.assign(this, { isHolding: false, isTuckedForMatch: false })
      this.crib.catchUp()
      this.#watchScreen()
    }
    this.#notify()
  }

  /** 不主动出声：你让她安静，或者正在对局 */
  get isHushed() { return this.config.quiet || (this.config.hush && this.match.isPlaying) }
  /** 主动说一句；对局里先攒着，打完再提 */
  #pipeUp(text, options) {
    if (!this.isHushed) { this.speak(text, options); return }
    if (!this.config.quiet) this.isHolding = true
  }

  /** 「动手帮忙」和后台办事都开着才办 */
  #arrangeTasks() { if (this.config.tools && this.config.tasks) this.tasks.start(this.config.tasksPerDay); else this.tasks.stop() }

  /** 该问的已经问过你了 */
  async #actOnTask(call, hands, read) {
    if (call.name === 'read_file') {
      const { label, text, note } = await read({ path: call.input.path })
      if (!text) throw new ToolError('这是图片或扫描件，在后台看不了')
      return framed(label, `${text}\n（${note}）`)
    }
    this.isOnTask = true
    let done
    try { done = this.errands.run(call, Date.now()) } finally { this.isOnTask = false }
    return done ?? hands.run(call)
  }

  /** 办成了留一行。后台办的不算在正聊着的这句头上，免得以为这句已经动过手 */
  #jot(text) { if (this.isOnTask) this.chat.remember({ role: 'pet', text, isNote: true }); else this.chat.note(text) }

  /** 后台有了结果：写进聊天，也让她知道自己说过；碰过外面内容的，之后的对话也算碰过。安静的时候只写不冒泡 */
  #hear(result) {
    const { text, note } = taskNews(result, cleanReply)
    if (note) this.chat.remember({ role: 'pet', isNote: true, ...note })
    this.chat.remember({ role: 'pet', text, ...(result.isTainted ? { fromOutside: true } : {}) })
    this.news = [this.news, `对方之前交代的「${result.title}」你在后台办过了，已经跟对方说了：${text}`].filter(Boolean).join('；')
    this.isNewsOutside ||= result.isTainted
    this.#pipeUp(text.length > roomy(MAX_SPOKEN) ? `${text.slice(0, roomy(MAX_SPOKEN))}……` : text, { seconds: 40 })
  }

  async #act(call, hands, isCurrent) {
    const result = this.errands.run(call, Date.now()) ?? await hands.run(call, isCurrent)
    // 文件名是别人起的，也可能藏着骗她的话
    if (call.name === 'find_files' && isCurrent()) this.chat.meetOutside()
    return result
  }

  /** 外接的工具和翻做法：做完在聊天里留一行，点开能看发了什么、收到什么 */
  async #jobFor(name, args) {
    const context = { hasOutsideContent: this.chat.hasOutsideContent }
    const order = await this.tasks.job(name, args, context)
    if (order) return { ...order, report: (outcome, isCurrent) => { if (outcome.isOutside && isCurrent) this.chat.meetOutside() } }
    const crib = this.config.crib ? this.crib.job(name, args) : null
    if (crib) return { ...crib, report: (outcome, isCurrent) => { if (isCurrent) this.chat.remember({ role: 'pet', text: t('{name}的海克斯小抄', { name: outcome.crib.name }), isNote: true, crib: outcome.crib.id }) } }
    const job = this.abilities.job(name, args, context)
    if (!job) return null
    const asked = this.history.findLast((item) => item.role === 'user')?.date
    const report = (outcome, isCurrent) => {
      if (job.isOutside && isCurrent) this.chat.meetOutside()
      // 等的时候换了人、清空了聊天，你那句话已经不在这里，就不往里记
      if (!this.history.some((item) => item.role === 'user' && item.date === asked)) return
      const { text, ...more } = job.trace(outcome)
      this.chat.note(text, more)
    }
    return { ...job, report }
  }

  get history() { return this.chat.history }
  get isReplying() { return this.chat.isReplying }
  get draft() { return this.chat.draft }
  get sheet() { return this.#sheetOf(this.config.character) }
  #sheetOf(id) { return sheetWith(this.people.presets[id], this.config.changes[id]) }
  get seed() { return Math.floor(this.tick / 7) }

  start() {
    this.#saveConfig({})
    this.timer = setInterval(() => this.#step(), 1000 / TICKS_PER_SECOND)
    this.#arrangeTasks()
    if (!this.history.length) this.speak(this.#line('greeting', { name: this.sheet.name }))
  }

  /** 引导走完，在桌面上打个招呼 */
  settleIn() {
    const { name } = this.config.me
    this.speak(name ? t('安顿好了，{name}，以后请多关照', { name }) : t('安顿好了，以后请多关照'), { seconds: 12 })
  }

  stop() {
    clearInterval(this.timer)
    this.gameScreen.stop()
    this.tasks.stop()
    this.chat.close()
    this.abilities.outside.quit()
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
    if ('language' in changes) this.#speakIn(changes.language)
    if ('outfit' in changes) this.#changeClothes(new Date())
    if ('height' in changes) this.emit('look', this.look)
    if (['me', 'tools', 'care', 'memory', 'crib'].some((key) => key in changes)) this.chat.renew()
    if (changes.crib === false) this.#putCribAway()
    // 正说着的这句也不再动手
    if (changes.tools === false) {
      this.host.endSession()
      this.abilities.outside.closeAll()
    }
    if (['tools', 'tasks', 'tasksPerDay'].some((key) => key in changes)) this.#arrangeTasks()
    // 关掉的意思是别再记了：攒着的材料清掉，正在写的、正在整理的作废
    if (changes.diary === false) this.diary.forget()
    if (changes.memory === false) this.memory.cancel()
    if (changes.care === false) this.care.stop()
    this.#notify()
  }

  /** 换语言：文字、自带角色的名字和台词、以后说的话都跟着换；聊过的、记下的不动 */
  #speakIn(choice) {
    this.languages.use(choice)
    this.people.localize()
    this.#putCribAway()
    this.chat.renew()
    this.emit('language')
    this.emit('people')
  }

  #enter() {
    this.care.stop()
    this.chat.enter(this.config.character)
    Object.assign(this, { ask: null, activity: null, news: null, isNewsOutside: false, temper: CALM, wasDizzy: false })
    this.#wear(new Date())
  }

  #wear(now) {
    this.outfit = chosenOutfit(this.config.outfit, now)
    try { this.art = this.people.art(this.config.character, this.outfit) } catch (error) {
      this.log(`形象读不出来：${error.message}`)
      this.art ??= this.people.art(CHARACTER_IDS[0], this.outfit)
    }
  }

  switchTo(character) {
    if (character === this.config.character || !this.people.has(character)) return
    this.#saveConfig({ character })
    this.#enter()
    this.emit('people')
    if (this.bubble.mode === 'speech') this.#setBubble(HIDDEN)
    this.speak(this.#line('greeting', { name: this.sheet.name }))
    // 打过招呼再接手，她上次办完、还没来得及说的才不会被盖掉
    this.tasks.hand()
    this.#notify()
  }

  /** 改一个角色的名字、外貌、性格或模型；`changes` 为 null 是恢复预设 */
  reshape(character, changes) {
    const { [character]: _old, ...others } = this.config.changes
    this.#saveConfig({ changes: changes ? { ...others, [character]: changes } : others })
    if (character === this.config.character) {
      this.tasks.hand()
      this.chat.renew()
      this.refreshArt()
    }
    this.#notify()
  }

  /** 图片文件夹里加了、换了图，重新读一遍 */
  refreshArt() {
    this.recheck()
    this.#wear(new Date())
    this.emit('people')
  }

  /** 她的文件夹被你删了、挪走了，就换回自带的 */
  recheck() {
    this.people.reload()
    if (!this.people.has(this.config.character)) this.switchTo(CHARACTER_IDS[0])
  }

  /** 加一个自己的形象，返回编号；`png` 是处理好的透明底图片，`brain` 是先用着的模型 */
  addPerson({ png, name, brain }) {
    const id = this.people.add({ png, name })
    this.#saveConfig({ changes: { ...this.config.changes, [id]: { brain: tidyBrain(brain) } } })
    this.recheck()
    this.emit('people')
    return id
  }

  /** 删掉自己的形象：`discard(文件夹)` 负责挪进回收站。聊天记录和日记留着 */
  async removePerson(id, discard) {
    if (!this.people.isOwn(id)) throw new Error(t('自带的角色删不掉'))
    if (id === this.config.character) this.switchTo(CHARACTER_IDS[0])
    await discard(this.people.folder(id))
    this.recheck()
    this.reshape(id, null)
    this.tasks.forget(id)
    this.emit('people')
  }

  editMemory(change) {
    this.memory.edit(change)
    this.chat.renew()
    this.#notify()
  }

  /** 你在设置里划掉一件惦记的事 */
  stopCaring(id) {
    this.care.remove(id)
    this.chat.renew()
    this.#notify()
  }

  async trial(character, changes) {
    const sheet = sheetWith(this.people.presets[character], changes)
    const system = systemPrompt({ sheet, me: this.config.me })
    const reply = await askOnce({ brain: sheet.brain, system, vault: this.vault, fetch: this.fetch, paths: this.paths, usage: this.usage }, userMessage(t('打个招呼吧'), { now: new Date() }))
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
      isDragged: this.isDragged, isPetted: now < this.until.petted, isTalking: this.isReplying && this.draft !== '', isThinking: this.isReplying && this.draft === '' && !this.activity,
      isCelebrating: now < this.until.celebrating, isCaring: now < this.until.caring, someoneWaiting: this.summary.waiting.length > 0 || this.ask !== null || this.tasks.needsYou || now < this.until.timer, someoneWorking: this.summary.working.length > 0 || this.activity !== null || this.tasks.isBusy,
      temper: phase(this.temper, now), isWriting: this.diary.isWriting || this.bubble.mode === 'diary', idleSeconds: this.idle,
    })
  }

  #refreshLook(mood, docked) {
    const pose = docked ? dockedPose(mood, this.tick) : standingPose(mood, this.tick)
    const next = { mood, pose, docked, edge: this.dock.edge ?? 'right', isStill: this.match.isPlaying }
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
    this.#ringTimers(now)
    this.match.tick(now, this.config.crib)
    this.scout.tick(now, this.config.crib && this.config.follow, this.match.isPlaying)
    this.chat.closeIfIdle(now)
    this.abilities.outside.closeIfIdle(now)
    // 零点的祝福别被“这么晚还不睡”顶掉
    if (now >= this.until.greeting) this.#remind(now)
  }

  #remind(now) {
    const { unread } = this.diary
    if (unread && !unread.isAnnounced && unread.character === this.config.character && this.#isFree) {
      this.diary.unread = { ...unread, isAnnounced: true }
      this.speak(this.#line(unread.isToday ? 'diaryToday' : 'diaryLate'), { seconds: 20, opensDiary: true })
    }
    if (this.config.care && this.#isFree && !this.isReplying) this.#askAfter(this.care.nextLine({ now, sheet: this.sheet, me: this.config.me, memories: this.#memories }))
    const step = advanceReminders(this.reminders, { now, idleSeconds: this.idle, breakMinutes: this.config.breakMinutes })
    this.reminders = step.state
    if (!step.reminder || this.isHushed) return
    if (step.reminder.kind === 'break') this.#note({ kind: 'break' })
    this.until.caring = now + 10_000
    this.speak(this.#line(step.reminder.kind, { minutes: step.reminder.minutes }))
  }

  /** 惦记的事到了时候，主动问一句 */
  #askAfter(text) {
    if (!text) return
    this.news = [this.news, `你刚才主动问了对方：${text}`].filter(Boolean).join('；')
    this.chat.remember({ role: 'pet', text })
    this.speak(text, { seconds: 40 })
  }

  /** 到点必须让你看到：安静模式也弹；正在聊天就直接说在聊天里 */
  #ringTimers(now) {
    const due = this.errands.due(now)
    if (due.length) this.#ring(due.map((item) => `⏰ ${item.text}`).join('\n'))
  }

  #ring(text, isTainted = false) {
    this.until.timer = Date.now() + 8000
    this.chat.remember({ role: 'pet', text, ...(isTainted ? { fromOutside: true } : {}) })
    if (this.isCovered) { this.lateRings = [...this.lateRings, text]; return }
    // 翻日记、看小抄时弹不了气泡，换到聊天窗让你看见
    if (['diary', 'crib'].includes(this.bubble.mode)) this.openChat({ isQuiet: this.match.isPlaying })
    this.speak(text, { seconds: 120 })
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
      this.chat.renew()
      if (character === this.config.character) this.chat.note(`📒 ${t('整理了小本子：{news}。在设置里能看能改', { news })}`)
      this.#notify()
    })
  }

  #diaryWritten() {
    const { character, day } = this.diary.unread
    this.#saveConfig({ unread: { character, day } })
    this.chat.renew()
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
      this.tasks.worked({ project: event.project, seconds: event.seconds })
    }
    if (this.isHushed) return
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

  /** 正在聊天或翻日记时不打断。`goes` 是点一下就算答应的那件事 */
  speak(text, { seconds = 10, opensDiary = false, goes = null } = {}) {
    if (!text || PANELS.includes(this.bubble.mode)) return
    // 攒着，打完再提
    if (this.isCovered) { this.isHolding = true; return }
    this.until.speech = Date.now() + readingMs(text, seconds)
    this.isHeld = false
    this.#comeOut()
    this.#setBubble({ mode: 'speech', text, opensDiary, goes })
  }

  /** 鼠标停在气泡上、或你不在电脑前，都先别收 */
  #expireSpeech(now) {
    if (this.bubble.mode !== 'speech') return
    if (this.isHeld || this.idle >= 30) this.until.speech = Math.max(this.until.speech, now + 6000)
    if (now >= this.until.speech) this.#setBubble(HIDDEN)
  }

  tapSpeech() {
    const { opensDiary, goes } = this.bubble
    if (opensDiary) { this.openDiary(); return }
    if (goes) this.tasks.answer({ ...goes, isAllowed: true })
    this.openChat()
  }
  toggleChat() { if (PANELS.includes(this.bubble.mode)) this.closeBubble(); else this.openChat() }

  /** `isQuiet`：她自己要打开的，别抢走你正在打字的窗口 */
  openChat({ isQuiet = false } = {}) {
    this.#comeOut()
    this.#setBubble({ mode: 'chat', isQuiet })
    if (this.config.tools) this.abilities.outside.warm()
    // 先把对话准备好，发第一句时不用等；准备不了等发的时候再说
    if (this.sheet.brain.kind !== 'api' && !this.isReplying) try { this.chat.ready() } catch (error) { this.chat.say({ text: error.message, isError: true }) }
  }

  openDiary() {
    this.#comeOut()
    if (this.diary.unread?.character === this.config.character) {
      this.diary.unread = null
      this.#saveConfig({ unread: null })
    }
    this.#setBubble({ mode: 'diary' })
  }

  /** 海克斯小抄：给编号就直接翻那位，不给先挑英雄 */
  openCrib(id = null) {
    if (this.bubble.mode === 'chat') this.chat.putAway()
    this.#comeOut()
    if (!this.config.crib) { this.openChat(); this.chat.say(tip(t('小抄关着，在「设置 → 日常」里打开'))); return undefined }
    this.#setBubble({ mode: 'crib' })
    return this.crib.show(Number.isInteger(id) ? id : null)
  }

  #putCribAway() {
    this.crib.putAway()
    // 从头认：换语言后要用新语言再贴一张
    this.scout.tick(0, false)
    if (this.bubble.mode === 'crib') this.closeBubble()
  }

  closeBubble() {
    if (this.bubble.mode === 'chat') this.chat.putAway()
    this.#setBubble(HIDDEN)
  }

  get #isFree() { return this.idle < 30 && this.bubble.mode === 'hidden' && !this.isHushed && !this.isCovered && !this.isDragged }
  /** 你走开了、她手上也没事：这时关掉重开，你不会察觉 */
  get canLeave() {
    const isBusy = this.isReplying || this.ask !== null || this.tasks.isBusy || this.tasks.needsYou || this.diary.isWriting || this.match.isPlaying || this.crib.pinned !== null
    return this.idle >= AWAY_SECONDS && this.bubble.mode === 'hidden' && !this.isDragged && !isBusy
  }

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
    if (this.isDragged || chosenOutfit(this.config.outfit, now) === this.outfit) return
    this.#wear(now)
    this.emit('people')
  }

  #greetFestival(now) {
    const isChatting = this.bubble.mode === 'chat' && !this.isReplying && this.idle < 30 && !this.isHushed && !this.isCovered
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
    if (this.bubble.mode === 'chat') this.chat.remember({ role: 'pet', text }); else this.speak(text, { seconds: 15 })
    this.emit('festival', FESTIVALS[festival])
  }

  // —— 聊天 ——

  get #memories() { return this.config.memory ? noteLines(this.memory.book) : [] }

  /** 新对话开始时交代给她的：她是谁、能做什么、记得什么 */
  #briefing(history, tools) {
    const { sheet, config } = this
    const followUps = config.care ? this.errands.careLines : null
    return { brain: sheet.brain, system: systemPrompt({ sheet, me: config.me, tools, ...(tools ? this.abilities.briefing() : {}), memories: this.#memories, followUps, diary: this.diary.entries(config.character).at(-1) ?? null, history }) }
  }

  send(raw) {
    if (this.isReplying || this.chat.desk.isBusy) return undefined
    const now = Date.now()
    const mood = feeling(this.temper, now)
    const { isNewsOutside } = this
    const news = [this.news, this.match.isPlaying && PLAYING].filter(Boolean).join('；') || null
    if (isApology(String(raw ?? '')) && apologized(this.temper, now).reaction) { this.temper = CALM; this.#forgive(now) }
    Object.assign(this, { news: null, isNewsOutside: false })
    const lesson = this.abilities.called(raw)
    return this.chat.send(raw, (text) => [userMessage(text, { now: new Date(), work: workNews(this.summary), feeling: mood, news }), lesson].filter(Boolean).join('\n\n'), { bringsOutside: lesson !== null || isNewsOutside })
  }

  /** 清掉的话，下一句也不再提起 */
  clearChat() {
    Object.assign(this, { news: null, isNewsOutside: false })
    this.chat.clear()
  }
  stopReply() { this.chat.stop() }
  retry() { return this.chat.retry() }
  dismissNotice() { this.chat.dismiss() }

  // —— 附件 ——

  /** 拖来或选中的文件：先放在输入框上方，你点发送才会传出去 */
  takeFile(file) {
    if (this.bubble.mode !== 'chat') this.openChat()
    if (this.isReplying || this.chat.desk.isBusy) { this.chat.say(tip(t('等这句说完再给我看'))); return undefined }
    this.chat.dismiss()
    if (file.hasMore) this.chat.say(tip(t('一次只能看一个，先看「{name}」', { name: plainName(file.name) })))
    return this.chat.desk.take(file)
  }

  /** 页面那边就发现看不了，例如拖来的是文件夹 */
  refuseFile(reason) {
    if (this.bubble.mode !== 'chat') this.openChat()
    this.chat.say({ text: reason, isError: true })
  }

  /** 只由聊天窗里的按钮调用；拍好也是先给你看。对局里不看：帮你看牌就是 Riot 不许的事，小抄开没开都一样 */
  async takePeek(scope) {
    if (this.isReplying || this.chat.desk.isBusy) return undefined
    this.chat.dismiss()
    const [{ character }, { mode }] = [this.config, this.bubble]
    const isPlaying = await this.match.check()
    // 等的时候你可能收起了聊天、换了人，那就是不想看了
    if (this.bubble.mode !== mode || character !== this.config.character || this.isReplying || this.chat.desk.isBusy) return undefined
    if (isPlaying) { this.chat.say(tip(t('对局里我不看屏幕，打完再给我看'))); return undefined }
    if (isPlaying === null && (this.match.isPlaying || this.config.crib)) { this.chat.say(tip(t('没看清你是不是在打游戏，先不看屏幕。过会儿再点一次'))); return undefined }
    return this.chat.desk.look(scope === 'screen' ? 'screen' : 'window')
  }

  dropPeek() { this.chat.desk.discard() }

  // —— 动手 ——

  answer(isAllowed, id, isAlways) { this.host.answer(isAllowed, id, isAlways) }

  #showAsk(ask) {
    this.ask = ask
    this.chat.keepAlive()
    if (ask && this.bubble.mode !== 'chat' && !this.isCovered) this.openChat({ isQuiet: true }); else this.#notify()
  }

  #showActivity(text) {
    this.activity = text
    if (text) this.chat.markActed()
    this.chat.keepAlive()
    this.#notify()
  }

  // —— 给界面的一份快照 ——

  #notify() { this.emit('bubble') }

  #status() {
    if (this.ask) return t('等你点头')
    if (this.match.isPlaying && this.config.hush && !this.isReplying) return t('你在打游戏，我先安静着')
    if (this.isReplying) return this.activity ?? (this.draft ? t('正在说……') : t('正在想……'))
    const { tasks } = this.tasks
    if (tasks.some((task) => task.ask)) return t('等你点头')
    const running = tasks.find((task) => task.state === 'running')
    if (running) return t('在后台办「{title}」', { title: running.title })
    return workNews(this.summary) ?? t('在旁边陪着你')
  }

  /** 钉在桌面上的那张；没钉就是 null */
  noteView() { return this.crib.pinned && { accent: this.sheet.accent, sheet: this.crib.pinned, pictures: this.crib.picturesOf(this.crib.pinned) } }

  view() {
    const { sheet, bubble, config, ask } = this
    return {
      ...bubble, person: { id: config.character, name: sheet.name, accent: sheet.accent, portrait: this.art.images.stand }, status: this.#status(), ...this.chat.view(), ask, isPlaying: this.match.isPlaying, crib: bubble.mode === 'crib' ? this.crib.view() : null, canAct: config.tools, tasks: bubble.mode === 'chat' ? this.tasks.tasks : [], skills: bubble.mode === 'chat' ? this.abilities.names : [],
      entries: bubble.mode === 'diary' ? this.diary.entries(config.character).map((entry) => ({ ...entry, title: diaryTitle(entry.day) })) : [],
    }
  }
}
