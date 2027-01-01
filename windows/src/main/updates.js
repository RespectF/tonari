import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { t } from '../core/lang.js'
import { LATEST, isNewer, readRelease } from '../core/release.js'
import { readJSON, writeJSON } from './files.js'

const [MINUTE, HOUR] = [60_000, 3_600_000]
const [TICK_MS, FIRST_MS, EVERY_MS, RETRY_MS] = [MINUTE / 2, MINUTE, 6 * HOUR, HOUR]
/** 这么久一个字节都没来，当断了 */
const STALL_MS = MINUTE
const QUIET = Object.freeze({ phase: 'idle', version: null, percent: 0, trouble: null, isChecked: false })

class WrongFile extends Error {}

/**
 * 自动更新：去 GitHub 看有没有新版，下好、核对过校验码，等你不用电脑时换上。
 * 每个版本只自动换一次；没换成就等你自己点，免得反复重启。事件：change
 */
export class Updates extends EventEmitter {
  /** `isOn()` 开没开自动更新，`canReplace` 为假的要管理员点头，不自动换；`isFree()` 这会儿能不能关掉重开，`install(文件)` 运行安装包并退出 */
  constructor({ version, folder, fetch, isOn, isFree, install, canReplace = true, log = () => {} }) {
    super()
    Object.assign(this, { version, folder, fetch, isOn, isFree, run: install, canReplace, log, state: QUIET, release: null, nextCheck: Infinity, working: null })
    this.note = path.join(folder, 'state.json')
    this.tried = readJSON(this.note, log)?.tried ?? null
  }

