import path from 'node:path'
import { SHEET_RULE, ShapeError, augmentBook, heroBook, makeSheet, tidyVersion } from '../core/crib.js'
import { itemBook } from '../core/crib-items.js'
import { readJSON, writeJSON } from './files.js'
import { readBytes } from './site-fetch.js'

const BASE = 'https://data.aramkit.cn'
const LOCALES = { 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', en: 'en-US', ja: 'ja-JP' }
/** 隔这么久才问一次有没有新数据 */
const CHECK_MS = 6 * 3_600_000
/** 没问到就先歇一会儿，免得每翻一位都干等 */
const REST_MS = 3 * 60_000
const [TIMEOUT_MS, VERSION_TIMEOUT_MS] = [12_000, 6000]
const MAX_BYTES = 4_000_000

async function readText(response) {
  try { return (await readBytes(response, MAX_BYTES)).toString('utf8') } catch (error) { throw error instanceof RangeError ? new ShapeError(error.message) : error }
}

/**
 * ARAMKit 的数据。它的条款允许引用、要求标明来源，不许批量抓取，所以翻到哪个英雄才取哪个，同一版只取一次；
 * 存在本机的只有名字、说明和排好的先后，不存原始数据，也不碰它禁止访问的 `/api/`。
 */
export class Aramkit {
  constructor({ folder, fetch, log, now = Date.now }) { Object.assign(this, { folder, fetch, log, now, asking: new Map(), missedAt: -Infinity, itemsMissedAt: -Infinity }) }

  #file(name) { return path.join(this.folder, `${name}.json`) }
  #read(name) { return readJSON(this.#file(name), this.log) }
  #save(name, value) { try { writeJSON(this.#file(name), value) } catch (error) { this.log(`小抄没存上：${error.message}`) } }

  /** 同一份正在取就等同一个结果，不重复去要 */
  #get(address, timeout = TIMEOUT_MS) {
    const started = this.asking.get(address)
    if (started) return started
    const asking = this.#download(address, timeout).finally(() => this.asking.delete(address))
    this.asking.set(address, asking)
    return asking
  }

  async #download(address, timeout) {
    const response = await this.fetch(`${BASE}/${address}`, { signal: AbortSignal.timeout(timeout) })
    if (response.status === 404) {
      // 可能是换了新版、旧的撤了：下次重新问版本
      const saved = this.#read('version')
      if (saved) this.#save('version', { ...saved, checkedAt: 0 })
      throw new ShapeError(`找不到 ${address}`)
    }
    if (!response.ok) throw new Error(`ARAMKit 返回 ${response.status}`)
    const text = await readText(response)
    try { return JSON.parse(text) } catch { throw new ShapeError(`${address} 不是 JSON`) }
  }

  /** 拿不到新的就用存着的，`isOld` 告诉界面说一声；一份都没有才报错 */
  async #freshOr(saved, make) {
    try { return await make() } catch (error) {
      this.log(`没拿到小抄的数据：${error.message}`)
      if (!saved) throw error
      return { ...saved, isOld: true }
    }
  }

  async #version() {
    const saved = this.#read('version')
    const age = this.now() - (saved?.checkedAt ?? -Infinity)
    if (saved?.dataPath && age >= 0 && age < CHECK_MS) return saved
    if (saved?.dataPath && Math.abs(this.now() - this.missedAt) < REST_MS) return { ...saved, isOld: true }
    return this.#freshOr(saved?.dataPath ? saved : null, async () => {
      const latest = { ...tidyVersion(await this.#get('data/versions.json', VERSION_TIMEOUT_MS).catch((error) => { this.missedAt = this.now(); throw error })), checkedAt: this.now() }
      this.#save('version', latest)
      return latest
    })
  }

  /** 出装是附带的：这一份没拿到，海克斯照样能翻，歇一会儿再试。没拿到返回 null */
  async #items(folder) {
    if (Math.abs(this.now() - this.itemsMissedAt) < REST_MS) return null
    try { return itemBook(await this.#get(`${folder}/items.json`)) } catch (error) {
      this.itemsMissedAt = this.now()
      this.log(`没拿到装备资料：${error.message}`)
      return null
    }
  }

  /** 英雄、海克斯和装备的名字，跟着界面语言。装备那份缺着时存成 null，下次补上 */
  async book(language) {
    const name = `names-${language}`
    const stored = this.#read(name)
    const saved = Array.isArray(stored?.heroes) && stored.heroes.every((hero) => typeof hero?.key === 'string') && stored.augments ? stored : null
    const book = await this.#freshOr(saved, async () => {
      const latest = await this.#version()
      const isOld = latest.isOld === true
      const isSame = saved?.resourcePath === latest.resourcePath
      if (isSame && (saved.items || isOld)) return { ...saved, isOld }
      const folder = `${latest.resourcePath}/${LOCALES[language] ?? LOCALES.en}/resources`
      const names = isSame ? saved : await this.#names(folder, language, latest)
      const made = { ...names, items: await this.#items(folder) }
      this.#save(name, made)
      return { ...made, isOld }
    })
    return { ...book, items: book.items ?? {} }
  }

  async #names(folder, language, { resourcePath, version }) {
    const [heroes, augments] = await Promise.all(['champions', 'augments'].map((file) => this.#get(`${folder}/${file}.json`)))
    return { resourcePath, version, heroes: heroBook(heroes, language), augments: augmentBook(augments) }
  }

  /** 一个英雄排好的小抄，`date` 是数据日期。没有装备资料时出装存成 null，等有了再排 */
  async hero(id, { augments, items }) {
    const name = `hero-${id}`
    const stored = this.#read(name)
    const saved = Array.isArray(stored?.sheet?.stages) ? stored : null
    const hasItems = Object.keys(items).length > 0
    return this.#freshOr(saved, async () => {
      const latest = await this.#version()
      const isOld = latest.isOld === true
      const isWhole = saved?.rule === SHEET_RULE && (Array.isArray(saved.sheet.builds) || !hasItems)
      if (saved?.dataPath === latest.dataPath && (isWhole || isOld)) return { ...saved, isOld }
      const sheet = makeSheet(await this.#get(`${latest.dataPath}/stats/all/champion-details/${id}.json`), id, augments, items)
      const made = { rule: SHEET_RULE, dataPath: latest.dataPath, date: latest.date, sheet: { ...sheet, builds: hasItems ? sheet.builds : null } }
      this.#save(name, made)
      return { ...made, isOld }
    })
  }

  // —— 写好的理由和最近翻过的，也放在一起 ——

  /** 换了游戏版本，海克斯的效果可能改过，理由要重写；只是数据日期变了就接着用 */
  reasons(id, language, version) {
    const saved = this.#read(`why-${id}-${language}`)
    return saved?.version === version && saved.why ? saved : { language, version, why: {}, direction: '' }
  }

  saveReasons(id, reasons) { this.#save(`why-${id}-${reasons.language}`, reasons) }
  get recent() { const saved = this.#read('recent'); return Array.isArray(saved) ? saved.filter(Number.isInteger) : [] }
  remember(id) { this.#save('recent', [id, ...this.recent.filter((other) => other !== id)].slice(0, 6)) }
}
