import { KINDS, LEVELS, SOURCE, findHeroes } from '../core/crib.js'
import { BUILDS, buildName, buildParts, dayName, itemIcon, levelName, origin, tape } from './crib-parts.js'
import { el, icon, iconButton } from './icons.js'
import { t } from './i18n.js'

const { send } = window.desk
const MOST_FOUND = 30

/** 正看着第几次选择、哪种颜色；换英雄就从头看 */
let spot = { hero: null, stage: 0, kind: KINDS[0], top: 0 }

/** 聊天里的一张卡片，点开就是小抄 */
export const cribCard = ({ crib, text }) => el('button', { class: 'cardlet', onclick: () => send('crib:open', crib) }, icon('book'), el('span', {}, el('b', {}, text), el('small', {}, t('四次选择和出装都在里面，点开看'))), icon('right'))

// —— 挑英雄 ——

const heroRow = (hero) => el('button', { onclick: () => send('crib:open', hero.id) }, el('b', {}, hero.name), el('small', {}, hero.title), hero.nickname && el('small', { class: 'nick' }, hero.nickname))

function pickView({ heroes, recent }) {
  const list = el('div', { class: 'found' })
  const lately = recent.map((id) => heroes.find((hero) => hero.id === id)).filter(Boolean)
  const fill = (typed) => {
    const found = findHeroes(heroes, typed).slice(0, MOST_FOUND).map((item) => item.hero)
    const isTyped = typed.trim() !== ''
    const shown = isTyped ? found : lately
    list.replaceChildren(...[!isTyped && lately.length > 0 && el('h2', {}, t('最近翻过')), shown.length > 0 && el('div', { class: 'group' }, ...shown.map(heroRow)),
      !shown.length && el('p', { class: 'nothing' }, isTyped ? t('没找到「{typed}」。写名字、俗称、拼音首字母或英文名都行。', { typed }) : t('开局前翻一下：四次选择各优先拿什么、绕开什么。'))].filter(Boolean))
  }
  const input = el('input', { type: 'text', maxLength: 40, placeholder: t('这把玩谁？例如 狐狸、mft、yasuo'), 'aria-label': t('找英雄'), oninput: () => fill(input.value) })
  // 只剩一个，或者回车就要第一个
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) list.querySelector('.group button')?.click() })
  fill('')
  requestAnimationFrame(() => input.focus())
  return [el('div', { class: 'find' }, input), list, el('div', { class: 'origin' }, origin())]
}

// —— 一张小抄 ——

const nothing = (words, ...buttons) => el('div', { class: 'nothing' }, el('p', {}, words), el('div', { class: 'chips' }, ...buttons))
const onSite = () => el('button', { class: 'soft', onclick: () => send('link:open', SOURCE) }, t('去 ARAMKit 网页看'))

function troubleView({ trouble, hero }) {
  const again = el('button', { class: 'primary', onclick: () => send('crib:open', hero?.id ?? null) }, t('再试一次'))
  return [nothing(trouble === 'changed' ? t('ARAMKit 换了数据的写法，我看不懂了，不敢乱念。等邻桌更新，着急的话先去网页上看。') : t('没连上 ARAMKit。翻过的英雄存在本机，没翻过的要连上网才行。'), onSite(), again)]
}

/** 出装：指着装备能看到效果；核心三件按先后标上号 */
function buildLeaf(sheet, pictures) {
  if (!sheet.builds.length) return [el('p', { class: 'off' }, t('这位英雄还没有足够的出装资料'))]
  return sheet.builds.flatMap((build, index) => [el('h3', {}, buildName(index)), el('dl', { class: 'build' }, ...buildParts(build).flatMap(({ key, name, items }) => [el('dt', {}, name), el('dd', { class: key }, ...items.map((item) => el('span', { class: 'item', title: item.why }, itemIcon(item, pictures), el('b', {}, item.name))))]))])
}

