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
export function numbers(id) {
  const rows = [[11, 60_000, 0.58], [12, 50_000, 0.54], [13, 50_000, 0.45], [14, 50_000, 0.42], [15, 50, 0.9], [21, 40_000, 0.55], [31, 40_000, 0.56], [99, 40_000, 0.6]].map(([augmentId, sampleCount, winRate]) => ({ id: augmentId, sampleCount, winRate }))
  return {
    champion: { id }, augments: { all: rows.map((row) => ({ ...row, availableStages: row.id === 21 ? [1, 2] : [1, 2, 3, 4] })), stages: { 1: rows, 2: rows, 3: rows, 4: rows } },
    augmentCombinations: [{ augmentIds: [12, 31], sampleCount: 300 }, { augmentIds: [11, 31], sampleCount: 9000 }, { augmentIds: [11, 21], sampleCount: 9000 }],
  }
}

/** 假网站：`mode` 是 online、offline 或 changed（英雄数据换了写法） */
export function fakeSite() {
  const site = {
    asked: [], mode: 'online', path: '16.24-old', date: '2026-12-31',
    publish(path, date) { Object.assign(site, { path, date }) },
    async fetch(url) {
      site.asked.push(url)
      if (site.mode === 'offline') throw new Error('断网')
      const { pathname } = new URL(url)
      const id = Number(/champion-details\/(\d+)\.json$/.exec(pathname)?.[1])
      const body = pathname === '/data/versions.json' ? { latest: '16.24', versions: [{ version: '16.24', dataPath: `data/${site.path}`, resourcePath: 'resources/16.24-r', dataDate: site.date }] }
        : pathname === '/versions.json' ? { nothing: true } : pathname.endsWith('champions.json') ? heroes : pathname.endsWith('augments.json') ? augments : site.mode === 'changed' ? { nothing: true } : numbers(id)
      return new Response(JSON.stringify(body), { status: 200 })
    },
  }
  return site
}
