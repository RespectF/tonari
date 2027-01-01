import { ShapeError, isId, isRecord, line, plainWords } from './crib-data.js'

/** 小抄上的推荐出装：和海克斯一样只用开局前就有的资料，不留胜率数字，也不跟着对局变。 */
const [NAME_LIMIT, EFFECT_LIMIT] = [40, 300]
/** 场数少的先垫上这么多场平均成绩，免得几百场的偶然排到前面 */
const PADDING = 5000
/** 至少占这么多才算常见，偏门的不推荐 */
const [BUILD_SHARE, PART_SHARE, LATER_SHARE] = [0.05, 0.08, 0.02]
const [MOST_BUILDS, MOST_LATER, CORE] = [2, 4, 3]

/** 装备的名字和效果，按编号查；已经下架的不要 */
export function itemBook(raw) {
  if (!isRecord(raw)) throw new ShapeError('装备资料的写法变了')
  return Object.fromEntries(Object.entries(raw).flatMap(([key, item]) => {
    const name = line(item?.name, NAME_LIMIT)
    return isId(Number(key)) && name && item.availability !== 'disabled' ? [[Number(key), { name, effect: line(plainWords(item.tooltip), EFFECT_LIMIT) }]] : []
  }))
}

const list = (value) => (Array.isArray(value) ? value : [])
const isRow = (row) => isRecord(row) && row.sampleCount > 0 && row.winRate >= 0 && row.winRate <= 1
const idsOf = (items) => list(items).map((item) => item?.id)
const sum = (rows) => rows.reduce((total, row) => total + row.sampleCount, 0)

/** 常见的里面，成绩好的在前 */
function ranked(rows, share) {
  const known = list(rows).filter(isRow)
  const games = sum(known)
  const usual = known.reduce((total, row) => total + row.sampleCount * row.winRate, 0) / (games || 1)
  const score = (row) => (row.sampleCount * row.winRate + PADDING * usual) / (row.sampleCount + PADDING)
  return known.filter((row) => row.sampleCount >= games * share).sort((a, b) => score(b) - score(a))
}

const known = (ids, items) => ids.length > 0 && ids.every((id) => items[id])

/** 一套出装：先买什么、鞋子、三件核心的先后、后面补什么 */
function outline(profile, items) {
  const route = list(profile.routes).filter(isRow).sort((a, b) => b.sampleCount - a.sampleCount)[0]
  const core = idsOf(route?.purchaseOrder ?? profile.itemSet)
  if (core.length !== CORE || !known(core, items)) return null
  const start = ranked(route?.starters, PART_SHARE).map((row) => idsOf(row.items)).find((ids) => known(ids, items)) ?? []
  // 编号 0 是「不买鞋」，那就不写鞋子这一行
  const boots = ranked(route?.boots, PART_SHARE)[0]?.item?.id
  const later = ranked(route?.laterItems, LATER_SHARE).map((row) => row.item?.id).filter((id) => items[id] && !core.includes(id) && id !== boots)
  return { start, boots: items[boots] ? boots : null, core, later: [...new Set(later)].slice(0, MOST_LATER) }
}

/** 最多两套，第二套至少有两件核心不一样才值得写。读不懂就当没有，不影响海克斯那部分 */
export function makeBuilds(raw, items) {
  const profiles = list(raw?.filtered?.archetypes).flatMap((kind) => list(kind?.profiles))
  const builds = ranked(profiles, BUILD_SHARE).map((profile) => outline(profile, items)).filter(Boolean)
  return builds.reduce((kept, build) => (kept.length < MOST_BUILDS && kept.every(({ core }) => build.core.filter((id) => !core.includes(id)).length >= 2) ? [...kept, build] : kept), [])
}

/** 一张小抄上出现的装备编号，取图标用 */
export const itemIds = (sheet) => [...new Set(list(sheet?.builds).flatMap((build) => Object.values(build).flat()).map(({ id }) => id))]

/** 换成能显示的字；资料换版后查不到的略过 */
export function readableBuilds(builds, items) {
  const words = (ids) => ids.filter((id) => items[id]).map((id) => ({ id, name: items[id].name, why: items[id].effect }))
  return list(builds).map(({ start, boots, core, later }) => ({ start: words(start), boots: words(boots === null ? [] : [boots]), core: words(core), later: words(later) }))
}
