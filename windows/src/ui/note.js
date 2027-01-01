import { KINDS, LEVELS } from '../core/crib.js'
import { BUILDS, buildName, buildParts, dayName, itemIcon, levelName, tape } from './crib-parts.js'
import { el, iconButton } from './icons.js'
import { onLanguage, t } from './i18n.js'

const root = document.getElementById('root')
const { send, on } = window.desk
/** 便签上地方小，绕开的只写最该绕开的几个 */
const MOST_BAD = 4

let view = null
let spot = { hero: null, stage: 0, isFolded: false }
/** 拖着的时候不重画，不然标题栏换掉了，松手就没人知道 */
let isDragging = false

function change(next) { spot = { ...spot, ...next }; render() }

function drop() {
  if (!isDragging) return
  isDragging = false
  send('note:up')
  if (view) render()
}

/** 按住标题拖着走；松手的地方由主进程记 */
function drag(event) {
  if (event.button !== 0 || event.target.closest('button')) return
  const head = event.currentTarget
  head.setPointerCapture(event.pointerId)
  isDragging = true
  head.addEventListener('lostpointercapture', drop, { once: true })
  send('note:down')
}
// 游戏抢走画面时，松手的消息可能到不了：再碰到鼠标、没按着键，就当已经松手
window.addEventListener('pointermove', (event) => { if (event.buttons === 0) drop() })
// 她的菜单开着时点到这里，也该收起来
window.addEventListener('pointerdown', () => send('menu:close'), true)

function column(kind, tell) {
  const { good, more, bad } = view.sheet.stages[spot.stage][kind]
  const names = (rows) => rows.map((item) => el('button', { onpointerenter: () => tell(item), onpointerleave: () => tell(null), onclick: () => tell(item) }, item.name))
  return el('div', {}, tape(kind), ...(good.length ? names(good) : [el('small', {}, '—')]), more.length > 0 && el('h4', { class: 'next' }, t('其次')), ...names(more), bad.length > 0 && el('h4', {}, t('绕开')), ...bad.slice(0, MOST_BAD).map((name) => el('small', {}, name)))
}

/** 一套出装一列；核心三件按先后标上号 */
function buildColumn(build, index, tell) {
  const button = (item, order) => el('button', { onpointerenter: () => tell(item), onpointerleave: () => tell(null), onclick: () => tell(item) }, el('i', {}, order > 0 ? String(order) : ''), itemIcon(item, view.pictures), item.name)
  return el('div', {}, el('b', { class: 'name' }, buildName(index)), ...buildParts(build).flatMap(({ key, name, items }) => [el('h5', {}, name), ...items.map((item, at) => button(item, key === 'core' ? at + 1 : 0))]))
}

const table = (tell) => (spot.stage < BUILDS ? el('div', { class: 'cols' }, ...KINDS.map((kind) => column(kind, tell)))
  : view.sheet.builds.length ? el('div', { class: 'cols builds' }, ...view.sheet.builds.map((build, index) => buildColumn(build, index, tell))) : el('p', { class: 'none' }, t('这位英雄还没有足够的出装资料')))

function render() {
  if (isDragging) return
  const { sheet, accent } = view
  document.documentElement.style.setProperty('--accent', accent)
  if (spot.hero !== sheet.id) spot = { hero: sheet.id, stage: 0, isFolded: false }
  const { stage, isFolded } = spot
  const say = el('div', { id: 'say' })
  const tell = (item) => say.replaceChildren(...(item ? [el('b', {}, item.name), item.why] : stage < BUILDS && sheet.direction ? [el('b', {}, t('都不在')), sheet.direction] : [t('指着名字看为什么')]))
  tell(null)
  const steps = el('div', { class: 'steps', role: 'group', 'aria-label': t('第几次选择') }, ...LEVELS.map((level, index) => el('button', { title: t('第 {count} 次', { count: index + 1 }), 'aria-pressed': String(index === stage), onclick: () => change({ stage: index }) }, levelName(level))),
    el('button', { 'aria-pressed': String(stage === BUILDS), onclick: () => change({ stage: BUILDS }) }, t('出装')))
  const card = el('section', { id: 'note', class: `glass${isFolded ? ' folded' : ''}` },
    el('div', { class: 'head', onpointerdown: drag }, el('b', {}, sheet.name), !isFolded && steps, iconButton(isFolded ? 'plus' : 'fold', isFolded ? t('展开') : t('折起来'), () => change({ isFolded: !isFolded })), iconButton('close', t('取下来'), () => send('note:close'))),
    !isFolded && table(tell), !isFolded && say, !isFolded && el('div', { class: 'from' }, `${t('数据来自')} ARAMKit · ${dayName(sheet.date)}`))
  root.replaceChildren(card)
  const { width, height } = root.getBoundingClientRect()
  send('note:measured', { width, height })
}

on('note:view', (next) => { view = next; render() })
onLanguage(() => { if (view) render() })
send('note:ready')
