import { EventEmitter } from 'node:events'
import { LeagueClient, lookAtGame } from './league.js'

const EVERY_MS = 3000
/** 连着这么多次都没看到客户端和对局，才算这局散了 */
const MOST_MISSES = 3
/** 游戏答了，却认不出哪一行是你：问这么多次就算了 */
const MOST_BLANKS = 10

/**
 * 认出你这把玩谁：选人时问客户端，进了游戏再问游戏核对一次——最后几秒可能刚换过，也可能选人时没认到。
 * 事件：hero({ id } 或 { key })、over(是不是真散了：你关了开关也会停，那不算)、step
 */
export class HeroScout extends EventEmitter {
  constructor({ client = new LeagueClient(), game = lookAtGame, log = () => {} } = {}) {
    super()
    Object.assign(this, { client, game, log, last: -Infinity, turn: 0, isLooking: false, step: null, isOpen: false, ...this.#fresh() })
  }

  #fresh() { return { hero: null, isChecked: false, misses: 0, blanks: 0, isSeen: false } }

  /** 每秒叫一次。`isPlaying` 是进程清单里看到了对局，客户端找不到时靠它 */
  async tick(now, isOn, isPlaying) {
    if (!isOn) { this.#stop(); return }
    if (this.isLooking || now - this.last < EVERY_MS) return
    Object.assign(this, { last: now, isLooking: true })
    const { turn } = this
    try { await this.#look(isPlaying, () => turn === this.turn) } catch (error) { this.log(`没认出这把玩谁：${error.message}`) } finally { this.isLooking = false }
  }

  #stop() {
    this.turn += 1
    this.last = -Infinity
    this.client.reset()
    const hadHero = this.hero !== null
    Object.assign(this, this.#fresh())
    if (hadHero) this.emit('over', false)
    this.#enter(null)
  }

  #enter(step) {
    if (step === this.step) return
    this.step = step
    this.emit('step')
  }

  async #look(isPlaying, isCurrent) {
    const client = await this.client.look()
    if (!isCurrent()) return
    const step = client?.step ?? (isPlaying ? 'play' : null)
    // 找不到客户端时全看进程清单，它说没了就是没了，不用再等几次
    if (step === null && this.isSeen) { this.#over(); return }
    this.isSeen = client === null && isPlaying
    if (step === null) { this.misses += 1; if (this.misses >= MOST_MISSES) this.#over(); return }
    this.misses = 0
    if (step === 'idle') { this.#over(); return }
    this.#enter(step)
    if (step === 'select') { if (client.champion !== null && client.champion !== this.hero) this.#found({ id: client.champion }); return }
    if (!this.isChecked) await this.#check(isCurrent)
  }

  /** 不是海克斯大乱斗的，这局不再问 */
  async #check(isCurrent) {
    const game = await this.game()
    if (!isCurrent() || !game) return
    if (game.champion) this.#found({ key: game.champion })
    else if (game.isMayhem) this.blanks += 1
    this.isChecked = !game.isMayhem || game.champion !== null || this.blanks >= MOST_BLANKS
  }

  #found(hero) {
    Object.assign(this, { hero: hero.id ?? hero.key, isOpen: true })
    this.emit('hero', hero)
  }

  /** 中途关过开关的那局，散了也要说一声 */
  #over() {
    const { isOpen } = this
    Object.assign(this, { ...this.#fresh(), isOpen: false })
    this.#enter(null)
    if (isOpen) this.emit('over', true)
  }
}
