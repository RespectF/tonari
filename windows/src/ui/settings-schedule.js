import { weekdayNames } from '../core/days.js'
import { bar, call, field, foot, group, lead } from './form.js'
import { t } from './i18n.js'
import { el, icon } from './icons.js'
import { risk } from './settings-abilities.js'
import { show } from './settings.js'

const WORKDAYS = [1, 2, 3, 4, 5]
const DAY = 86_400_000
const LIST = { page: 'list' }
let view = LIST
let data = null

const page = () => document.getElementById('page')
const act = (action, more = {}) => call('schedule:do', { action, ...more })
const isHere = () => Boolean(document.querySelector('#nav [data-tab=schedule][aria-current]'))
const toggle = (isOn, label, change) => { const box = el('input', { type: 'checkbox', checked: isOn, 'aria-label': label, onchange: () => change(box.checked) }); return box }
const segments = (value, choices, change) => el('div', { class: 'segments' }, ...choices.map(([id, title]) => el('button', { 'aria-pressed': String(id === value), onclick: () => { if (id !== value) change(id) } }, title)))

async function load() { data = await call('schedule:get') }

/** 换一页，从最上面看起 */
async function go(next) {
  // 每打开一页算一份新的草稿，之前那份查到一半的城市不往这里填
  view = { ...next, draft: Symbol('draft') }
  await load()
  if (!isHere()) return
  draw()
  page().scrollTop = 0
}
const draw = () => (view.page === 'item' && data.schedule ? itemPage() : listPage())

export async function renderSchedule() { await load(); if (isHere()) draw() }
/** 点左边的「定时」总是回到清单 */
export const leaveSchedule = () => { view = LIST }
/** 到点了、办完了：清单整个重画；正填着的不动，只换「最近几次」 */
export async function scheduleChanged() {
  await load()
  if (!isHere()) return
  if (view.page === 'list') draw(); else document.getElementById('history')?.replaceWith(historyOf(view.id))
}

// —— 清单 ——

function row(item, guard) {
  const isTask = item.kind === 'task'
  return el('div', { class: `line item${item.isOn && !item.isOver ? '' : ' off'}` }, icon(isTask ? 'spark' : 'bell'),
    el('span', { class: 'text' }, el('b', {}, item.title, item.owner && el('span', { class: 'tag' }, item.owner)), el('small', { title: item.status }, `${item.timing} · ${item.status}`)),
    el('button', { class: 'soft', onclick: () => go({ page: 'item', id: item.id, form: structuredClone(item) }) }, t('管理')), !item.isOver && toggle(item.isOn, t('开着{name}', { name: item.title }), guard((isOn) => act('turn', { id: item.id, isOn }))))
}

const blank = (kind, more = {}) => ({ page: 'item', id: null, form: { kind, title: '', brief: '', when: { repeat: 'daily', time: kind === 'task' ? '09:00' : '15:00' }, uses: [], canNote: false, place: null, mode: data.schedule.asksFirst ? 'ask' : 'go', ...more } })
const starter = ({ title, detail, brief, when, uses, timing }) => el('button', { class: 'starter', onclick: () => go(blank('task', { title, brief, when, uses })) }, el('b', {}, title), el('small', {}, detail), el('i', {}, timing))

