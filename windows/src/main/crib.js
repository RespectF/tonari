import { EventEmitter } from 'node:events'
import { ShapeError, pickHero, readable } from '../core/crib.js'
import { itemIds } from '../core/crib-items.js'
import { readWhy, unexplained, whyQuestion, whySystem } from '../core/crib-why.js'
import { language, t } from '../core/lang.js'
import { ToolError } from '../core/tools.js'

const TOOL = Object.freeze({
  name: 'open_crib',
  description: '对方说这把海克斯大乱斗（LOL）玩哪个英雄，或问某个英雄怎么选海克斯时，翻出这个英雄的小抄给对方看。小抄是开局前就排好的资料，对方自己对着选',
  inputSchema: { type: 'object', properties: { hero: { type: 'string', description: '英雄的正式名字，俗称先换成正式名字，例如 狐狸 写成 阿狸' } }, required: ['hero'] },
})
const MOST_GUESSES = 5
/** 自动认出来的，英雄定下来这么久才写理由：选人时换来换去，别每换一次都用一次模型 */
const SETTLE_MS = 6000
/** 没取到就隔一会儿再试 */
const [TRIES, RETRY_MS] = [3, 5000]
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref() })
/** 取到一半你关了开关、换了语言：后面的都不做了 */
class PutAway extends Error {}
const EMPTY = Object.freeze({ hero: null, sheet: null, trouble: null, isBusy: false })

/** 海克斯小抄：翻英雄、写理由、钉在桌面。她不看牌，也不替你选。事件：change、missed(认出了英雄，却没拿到小抄) */
export class Crib extends EventEmitter {
  /** `site` 取数据，`icons` 取装备图标，`ask(提示词, 问题)` 问一次模型，`isPlaying()` 是不是正在对局 */
  constructor({ site, icons, ask, isPlaying, log, settleMs = SETTLE_MS, retryMs = RETRY_MS }) {
    super()
    Object.assign(this, { site, icons, ask, isPlaying, log, pictures: {}, book: null, now: EMPTY, pinned: null, turn: 0, writing: new Set(), held: [], epoch: 0, shown: new Map(), settleMs, retryMs, followed: null, pinnedBy: null, isDeclined: false })
  }

  #set(changes) { this.now = { ...this.now, ...changes }; this.emit('change') }