/** 一行一个：名字和理由 */
const reasons = (rows) => el('dl', {}, ...rows.flatMap(({ name, why }) => [el('dt', {}, name), el('dd', {}, why)]))

function leaf(sheet, pictures) {
  if (spot.stage === BUILDS) return buildLeaf(sheet, pictures)
  const { good, more, bad } = sheet.stages[spot.stage][spot.kind]
  return [
    el('h3', {}, t('看到就优先'), good.length > 1 && el('small', {}, t('越靠前越合适'))), good.length ? reasons(good) : el('p', { class: 'off' }, t('这一格没有特别突出的')),
    ...(more.length ? [el('h3', {}, t('其次')), reasons(more)] : []),
    ...(bad.length ? [el('h3', {}, t('尽量绕开')), el('p', { class: 'off' }, bad.join(t('、')))] : []),
    ...(sheet.direction ? [el('h3', {}, t('三张都不在上面')), el('p', {}, sheet.direction)] : []),
    ...(sheet.pairs.length ? [el('h3', {}, t('凑到一起更好')), el('p', {}, sheet.pairs.map((pair) => pair.join(' + ')).join(t('、')))] : []),
  ]
}

function sheetView({ sheet, pictures, isPinned, isWriting }) {
  if (spot.hero !== sheet.id) spot = { hero: sheet.id, stage: 0, kind: KINDS[0], top: 0 }
  const page = el('div', { class: 'leaf', tabIndex: 0, onscroll: () => { spot = { ...spot, top: page.scrollTop } } })
  const steps = [...LEVELS.map((level, stage) => [stage, t('第 {count} 次', { count: stage + 1 }), levelName(level)]), [BUILDS, t('出装'), t('开局前看')]].map(([stage, name, detail]) => el('button', { onclick: () => turn({ stage, top: 0 }) }, name, el('small', {}, detail)))
  const kinds = KINDS.map((kind) => el('button', { onclick: () => turn({ kind, top: 0 }) }, tape(kind)))
  const row = el('div', { class: 'kinds' }, ...kinds)
  const turn = (next) => {
    spot = { ...spot, ...next }
    row.hidden = spot.stage === BUILDS
    steps.forEach((button, stage) => button.setAttribute('aria-pressed', String(stage === spot.stage)))
    kinds.forEach((button, index) => button.setAttribute('aria-pressed', String(KINDS[index] === spot.kind)))
    page.replaceChildren(...leaf(sheet, pictures))
    page.scrollTop = spot.top
  }
  // 理由写好、钉上去时会重画，回到刚才读到的地方
  const { top } = spot
  turn({})
  requestAnimationFrame(() => { page.scrollTop = top })
  return [sheet.isOld && el('div', { class: 'strip' }, t('没拿到新数据，先用 {date}的这份。', { date: dayName(sheet.date) })),
    el('div', { class: 'switches' }, el('div', { class: 'segments' }, ...steps), row), page,
    el('div', { class: 'origin' }, origin(sheet.date), isWriting && el('span', { class: 'writing' }, el('span', { class: 'spin' }), t('正在写理由')), el('button', { class: 'soft', onclick: () => send('crib:pin', !isPinned) }, isPinned ? t('取下来') : t('钉在桌面上')))].filter(Boolean)
}

/** 小抄这一页：标题、副标题、标题栏上的按钮，然后是正文 */
export function cribPanel(crib) {
  const { hero, sheet, trouble, isBusy } = crib
  const others = hero ? [iconButton('person', t('换个英雄'), () => send('crib:open', null))] : []
  const waiting = [el('div', { class: 'nothing', role: 'status' }, el('span', { class: 'spin' }), el('p', {}, t('正在翻…')))]
  const body = trouble ? troubleView(crib) : isBusy ? waiting : sheet ? sheetView(crib) : pickView(crib)
  const name = sheet?.name ?? hero?.name
  return [name || t('海克斯小抄'), name ? [t('海克斯小抄'), sheet?.title].filter(Boolean).join(' · ') : t('海克斯大乱斗'), others, ...body]
}
