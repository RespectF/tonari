import { ShapeError, isId, isRecord, line, plainWords } from './crib-data.js'
import { makeBuilds, readableBuilds } from './crib-items.js'

export { ShapeError }

/** 海克斯小抄的算法：只用开局前就有的资料，只分「优先」「其次」和「绕开」，任何地方都不留胜率数字。 */
export const KINDS = ['prismatic', 'gold', 'silver']
/** 四次选择分别在几级 */
export const LEVELS = [1, 7, 11, 15]
export const SOURCE = 'https://aramkit.cn/'

/** 场数少的先垫上这么多场平均成绩，免得几百场的偶然排到前面 */
const PADDING = 2000
const [GOOD_FROM, BAD_FROM] = [0.01, -0.02]
/** 每格至少列这么多：够好的不满，就按先后拿「其次」补齐 */
const FEWEST = 10
/** 补齐时先用场数够的，太少的说明不了什么 */
const FEWEST_GAMES = 200
const [MOST_GOOD, MOST_BAD, MOST_PAIRS] = [12, 12, 3]
const [NAME_LIMIT, EFFECT_LIMIT] = [40, 400]

function need(isRight, what) { if (!isRight) throw new ShapeError(`${what}的写法变了`) }

// —— 资料 ——

/** 最新一版数据在哪。路径要拼进网址，只认规规矩矩的 */
export function tidyVersion(raw) {
  const found = Array.isArray(raw?.versions) ? raw.versions.find((item) => item?.version === raw.latest) : null
  need(found, '版本清单')
  const { version, dataPath, resourcePath, dataDate } = found
  need(/^\d{1,3}\.\d{1,3}$/.test(version) && /^data\/\w[\w.-]{0,80}$/.test(dataPath) && /^resources\/\w[\w.-]{0,80}$/.test(resourcePath) && /^\d{4}-\d{2}-\d{2}$/.test(dataDate), '版本清单')
  return { version, dataPath, resourcePath, date: dataDate }
}

const FIRST_OF = [...'阿八嚓哒妸发旮哈讥咔垃妈拏噢妑七呥仨他穵夕丫帀']
const LETTERS = 'abcdefghjklmnopqrstwxyz'
const byPinyin = new Intl.Collator('zh-Hans-CN-u-co-pinyin')
/** 拼音首字母：阿狸 → al。靠系统自带的拼音排序，不带字典 */
export const initials = (text) => [...text].filter((char) => /\p{Script=Han}/u.test(char)).map((char) => LETTERS[FIRST_OF.findLastIndex((mark) => byPinyin.compare(mark, char) <= 0)] ?? '').join('')

/** 英雄清单。简体的资料里 `title` 才是平时叫的名字，别的语言是 `name` */
export function heroBook(raw, language) {
  need(isRecord(raw), '英雄资料')
  const heroes = Object.entries(raw).flatMap(([key, item]) => {
    const names = [line(item?.name, NAME_LIMIT), line(item?.title, NAME_LIMIT)]
    const [name, title] = language === 'zh-Hans' ? names.reverse() : names
    if (!isId(Number(key)) || !name) return []
    const nicknames = (Array.isArray(item.aliases) ? item.aliases : []).slice(0, 10).map((alias) => line(alias, NAME_LIMIT))
    // 内部名和界面语言无关，游戏里靠它认英雄
    return [{ id: Number(key), key: line(item.riotId, NAME_LIMIT).toLowerCase(), name, title, nickname: nicknames[0] ?? '', words: [name, title, line(item.riotId, NAME_LIMIT), ...nicknames].filter(Boolean), short: language.startsWith('zh') ? initials(name) : '' }]
  })
  need(heroes.length > 0, '英雄资料')
  return heroes
}

/** 海克斯的名字、颜色和效果，按编号查；已经下架的不要 */
export function augmentBook(raw) {
  need(isRecord(raw), '海克斯资料')
  const rows = Object.entries(raw).flatMap(([key, item]) => {
    const name = line(item?.name, NAME_LIMIT)
    if (!isId(Number(key)) || !name || !KINDS.includes(item.rarity) || item.availability === 'disabled') return []
    return [[Number(key), { name, kind: item.rarity, effect: line(plainWords(item.tooltip), EFFECT_LIMIT) }]]
  })
  need(rows.length > 0, '海克斯资料')
  return Object.fromEntries(rows)
}

// —— 找英雄 ——

