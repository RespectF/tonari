import { EventEmitter } from 'node:events'
import { execFile } from 'node:child_process'
import path from 'node:path'

const GAME = 'League of Legends.exe'
const EVERY_MS = 10_000
/** 连着这么多次看不了，才不再当你在打 */
const MOST_MISSES = 6

/** 只看进程清单里有没有这个名字：不打开游戏的进程，不读它的内存和文件。客户端是另一个名字，在选英雄时不算对局 */
export const leagueRunning = () => new Promise((resolve, reject) => {
  if (process.platform !== 'win32') { resolve(false); return }
  const program = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tasklist.exe')
  execFile(program, ['/FI', `IMAGENAME eq ${GAME}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 8000 }, (error, output) => { if (error) reject(error); else resolve(output.includes(`"${GAME}"`)) })
})

/** 你是不是正在打一局。事件：change(是不是, 是不是真的打完了)：你把开关关掉也会变，那不算打完 */
export class MatchWatch extends EventEmitter {
  constructor({ look = async () => false, log = () => {} }) {
    super()
    Object.assign(this, { look, log, isPlaying: false, looking: null, last: -Infinity, turn: 0, misses: 0 })
  }

  /** 现在就看一次；看不了返回 null，不当成没在打 */
  check() {
    this.looking ??= this.look().catch((error) => { this.log(`看不了有没有在打游戏：${error.message}`); return null }).finally(() => { this.looking = null })
    return this.looking
  }

  /** 每秒叫一次，隔一阵才真去看；关着就不看 */
  async tick(now, isOn) {
    if (!isOn) { this.turn += 1; this.last = -Infinity; this.misses = 0; this.#set(false, false); return }
    if (now - this.last < EVERY_MS) return
    this.last = now
    const { turn } = this
    const isPlaying = await this.check()
    if (turn !== this.turn) return
    this.misses = isPlaying === null ? this.misses + 1 : 0
    if (isPlaying !== null) this.#set(isPlaying)
    else if (this.misses >= MOST_MISSES) this.#set(false)
  }

  #set(isPlaying, isOver = !isPlaying) {
    if (isPlaying === this.isPlaying) return
    this.isPlaying = isPlaying
    this.emit('change', isPlaying, isOver)
  }
}