  async #open() {
    const id = language()
    const book = await this.#unlessPutAway(this.site.book(id))
    this.book = { ...book, language: id }
    return this.book
  }

  async #unlessPutAway(work) {
    const { epoch } = this
    const result = await work
    if (epoch !== this.epoch) throw new PutAway('小抄刚收起来')
    return result
  }

  /** 排好的先后加上写好的理由。记着给你看过的样子，对局里再翻还是这一张 */
  #page(hero, book, { sheet, date, isOld }) {
    const reasons = this.site.reasons(hero.id, book.language, book.version)
    const page = { id: hero.id, name: hero.name, title: hero.title, date, isOld: isOld === true, ...readable(sheet, book.augments, reasons, book.items) }
    this.shown.set(hero.id, page)
    return page
  }

  /** 取一位英雄的小抄，顺手在后面写理由；`explain` 给了就由它决定什么时候写 */
  async #fetch(find, explain = (write) => write()) {
    const book = this.isPlaying() && this.book ? this.book : await this.#open()
    const hero = find(book.heroes)
    const same = this.isPlaying() && this.shown.get(hero.id)
    if (same) {
      // 开局前没取到的图标再试一次，字不变
      void this.#illustrate(same, book.version)
      return same
    }
    const made = await this.#unlessPutAway(this.site.hero(hero.id, book))
    this.site.remember(hero.id)
    const page = this.#page(hero, book, made)
    explain(() => this.#explain(hero, book, made))
    void this.#illustrate(page, book.version)
    return page
  }

  /** 图标后到：先看字，拿到了再补上 */
  async #illustrate(page, version) {
    const { epoch } = this
    const pictures = await this.icons.load(itemIds(page), version)
    if (epoch !== this.epoch || Object.entries(pictures).every(([id, picture]) => this.pictures[id] === picture)) return
    this.pictures = { ...this.pictures, ...pictures }
    // 已经翻到别处就不重画，免得冲掉正在输入的字
    if ([this.now.sheet?.id, this.pinned?.id].includes(page.id)) this.emit('change')
  }

  /** 这张小抄用得到的图标 */
  picturesOf(sheet) { return Object.fromEntries(itemIds(sheet).filter((id) => this.pictures[id]).map((id) => [id, this.pictures[id]])) }

  /** 每个英雄每个游戏版本只写一次；写不成就一直显示原来的说明，下次翻到再写 */
  async #explain(hero, book, made) {
    const key = `${hero.id} ${book.language}`
    const reasons = this.site.reasons(hero.id, book.language, book.version)
    const ids = unexplained(made.sheet, book.augments, reasons.why)
    if (!ids.length || this.writing.has(key)) return
    const { epoch } = this
    this.writing.add(key)
    this.emit('change')
    try {
      const { why, direction } = readWhy(await this.ask(whySystem(), whyQuestion({ hero, sheet: made.sheet, augments: book.augments, ids })), ids)
      this.site.saveReasons(hero.id, { ...reasons, why: { ...reasons.why, ...why }, direction: direction || reasons.direction })
    } catch (error) { this.log(`小抄的理由没写成：${error.message}`) } finally { this.writing.delete(key) }
    // 写的时候换了语言：理由存着就行，不拿旧语言的来换
    if (epoch === this.epoch) this.#rewrite(hero, book, made)
    else this.emit('change')
  }

  /** 开局后内容不变：写好了也先放着，这局打完再换上 */
  #rewrite(hero, book, made) {
    const isCurrent = (page) => page?.id === hero.id && book.language === language()
    if (this.isPlaying()) this.held = [...this.held, [hero, book, made]]
    else {
      const page = this.#page(hero, book, made)
      if (isCurrent(this.now.sheet)) this.now = { ...this.now, sheet: page }
      if (isCurrent(this.pinned)) this.pinned = page
    }
    this.emit('change')
  }

  /** 这局打完了，把对局里写好的换上 */
  catchUp() {
    if (this.isPlaying()) return
    const { held } = this
    this.held = []
    held.forEach((item) => this.#rewrite(...item))
  }

  /** 翻开。不给编号就是先挑英雄 */
  async show(id = null) {
    this.turn += 1
    const { turn } = this
    const known = this.book?.heroes.find((hero) => hero.id === id)
    this.#set({ hero: id === null ? null : { id, name: known?.name ?? '' }, sheet: null, trouble: null, isBusy: id !== null || !this.book })
    try {
      const sheet = id === null ? void await this.#open() : await this.#fetch((heroes) => { const hero = heroes.find((item) => item.id === id); if (!hero) throw new ShapeError('没有这个英雄'); return hero })
      if (turn === this.turn) this.#set({ sheet: sheet ?? null, isBusy: false })
    } catch (error) {
      if (error instanceof PutAway) return
      this.log(`小抄没翻开：${error.message}`)
      if (turn === this.turn) this.#set({ trouble: error instanceof ShapeError ? 'changed' : 'offline', isBusy: false })
    }
  }

  /** 钉到桌面上，再按一次取下来 */
  pin(isPinned) {
    // 自动贴上的被你取下来了，这局就不再贴
    if (!isPinned && this.pinnedBy === 'auto') this.isDeclined = true
    const page = isPinned ? this.now.sheet ?? this.pinned : null
    Object.assign(this, { pinned: page, pinnedBy: page && 'user' })
    this.emit('change')
  }

  // —— 自动认出你玩谁 ——

  get #canFollow() { return !this.isDeclined && this.pinnedBy !== 'user' }

  /** 收走自动贴的那张；你自己钉的不动 */
  #peel() {
    if (this.pinnedBy !== 'auto') return
    Object.assign(this, { pinned: null, pinnedBy: null })
    this.emit('change')
  }

  /** 贴上这位英雄的小抄。选人时给的是编号，进了游戏给的是内部名；桌上已经是这位就不动 */
  async follow({ id, key }) {
    const mine = {}
    this.followed = mine
    const isCurrent = () => this.followed === mine && this.#canFollow
    const isHim = (hero) => (id ? hero.id === id : hero.key === key)
    if (!isCurrent() || (this.pinned && this.book?.heroes.find(isHim)?.id === this.pinned.id)) return
    const find = (heroes) => { const hero = heroes.find(isHim); if (!hero) throw new ShapeError('没有这个英雄'); return hero }
    // 开局后才认出来的不写理由：写好了这局也不能换上
    const explain = async (write) => { await wait(this.settleMs); if (isCurrent() && !this.isPlaying()) write() }
    for (let left = TRIES; left > 0 && isCurrent(); left -= 1) {
      try {
        const page = await this.#fetch(find, explain)
        if (!isCurrent()) return
        Object.assign(this, { pinned: page, pinnedBy: 'auto' })
        this.emit('change')
        return
      } catch (error) {
        if (error instanceof PutAway) return
        this.log(`自动翻的小抄没拿到：${error.message}`)
        // 桌上那张是换掉的英雄，留着会看错
        if (isCurrent()) this.#peel()
        if (left > 1) await wait(this.retryMs)
      }
    }
    if (isCurrent()) this.emit('missed')
  }

  /** 不跟了，自动贴的收走。`isOver` 是这局真散了，你取下过的也就翻篇了 */
  unfollow(isOver) {
    this.followed = null
    if (isOver) this.isDeclined = false
    this.#peel()
  }

  /** 换了语言、关了开关：手上的都作废 */
  putAway() {
    this.turn += 1
    this.epoch += 1
    this.shown.clear()
    Object.assign(this, { book: null, pinned: null, pinnedBy: null, held: [], followed: null, pictures: {} })
    this.#set(EMPTY)
  }

  // —— 聊天里说一声就翻 ——

  get tools() { return [TOOL] }

  /** 不认得返回 null。告诉她的话里不带小抄内容：内容给你看，她不照着念，也就不会替你挑 */
  job(name, args) {
    if (name !== TOOL.name) return null
    const typed = typeof args?.hero === 'string' ? args.hero.trim() : ''
    if (!typed) throw new ToolError('缺少参数 hero')
    return { question: null, activity: t('正在翻小抄…'), run: async () => this.#lookUp(typed) }
  }

  async #lookUp(typed) {
    const only = (heroes) => {
      const found = pickHero(heroes, typed)
      if (!found.length) throw new ToolError('没有这个英雄，换成正式名字再试，不确定就问对方')
      if (found.length > 1) throw new ToolError(`说得不够清楚，可能是：${found.slice(0, MOST_GUESSES).map((hero) => hero.name).join('、')}。先问对方是哪个`)
      return found[0]
    }
    try {
      const { id, name } = await this.#fetch(only)
      return { text: `「${name}」的小抄已经放在聊天里，对方点开就能看，也能钉在桌面上。用一句话说翻好了就行：你看不到内容，别编海克斯的名字和效果，别提胜率，也别替对方挑。`, crib: { id, name } }
    } catch (error) {
      if (error instanceof ToolError) throw error
      if (error instanceof PutAway) throw new ToolError('对方刚把小抄关了')
      this.log(`小抄没翻开：${error.message}`)
      throw new ToolError(error instanceof ShapeError ? '数据网站换了写法，读不懂了，要等邻桌更新' : '没连上数据网站，这位英雄以前也没翻过，过会儿再试')
    }
  }

  // —— 给界面看的 ——

  view() {
    const { now, book, pinned } = this
    const heroes = now.hero ? [] : (book?.heroes ?? [])
    return { ...now, pictures: this.picturesOf(now.sheet), heroes, recent: now.hero ? [] : this.site.recent, isPinned: Boolean(pinned && pinned.id === now.sheet?.id), isWriting: this.writing.has(`${now.sheet?.id} ${language()}`) }
  }
}