function listPage() {
  const head = lead(t('定时'), t('到点叫你一声，或者到点去办一件事。直接在聊天里跟她说也行。'))
  if (!data.schedule) {
    const open = async () => { await call('settings:update', { tools: true, tasks: true }); renderSchedule() }
    show([...head, el('div', { class: 'risk' }, icon('hand'), el('span', {}, data.canAct ? t('「在后台办交代的事」关着，定时也停了。') : t('「动手帮忙」关着，这一页的东西都停用了。')), el('button', { class: 'soft', onclick: open }, t('打开')))])
    return
  }
  const { items, starters } = data.schedule
  const say = el('p', { class: 'wrong', role: 'status', hidden: true })
  const guard = (work) => async (value) => { try { await work(value); await renderSchedule() } catch (error) { say.textContent = error.message; say.hidden = false } }
  const [tasks, reminds] = ['task', 'remind'].map((kind) => items.filter((item) => item.kind === kind))
  const section = (title, list, add, kind) => group(title, ...list.map((item) => row(item, guard)), !list.length && el('div', { class: 'line empty' }, t('还没有')), el('div', { class: 'line adds' }, el('button', { class: 'soft', onclick: () => go(blank(kind)) }, add)))
  show([...head, ...(starters.length ? [el('h2', {}, tasks.length ? t('还可以试试') : t('从这几样开始，点了还能改')), el('div', { class: 'starters' }, ...starters.map(starter))] : []),
    ...section(t('到点去办'), tasks, t('自己写一件…'), 'task'), foot(t('用的是当前模型的额度，每件一天最多一次，也算在「每天最多接几件」里。')),
    ...section(t('到点叫你'), reminds, t('加一个…'), 'remind'), foot(t('只说一句话，不用模型，不花额度。')), say,
    foot(t('电脑开着、她在桌面上才行。睡着或关机错过的，当天打开会补一次，隔天就算了。'))])
}

// —— 一件 ——

/** 改了一处，整页重画，停在原来的位置。打着的字存在 `form` 里，不会丢 */
function change(more) {
  view = { ...view, form: { ...view.form, ...more } }
  const { scrollTop } = page()
  draw()
  page().scrollTop = scrollTop
}

