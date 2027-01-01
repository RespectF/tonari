/** 自编的小份数据，写法和 ARAMKit 的一样，数字都是假的 */
const effect = (text) => ({ blocks: [{ role: 'paragraph', spans: [{ type: 'text', text }, { type: 'icon', label: '图标', asset: 'x.webp' }] }] })
const augment = (name, rarity, more = {}) => ({ name, rarity, availability: 'available', tooltip: effect(`${name}的效果`), ...more })

export const heroes = {
  103: { name: '九尾妖狐', title: '阿狸', riotId: 'Ahri', aliases: ['狐狸'] }, 157: { name: '疾风剑豪', title: '亚索', riotId: 'Yasuo' },
  54: { name: '熔岩巨兽', title: '墨菲特', riotId: 'Malphite', aliases: ['石头人'] }, 266: { name: '暗裔剑魔', title: '亚托克斯', riotId: 'Aatrox' },
}
export const augments = {
  11: augment('黄金甲', 'gold'), 12: augment('黄金乙', 'gold'), 13: augment('黄金丙', 'gold'), 14: augment('黄金丁', 'gold'), 15: augment('黄金戊', 'gold'),
  21: augment('白银甲', 'silver'), 31: augment('棱彩甲', 'prismatic'), 99: augment('下架的', 'gold', { availability: 'disabled' }),
}
export const items = Object.fromEntries([[1001, '布鞋'], [1036, '长剑'], [3006, '战靴'], [3111, '水银鞋'], [6676, '收集者'], [3031, '无尽'], [3036, '致意'], [3032, '荒野箭'], [3085, '飓风'], [3072, '饮血剑'], [6333, '死舞'], [9999, '下架剑', 'disabled']].map(([id, name, availability = 'available']) => [id, { name, availability, tooltip: effect(`${name}的效果`) }]))
const row = (sampleCount, winRate, more) => ({ sampleCount, winRate, ...more })
const all = (ids) => ids.map((id) => ({ id }))
const profile = (count, winRate, core, more = {}) => row(count, winRate, { itemSet: all(core), routes: [row(count, winRate, {
  purchaseOrder: all(core), starters: [row(300, 0.9, { items: all([3111]) }), row(count / 2, 0.52, { items: all([1036, 1001]) })],
  boots: [row(count / 3, 0.55, { item: { id: 3006 } }), row(count / 3, 0.5, { item: { id: 0 } })], laterItems: [row(count / 5, 0.56, { item: { id: 6333 } }), row(count / 5, 0.53, { item: { id: 3072 } }), row(count / 5, 0.6, { item: { id: 9999 } }), row(9, 0.99, { item: { id: 3085 } })], ...more,
})] })
/** 四套：最好的、只差一件的、差得多的、没什么人用的 */
export const builds = { filtered: { archetypes: [{ profiles: [profile(800_000, 0.54, [6676, 3031, 3036]), profile(300_000, 0.53, [3032, 3031, 3036]), profile(400_000, 0.5, [3032, 3085, 3031])] }, { profiles: [profile(900, 0.7, [3072, 6333, 3085])] }] } }
export function numbers(id) {
  const rows = [[11, 60_000, 0.58], [12, 50_000, 0.54], [13, 50_000, 0.45], [14, 50_000, 0.42], [15, 50, 0.9], [21, 40_000, 0.55], [31, 40_000, 0.56], [99, 40_000, 0.6]].map(([augmentId, sampleCount, winRate]) => ({ id: augmentId, sampleCount, winRate }))
  return {
    champion: { id }, augments: { all: rows.map((row) => ({ ...row, availableStages: row.id === 21 ? [1, 2] : [1, 2, 3, 4] })), stages: { 1: rows, 2: rows, 3: rows, 4: rows } },
    builds, augmentCombinations: [{ augmentIds: [12, 31], sampleCount: 300 }, { augmentIds: [11, 31], sampleCount: 9000 }, { augmentIds: [11, 21], sampleCount: 9000 }],
  }
}

/** 一个像素的假图标 */
export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO40BAAAAPEAaEvgXb/AAAAAElFTkSuQmCC', 'base64')

/** 假网站：`mode` 是 online、offline 或 changed（英雄数据换了写法） */
export function fakeSite() {
  const site = {
    asked: [], mode: 'online', hasItems: true, hasIcons: false, path: '16.24-old', date: '2026-12-31',
    publish(path, date) { Object.assign(site, { path, date }) },
    async fetch(url) {
      site.asked.push(url)
      if (site.mode === 'offline') throw new Error('断网')
      const { pathname } = new URL(url)
      if (pathname.startsWith('/cdn/')) return site.hasIcons ? new Response(png) : new Response('', { status: 404 })
      if (pathname.endsWith('items.json') && !site.hasItems) return new Response('', { status: 500 })
      const id = Number(/champion-details\/(\d+)\.json$/.exec(pathname)?.[1])
      const body = pathname === '/data/versions.json' ? { latest: '16.24', versions: [{ version: '16.24', dataPath: `data/${site.path}`, resourcePath: 'resources/16.24-r', dataDate: site.date }] }
        : pathname === '/versions.json' ? { nothing: true } : pathname.endsWith('champions.json') ? heroes : pathname.endsWith('augments.json') ? augments : pathname.endsWith('items.json') ? items : site.mode === 'changed' ? { nothing: true } : numbers(id)
      return new Response(JSON.stringify(body), { status: 200 })
    },
  }
  return site
}
