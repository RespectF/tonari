import { el, icon } from './icons.js'
import './i18n.js'

const root = document.getElementById('root')
const { send, on } = window.desk

let spot = null
/** 展开着的子菜单，和它从哪一项展开 */
let opened = null

const buttons = (menu) => [...menu.querySelectorAll('button')]
const closeSub = () => { opened?.menu.classList.remove('open'); opened?.button.setAttribute('aria-expanded', 'false'); opened = null }

function mark(menu, button) {
  buttons(menu).forEach((other) => other.classList.toggle('now', other === button))
  button?.focus()
}

/** 子菜单对着那一项展开，太长就往上挪，不出窗口 */
function openSub(button, menu) {
  if (opened?.menu === menu) return
  closeSub()
  opened = { menu, button }
  button.setAttribute('aria-expanded', 'true')
  menu.classList.add('open')
  const [main, own] = [button.parentElement, menu.offsetHeight]
  const wanted = main.offsetTop + button.offsetTop - 5
  const lowest = document.documentElement.clientHeight - spot.margin - own
  menu.style.top = `${Math.max(spot.margin, Math.min(wanted, lowest))}px`
}

function row(item, menu, subs) {
  if (item.type === 'separator') return el('hr')
  const sub = item.items && panel(item.items, 'sub', subs)
  const lead = item.type === 'normal' ? item.glyph && icon(item.glyph) : item.isOn && icon('check')
  const role = { radio: 'menuitemradio', checkbox: 'menuitemcheckbox' }[item.type] ?? 'menuitem'
  const button = el('button', { role, onclick: () => { if (sub) openSub(button, sub); else send('menu:pick', item.path) } }, lead || el('span', { class: 'blank' }), el('span', { class: 'text' }, item.label), sub && icon('right'))
  if (role !== 'menuitem') button.setAttribute('aria-checked', String(item.isOn))
  if (sub) { button.lastChild.classList.add('more'); button.setAttribute('aria-haspopup', 'menu'); button.sub = sub }
  button.addEventListener('pointerenter', () => {
    mark(menu(), button)
    if (sub) openSub(button, sub); else if (!menu().classList.contains('sub')) closeSub()
  })
  return button
}

function panel(items, kind, subs) {
  const menu = el('div', { class: `menu glass ${kind}`, role: 'menu', tabIndex: -1 }, ...items.map((item) => row(item, () => menu, subs)))
  if (kind === 'sub') subs.push(menu)
  return menu
}

function show({ items, accent }) {
  document.documentElement.style.setProperty('--accent', accent)
  Object.assign(root, { className: 'measuring' })
  opened = null
  const subs = []
  const main = panel(items, 'main', subs)
  root.replaceChildren(main, ...subs)
  const most = (key) => Math.max(0, ...subs.map((menu) => menu[key]))
  send('menu:measured', { main: { width: main.offsetWidth, height: main.offsetHeight }, sub: { width: most('offsetWidth'), height: most('offsetHeight') } })
}

function place({ side, left, top, height, margin }) {
  const [main, ...subs] = root.children
  if (!main) return
  spot = { margin }
  Object.assign(main.style, { left: `${left}px`, top: `${top}px` })
  for (const menu of subs) Object.assign(menu.style, { maxHeight: `${height}px`, ...(side === 'right' ? { left: `${left + main.offsetWidth - 5}px` } : { right: `calc(100% - ${left + 5}px)` }) })
  root.className = 'placed'
  main.focus()
  send('menu:placed')
}

// —— 键盘 ——

function move(by) {
  const menu = opened?.menu.contains(document.activeElement) ? opened.menu : root.firstElementChild
  const all = buttons(menu)
  const at = all.findIndex((button) => button.classList.contains('now'))
  mark(menu, all[(at + by + all.length) % all.length] ?? all[0])
}

window.addEventListener('keydown', ({ key }) => {
  const now = document.activeElement
  if (key === 'Escape') send('menu:close')
  else if (key === 'ArrowDown') move(1)
  else if (key === 'ArrowUp') move(-1)
  else if (key === 'ArrowRight' && now?.sub) { openSub(now, now.sub); mark(now.sub, buttons(now.sub)[0]) } else if (key === 'ArrowLeft' && opened) { const { button } = opened; closeSub(); button.focus() }
})
// 菜单外面那圈透明的地方也算外面
window.addEventListener('pointerdown', (event) => { if (!event.target.closest('.menu')) send('menu:close') })
window.addEventListener('contextmenu', (event) => event.preventDefault())

on('menu:show', show)
on('menu:placed', place)
on('menu:hide', () => { root.replaceChildren(); opened = null })
send('menu:ready')
