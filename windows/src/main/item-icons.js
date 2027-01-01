import fs from 'node:fs'
import path from 'node:path'
import { isId } from '../core/crib-data.js'
import { readBytes } from './site-fetch.js'

/** Riot 官方给第三方用的素材库 */
const BASE = 'https://ddragon.leagueoflegends.com/cdn'
const VERSION = /^\d{1,3}\.\d{1,3}$/
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const MAX_BYTES = 200_000
const [TIMEOUT_MS, REST_MS, AT_ONCE] = [10_000, 3 * 60_000, 4]

const isPicture = (bytes) => bytes.subarray(0, PNG.length).equals(PNG)
const asAddress = (bytes) => `data:image/png;base64,${bytes.toString('base64')}`
const isOlder = (one, other) => { const [[a, b], [c, d]] = [one, other].map((version) => version.split('.').map(Number)); return a === c ? b < d : a < c }

/** 装备图标：小抄上出现哪件才取哪件，同一版只取一次，存在本机。没取到就没有，不影响看小抄 */
export class ItemIcons {
  constructor({ folder, fetch, log, now = Date.now }) { Object.assign(this, { folder, fetch, log, now, tidied: new Set(), got: new Map(), asking: new Map(), missed: new Map() }) }

  /** 返回 `{ 编号: 图片 }`，只有拿到的 */
  async load(ids, version) {
    if (!VERSION.test(version ?? '')) return {}
    this.#tidy(version)
    const left = ids.filter(isId)
    const found = []
    const work = async () => { for (let id = left.shift(); id !== undefined; id = left.shift()) found.push([id, await this.#one(id, version)]) }
    await Promise.all(Array.from({ length: AT_ONCE }, work))
    return Object.fromEntries(found.filter(([, image]) => image))
  }

  /** 换了游戏版本，图标可能改过，更旧的删掉 */
  #tidy(version) {
    if (this.tidied.has(version)) return
    this.tidied.add(version)
    try {
      const names = fs.existsSync(this.folder) ? fs.readdirSync(this.folder) : []
      const old = names.filter((name) => { const its = name.replace(/^icons-/, ''); return its !== name && VERSION.test(its) && isOlder(its, version) })
      old.forEach((name) => fs.rmSync(path.join(this.folder, name), { recursive: true, force: true }))
    } catch (error) { this.log(`旧的装备图标没删掉：${error.message}`) }
  }

  #one(id, version) {
    const { got, asking, missed } = this
    const key = `${version}/${id}`
    if (got.has(key)) return got.get(key)
    if (this.now() - (missed.get(key) ?? -Infinity) < REST_MS) return null
    if (!asking.has(key)) {
      asking.set(key, this.#fetchOne(id, version).then((image) => { got.set(key, image); return image }, (error) => {
        missed.set(key, this.now())
        this.log(`没拿到装备图标 ${id}：${error.message}`)
        return null
      }).finally(() => asking.delete(key)))
    }
    return asking.get(key)
  }

  async #fetchOne(id, version) {
    const file = path.join(this.folder, `icons-${version}`, `${id}.png`)
    const saved = fs.existsSync(file) ? fs.readFileSync(file) : null
    if (saved && isPicture(saved)) return asAddress(saved)
    const response = await this.fetch(`${BASE}/${version}.1/img/item/${id}.png`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response.ok) throw new Error(`返回 ${response.status}`)
    const bytes = await readBytes(response, MAX_BYTES)
    if (!isPicture(bytes)) throw new Error('不是图片')
    this.#save(file, bytes)
    return asAddress(bytes)
  }

  /** 先写到旁边再换名，写到一半断了也不会留下半张图 */
  #save(file, bytes) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(`${file}.part`, bytes)
      fs.renameSync(`${file}.part`, file)
    } catch (error) { this.log(`装备图标没存上：${error.message}`) }
  }
}