const plain = (text) => text.toLowerCase().replace(/[\s·・.'’&-]/g, '')

/** 名字、俗称、英文名、拼音首字母都认；越像的越靠前 */
export function findHeroes(heroes, typed) {
  const wanted = plain(line(typed, NAME_LIMIT))
  if (!wanted) return []
  const rank = ({ words, short }) => {
    const names = words.map(plain)
    if (names.includes(wanted) || short === wanted) return 0
    if (names.some((name) => name.startsWith(wanted)) || (short && short.startsWith(wanted))) return 1
    return names.some((name) => name.includes(wanted)) ? 2 : 3
  }
  return heroes.map((hero) => ({ hero, rank: rank(hero) })).filter((item) => item.rank < 3).sort((a, b) => a.rank - b.rank)
}

/** 说得够清楚就只剩一个，不清楚就把像的都给出来 */
export function pickHero(heroes, typed) {
  const found = findHeroes(heroes, typed)
  return found.filter((item) => item.rank === found[0].rank).map((item) => item.hero)
}

// —— 排小抄 ——

const isRow = (row) => isId(row?.id) && Number.isFinite(row.sampleCount) && row.sampleCount >= 0 && row.winRate >= 0 && row.winRate <= 1

/** 一种颜色分三档。补进「其次」的不会又出现在「绕开」里 */
function sortKind(mine) {
  const good = mine.filter(({ lift }) => lift >= GOOD_FROM).slice(0, MOST_GOOD)
  const rest = mine.filter((row) => !good.includes(row))
  const more = [...rest.filter(({ games }) => games >= FEWEST_GAMES), ...rest.filter(({ games }) => games < FEWEST_GAMES)].slice(0, Math.max(0, FEWEST - good.length))
  const bad = rest.filter((row) => row.lift <= BAD_FROM && !more.includes(row)).reverse().slice(0, MOST_BAD)
  const ids = (rows) => rows.map(({ id }) => id)
  return { good: ids(good), more: ids(more), bad: ids(bad) }
}

/** 某一次选择：比这一次的平均水平好多少，分颜色排出先后 */
function sortStage(raw, augments, canAppear) {
  need(Array.isArray(raw), '海克斯数据')
  const rows = raw.filter(isRow)
  const games = rows.reduce((sum, row) => sum + row.sampleCount, 0)
  need(games > 0, '海克斯数据')
  const usual = rows.reduce((sum, row) => sum + row.sampleCount * row.winRate, 0) / games
  const ranked = rows.filter((row) => augments[row.id] && canAppear(row.id))
    .map((row) => ({ id: row.id, games: row.sampleCount, lift: (row.sampleCount * row.winRate + PADDING * usual) / (row.sampleCount + PADDING) - usual })).sort((a, b) => b.lift - a.lift)
  return Object.fromEntries(KINDS.map((kind) => [kind, sortKind(ranked.filter(({ id }) => augments[id].kind === kind))]))
}

/** 凑到一起更好的几对，每个海克斯只出现一次 */
function choosePairs(raw, augments) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const ids = Array.isArray(item?.augmentIds) ? item.augmentIds : []
    if (ids.length !== 2 || ids[0] === ids[1] || !(item.sampleCount >= PADDING) || ids.some((id) => !isId(id) || !augments[id] || seen.has(id))) return []
    ids.forEach((id) => seen.add(id))
    return [ids]
  }).slice(0, MOST_PAIRS)
}

/** 排法改了就加一，存在本机的旧小抄会重新排 */
export const SHEET_RULE = 2

/** 一个英雄的小抄，只记编号和先后 */
export function makeSheet(raw, id, augments, items = {}) {
  need(raw?.champion?.id === id && isRecord(raw.augments?.stages), '英雄数据')
  const limits = new Map((Array.isArray(raw.augments.all) ? raw.augments.all : []).map((row) => [row?.id, row?.availableStages]))
  const stages = LEVELS.map((_level, index) => sortStage(raw.augments.stages[index + 1], augments, (augment) => { const only = limits.get(augment); return !Array.isArray(only) || !only.length || only.includes(index + 1) }))
  return { stages, pairs: choosePairs(raw.augmentCombinations, augments), builds: makeBuilds(raw.builds, items) }
}

const cells = (sheet) => sheet.stages.flatMap((stage) => KINDS.map((kind) => stage[kind]))
const once = (ids) => [...new Set(ids)]
/** 列出来推荐的：优先和其次都算 */
export const goodOnes = (sheet) => once(cells(sheet).flatMap(({ good, more = [] }) => [...good, ...more]))
export const badOnes = (sheet) => once(cells(sheet).flatMap(({ bad }) => bad))

/** 换成能显示的字。理由没写好的先放原来的说明；资料换版后查不到的略过 */
export function readable(sheet, augments, { why = {}, direction = '' } = {}, items = {}) {
  // 旧版存下来的没有「其次」
  const known = (ids = []) => ids.filter((id) => augments[id])
  const words = (ids) => known(ids).map((id) => ({ name: augments[id].name, why: why[id] ?? augments[id].effect }))
  return {
    direction, builds: readableBuilds(sheet.builds, items), pairs: sheet.pairs.filter((pair) => known(pair).length === 2).map((pair) => pair.map((id) => augments[id].name)),
    stages: sheet.stages.map((stage) => Object.fromEntries(KINDS.map((kind) => [kind, { good: words(stage[kind].good), more: words(stage[kind].more), bad: known(stage[kind].bad).map((id) => augments[id].name) }]))),
  }
}
