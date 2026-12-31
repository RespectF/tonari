import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { HALF, HEAD_BYTES, artFor, posesIn, ratioOf } from '../core/art.js'
import { CHARACTER_IDS, isCharacterID, tidySheet } from '../core/config.js'
import { OUTFITS } from '../core/outfit.js'
import { language, t } from '../core/lang.js'
import { readJSON, writeJSON } from './files.js'

const MAX_OWN = 12
const listing = (folder) => { try { return fs.readdirSync(folder) } catch { return [] } }

/** 自带的角色在程序包里，你自己加的在数据目录的 `characters` 里。 */
export class People {
  constructor({ assets, own, log }) {
    Object.assign(this, { assets, own, log })
    this.localize()
  }

  /** 自带的角色按现在的语言重新读：译文只写要换的几项，没写的用原文 */
  localize() {
    this.presets = Object.fromEntries(CHARACTER_IDS.map((id) => {
      const read = (name) => readJSON(path.join(this.assets, id, `${name}.json`), this.log, { isOurs: true })
      const base = read('character')
      const local = language() === 'zh-Hans' ? {} : read(language()) ?? {}
      return [id, { ...base, ...local, lines: { ...base.lines, ...local.lines } }]
    }))
    this.reload()
  }

  /** 读不懂的、没有站姿图的文件夹跳过；和自带角色重名的不算数 */
  reload() {
    const added = listing(this.own).filter((id) => isCharacterID(id) && !CHARACTER_IDS.includes(id)).sort().flatMap((id) => {
      try {
        const sheet = tidySheet(JSON.parse(fs.readFileSync(path.join(this.own, id, 'character.json'), 'utf8')))
        return sheet && posesIn(listing(path.join(this.own, id))).stand ? [[id, sheet]] : []
      } catch (error) {
        this.log(`形象 ${id} 读不出来：${error.message}`)
        return []
      }
    })
    this.presets = { ...Object.fromEntries(CHARACTER_IDS.map((id) => [id, this.presets[id]])), ...Object.fromEntries(added) }
  }

  get ids() { return Object.keys(this.presets) }
  has(id) { return Object.hasOwn(this.presets, id) }
  isOwn(id) { return this.has(id) && !CHARACTER_IDS.includes(id) }
  folder(id) { return path.join(this.isOwn(id) ? this.own : this.assets, id) }

  /** 这个角色有哪几套衣服 */
  closet(id) { return Object.keys(OUTFITS).filter((outfit) => posesIn(listing(path.join(this.folder(id), 'outfits', outfit))).stand) }

  /** 图的地址带上修改时间，换了图不会还用旧的 */
  #urls(id, ...inside) {
    const folder = path.join(this.folder(id), ...inside)
    return Object.fromEntries(Object.entries(posesIn(listing(folder))).map(([pose, name]) => [pose, `/${['characters', id, ...inside, name].join('/')}?v=${Math.round(fs.statSync(path.join(folder, name)).mtimeMs)}`]))
  }

  /** 每个姿势的图，和站着、躲着时的宽高比 */
  art(id, outfit = null) {
    const usual = this.#urls(id)
    const images = artFor(usual, outfit ? this.#urls(id, 'outfits', outfit) : {})
    const ratio = this.#ratio(id, usual.stand)
    return { images, ratio, peekRatio: usual.peek ? this.#ratio(id, usual.peek) : ratio * HALF }
  }

  #ratio(id, url) {
    const file = path.join(this.folder(id), path.posix.basename(url.split('?')[0]))
    const head = Buffer.alloc(HEAD_BYTES)
    const handle = fs.openSync(file, 'r')
    try { fs.readSync(handle, head, 0, HEAD_BYTES, 0) } finally { fs.closeSync(handle) }
    return ratioOf(head)
  }

  portrait(id, outfit = null) { return this.art(id, outfit).images.stand }

  /** 存一个新形象，返回编号 */
  add({ png, name }) {
    if (this.ids.length - CHARACTER_IDS.length >= MAX_OWN) throw new Error(t('自己的形象最多 {count} 个，先删掉不用的', { count: MAX_OWN }))
    const id = `my-${randomBytes(4).toString('hex')}`
    const folder = path.join(this.own, id)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'stand.png'), png)
    writeJSON(path.join(folder, 'character.json'), { name, tagline: t('你自己的形象'), persona: t('温和、好奇，说话自然，像认识很久的朋友。') })
    this.reload()
    return id
  }
}