const tomorrow = () => { const day = new Date(Date.now() + DAY); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}` }

function dayPicker(when, set) {
  const names = weekdayNames()
  const flip = (day) => (when.days.includes(day) ? when.days.filter((one) => one !== day) : [...when.days, day].sort())
  return el('div', { class: 'days', role: 'group', 'aria-label': t('周几') }, ...names.map((name, index) => el('button', { 'aria-pressed': String(when.days.includes(index + 1)), onclick: () => set({ days: flip(index + 1) }) }, name)))
}

function datePicker(when, set) {
  const pick = el('select', { 'aria-label': t('几号'), onchange: () => set({ date: Number(pick.value) }) }, ...Array.from({ length: 31 }, (_, index) => el('option', { value: index + 1 }, t('{date} 号', { date: index + 1 }))))
  pick.value = String(when.date)
  return el('span', { class: 'text' }, pick, when.date > 28 && el('small', { class: 'aside' }, t('没有这一天的月份，放在最后一天')))
}

function whenLines({ when }) {
  const now = () => view.form.when
  const set = (more) => change({ when: { ...now(), ...more } })
  // 日期和钟点每敲一位都会报一次改了，不能整页重画，不然光标就丢了
  const typed = (more) => { view = { ...view, form: { ...view.form, when: { ...now(), ...more } } }; look() }
  const start = { daily: {}, weekly: { days: when.days ?? WORKDAYS }, monthly: { date: when.date ?? 1 }, once: { day: when.day ?? tomorrow() } }
  const once = () => { const pick = el('input', { type: 'date', value: when.day, 'aria-label': t('哪天'), onchange: () => pick.value && typed({ day: pick.value }) }); return pick }
  const more = { weekly: () => [t('周几'), dayPicker(when, set)], monthly: () => [t('几号'), datePicker(when, set)], once: () => [t('哪天'), once()] }[when.repeat]?.()
  const time = el('input', { type: 'time', value: when.time, 'aria-label': t('几点'), onchange: () => time.value && typed({ time: time.value }) })
  const next = el('span', { class: 'next', role: 'status' })
  const look = () => { const asked = now(); act('timing', { when: asked }).then((known) => { if (asked !== now()) return; next.textContent = known.next; next.classList.toggle('bad', !known.isRight) }).catch(() => {}) }
  look()
  return [field(t('重复'), segments(when.repeat, [['daily', t('每天')], ['weekly', t('每周')], ['monthly', t('每月')], ['once', t('只一次')]], (repeat) => change({ when: { repeat, time: now().time, ...start[repeat] } }))), more && field(...more), field(t('几点'), time, next)]
}

/** 查天气的是哪个城市：同名的很多，找出来给你挑 */
function cityLines({ place }) {
  const { cities } = view
  const typed = el('input', { type: 'text', maxLength: 40, value: cities?.typed ?? '', placeholder: t('城市名，例如 杭州'), 'aria-label': t('哪个城市'), onkeydown: (event) => { if (event.key === 'Enter' && !event.isComposing) find() } })
  const find = async () => {
    const mine = view
    const city = typed.value.trim()
    if (!city) return
    button.disabled = true
    let next
    try { next = { typed: city, ...await act('places', { city }) } } catch (error) { next = { typed: city, places: [], problem: error.message } }
    if (view.draft !== mine.draft || view.page !== 'item' || !isHere()) return
    view = { ...view, cities: next }
    // 全是小地方时不替你选，免得一直报着别处的天气
    change({ place: next.isSure ? next.places[0] : next.places.length ? null : place })
  }
  const button = el('button', { class: 'soft', onclick: find }, t('找一下'))
  const found = cities?.places ?? []
  const pick = found.length > 0 && (found.length > 1 || !place) && el('select', { 'aria-label': t('是哪一个'), onchange: () => change({ place: found[Number(pick.value)] ?? null }) }, !place && el('option', { value: -1 }, t('选一个…')), ...found.map(({ label }, index) => el('option', { value: index }, label)))
  if (pick) pick.value = String(found.findIndex(({ latitude, longitude }) => latitude === place?.latitude && longitude === place?.longitude))
  const trouble = cities?.problem ?? (cities && !found.length ? t('没找到这个城市，换成拼音或英文名试试') : cities && !cities.isSure ? t('这些都是同名的小地方。要找的是大城市的话，换成拼音或英文名再找') : '')
  return [el('div', { class: 'line city' }, el('span', { class: 'label' }, t('哪个城市')), el('span', { class: 'text' }, el('span', { class: 'find' }, typed, button), pick || (place && el('small', { class: 'chosen' }, icon('check'), place.label)), trouble && el('small', { class: 'wrong' }, trouble)))]
}

function toolLines(form) {
  const flip = (name) => (isOn) => change({ uses: isOn ? [...form.uses, name] : form.uses.filter((one) => one !== name) })
  const { choices } = data.schedule
  // 工具后来断开了，也列出来，免得以为没选过
  const gone = form.uses.filter((name) => !choices.some((one) => one.name === name)).map((name) => ({ name, label: name, detail: t('现在用不了，接上以后才行') }))
  return [...choices, ...gone].flatMap(({ name, label, detail, isAsking, canSkip }) => {
    const isOn = form.uses.includes(name)
    const mode = canSkip && isOn && el('select', { 'aria-label': t('{name}要不要问', { name: label }), onchange: () => change({ canNote: mode.value === 'skip' }) }, el('option', { value: 'ask' }, t('每次问我')), el('option', { value: 'skip' }, t('不用再问')))
    if (mode) mode.value = form.canNote ? 'skip' : 'ask'
    const line = el('div', { class: `line tool${isOn ? '' : ' off'}` }, el('span', { class: 'text' }, el('b', {}, label, el('span', { class: `tag ${isAsking ? 'change' : 'look'}` }, isAsking ? t('会先问你') : t('不用问'))), el('small', {}, detail)), mode, toggle(isOn, t('开着{name}', { name: label }), flip(name)))
    return name === 'get_weather' && isOn ? [line, ...cityLines(form)] : [line]
  })
}

function historyOf(id) {
  const { history = [] } = data.schedule?.items.find((item) => item.id === id) ?? {}
  return el('div', { id: 'history' }, ...group(t('最近几次'), ...(history.length ? history.map(({ day, isDone, text }) => el('div', { class: `line log${isDone ? '' : ' no'}` }, icon(isDone ? 'check' : 'alert'), el('span', { class: 'when' }, day), el('span', { class: 'text' }, text))) : [el('div', { class: 'line empty' }, t('还没到过点'))])))
}

const HINTS = {
  ask: (isRisky) => (isRisky ? t('到点冒个泡，你点一下她再办。用 Claude Code 订阅时建议选这个：官方说订阅额度是给普通个人使用的，没写自动跑算不算。') : t('到点冒个泡，你点一下她再办。')),
  go: (isRisky) => (isRisky ? t('你不在也照常办，结果留着等你回来。用 Claude Code 订阅的话，风险自己掂量：官方没写自动跑算不算个人使用。') : t('你不在也照常办，结果留着等你回来。')),
}

function itemPage() {
  const { form, id } = view
  const isTask = form.kind === 'task'
  const { asksFirst } = data.schedule
  const leave = () => go(LIST)
  const save = el('button', { class: 'primary', onclick: async () => { save.disabled = true; try { await act('save', { id, form: view.form }); await leave() } catch (error) { tell(error.message, true); check() } } }, id ? t('保存') : t('定下'))
  const { node, tell } = bar(el('button', { class: 'soft', onclick: leave }, t('算了')), save)
  const check = () => { save.disabled = !view.form.title.trim() || !view.form.brief.trim() }
  // 打字时只记下来，不重画
  const typing = (key, input) => { input.addEventListener('input', () => { view = { ...view, form: { ...view.form, [key]: input.value } }; check() }); return input }
  const name = typing('title', el('input', { type: 'text', value: form.title, maxLength: 40, placeholder: isTask ? t('例如：早报') : t('例如：起来走走') }))
  const brief = typing('brief', el('textarea', { rows: isTask ? 3 : 2, maxLength: 1000, placeholder: isTask ? t('要办成什么样。到时候她看不到你们的聊天，写清楚些') : t('到点她要说的话') }))
  brief.value = form.brief
  check()
  const once = (work) => async () => { try { await work() } catch (error) { tell(error.message, true) } }
  const runNow = el('button', { class: 'soft', onclick: once(async () => { const { isAsking } = await act('run', { id }); tell(isAsking ? t('这件原来归别的角色，在聊天里点个头就办') : t('去办了，办好会告诉你')) }) }, t('现在办一次'))
  const drop = el('button', { class: 'soft danger', onclick: once(async () => { if (confirm(t('不要「{name}」了？', { name: form.title }))) { await act('remove', { id }); await leave() } }) }, t('不要了'))
  show([el('button', { class: 'back', onclick: leave }, icon('left'), t('定时')), ...lead(form.title || (isTask ? t('自己写一件') : t('加一个')), isTask ? t('到点她去办，办好了告诉你。') : t('到点她冒个泡说一句，不用模型。')),
    form.owner && risk(t('这件归{name}。她不在桌面上的时候，到点会先问你要不要交给现在这位。', { name: form.owner })),
    ...group(null, field(t('叫它'), name), field(isTask ? t('办什么') : t('说什么'), brief)), ...group(t('什么时候'), ...whenLines(form)),
    ...(isTask ? [...group(t('到点以后'), el('div', { class: 'line' }, segments(form.mode, [['ask', t('先问我一声')], ['go', t('直接去办')]], (mode) => change({ mode })))), foot(HINTS[form.mode](asksFirst)),
      ...group(t('她到时候能用什么'), ...toolLines(form)), foot(t('没打开的，她到时候用不了。外接的工具在「本事」里接好后也会列在这里。'))] : []),
    ...(id ? [historyOf(id), foot(isTask && runNow, ' ', drop)] : [])].filter(Boolean), node)
}