  /** 刚换上新版就返回 true，只有一次 */
  async start(now = Date.now()) {
    const isFresh = this.tried === this.version
    if (isFresh) { this.#remember(null); await this.#sweep() }
    this.nextCheck = now + FIRST_MS
    this.timer = setInterval(() => this.tick(Date.now()), TICK_MS)
    return isFresh
  }

  stop() { clearInterval(this.timer) }

  view() { return { ...this.state, current: this.version, isOn: this.isOn(), willInstall: this.isOn() && this.canReplace && this.release !== null && this.tried !== this.release.version } }

  async tick(now) {
    if (!this.isOn() || this.working) return
    if (this.state.phase === 'installing') return
    if (this.state.phase === 'ready' && this.view().willInstall) {
      this.working = this.install({ isStillFree: () => this.#isSurelyFree() }).finally(() => { this.working = null })
      await this.working
    } else if (now >= this.nextCheck) await (this.state.phase === 'ready' ? this.#lookAgain(now) : this.check(now))
  }

  /** 没看成就当你还在用，下次再看；下好的留着 */
  async #isSurelyFree() {
    try { return await this.isFree() } catch (error) { this.log(`没看成这会儿能不能更新：${error.message}`); return false }
  }

  /** 下好了还没换的时候又出了更新的：改下那一版。连不上就留着手上这个 */
  async #lookAgain(now) {
    this.nextCheck = now + EVERY_MS
    const next = await this.#latest().catch((error) => { this.log(`没看成有没有更新的版本：${error.message}`); return null })
    if (!next || this.state.phase !== 'ready' || !isNewer(next.version, this.release.version)) return
    this.release = null
    this.#set(QUIET)
    await this.check(now)
  }

  /** 看一次，有新的就下好。正忙着就等那一次的结果 */
  check(now = Date.now()) {
    if (this.state.phase === 'ready' || this.state.phase === 'installing') return Promise.resolve()
    this.working ??= this.#check(now).finally(() => { this.working = null })
    return this.working
  }

  async #check(now) {
    this.#set({ ...QUIET, phase: 'checking' })
    try {
      const release = await this.#latest()
      this.nextCheck = now + EVERY_MS
      if (!release || !isNewer(release.version, this.version)) { this.#set({ ...QUIET, isChecked: true }); return }
      await this.#download(release)
      this.release = release
      this.#set({ ...QUIET, phase: 'ready', version: release.version, trouble: this.tried === release.version ? t('上次没更新成，点「现在更新」再试') : null })
    } catch (error) {
      this.log(`没更新成：${error.message}`)
      this.nextCheck = now + RETRY_MS
      this.#set({ ...QUIET, trouble: error instanceof WrongFile ? t('下载的文件不对，过会儿再试') : t('没连上 GitHub，过会儿再试') })
    }
  }

  async #latest() {
    const response = await this.fetch(LATEST, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) })
    if (!response.ok) throw new Error(`GitHub 返回 ${response.status}`)
    return readRelease(await response.json())
  }

  #fileOf({ version }) { return path.join(this.folder, `Linzhuo-${version}-windows-setup.exe`) }

  /** 下到一半断了，下次接着下 */
  async #download(release) {
    const file = this.#fileOf(release)
    if (await hashOf(file) === release.hash) return
    const part = `${file}.part`
    await fs.mkdir(this.folder, { recursive: true })
    await this.#sweep(part)
    const had = (await fs.stat(part).catch(() => null))?.size ?? 0
    const from = had < release.size ? had : 0
    this.#set({ ...QUIET, phase: 'loading', version: release.version, percent: Math.floor((from / release.size) * 100) })
    await this.#pour(release, part, from)
    if (await hashOf(part) !== release.hash) { await fs.rm(part, { force: true }); throw new WrongFile('校验码对不上') }
    await fs.rename(part, file)
  }

  async #pour({ url, size }, part, from) {
    const stall = new AbortController()
    let timer
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => stall.abort(new Error('下载停住了')), STALL_MS) }
    wait()
    try {
      const response = await this.fetch(url, { headers: from ? { range: `bytes=${from}-` } : {}, signal: stall.signal })
      if (!response.ok) throw new Error(`下载时返回 ${response.status}`)
      // 服务器不接着给，就从头来
      const isResumed = from > 0 && response.status === 206
      let got = isResumed ? from : 0
      const count = async function* (body) {
        for await (const chunk of body) {
          wait()
          got += chunk.length
          if (got > size) throw new WrongFile('比说好的大')
          this.#progress(Math.floor((got / size) * 100))
          yield chunk
        }
      }.bind(this)
      const output = await fs.open(part, isResumed ? 'a' : 'w')
      await pipeline(response.body, count, output.createWriteStream(), { signal: stall.signal })
    } finally { clearTimeout(timer) }
  }

  #progress(percent) { if (percent !== this.state.percent) this.#set({ ...this.state, percent }) }

  /** 运行前再核对一次。先记下试过这一版，再交给安装包。自动换的，核对完再看一眼你回来没有 */
  async install({ isStillFree = () => true } = {}) {
    const { release } = this
    if (!release || this.state.phase !== 'ready' || !await isStillFree() || this.state.phase !== 'ready') return
    const ready = this.state
    this.#set({ ...ready, phase: 'installing', trouble: null })
    try {
      const file = this.#fileOf(release)
      if (await hashOf(file) !== release.hash) throw new WrongFile('安装包被改过或不见了')
      if (!await isStillFree()) { this.#set(ready); return }
      this.#remember(release.version)
      await this.run(file)
    } catch (error) {
      this.log(`没装上新版：${error.message}`)
      this.release = null
      this.nextCheck = Date.now() + RETRY_MS
      this.#set({ ...QUIET, trouble: t('没更新成，过会儿再试') })
    }
  }

  #remember(tried) {
    this.tried = tried
    writeJSON(this.note, { tried })
  }

  /** 旧安装包不留着占地方 */
  async #sweep(keep = null) {
    for (const name of await fs.readdir(this.folder).catch(() => [])) {
      const file = path.join(this.folder, name)
      if (/^Linzhuo-.*\.exe(\.part)?$/.test(name) && file !== keep) await fs.rm(file, { force: true }).catch((error) => this.log(`旧安装包没删掉：${error.message}`))
    }
  }

  #set(state) { this.state = state; this.emit('change') }
}

/** 没有这个文件返回 null */
async function hashOf(file) {
  const hash = createHash('sha256')
  try { await pipeline(createReadStream(file), hash) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
  return hash.digest('hex')
}
