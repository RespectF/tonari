import { askCard, pickerRows, previewCard, renderTasks, skillChoices, traceRow } from './chat-parts.js'
import { acceptDrops } from './drop.js'
import { cribCard, cribPanel } from './crib.js'
import { avatar, el, icon, iconButton } from './icons.js'
import { momentLabel } from '../core/days.js'
import { shownText } from '../core/label.js'
import { msg, onLanguage, t } from './i18n.js'

const root = document.getElementById('root')
const { send, on } = window.desk
const LINK = /https?:\/\/[^\s<>"'，。！？；：、（）【】《》“”‘’]+/g
const IDEAS = [msg('陪我闲聊两句'), msg('今天有点累')]
const HALF_HOUR = 1_800_000

let view = { mode: 'hidden' }
let shown = 'hidden'
let page = 0
let entered = ''
/** 按角色留着没发出去的话，关窗再开还在 */
const drafts = new Map()

/** 网址可以点，其余是纯文本 */
function linked(text) {
  const parts = []
  let last = 0
  for (const match of text.matchAll(LINK)) {
    parts.push(text.slice(last, match.index), el('a', { title: match[0], onclick: () => send('link:open', match[0]) }, match[0]))
    last = match.index + match[0].length
  }
  return [...parts, text.slice(last)].filter((part) => part !== '')
}

function report(mode, node) {
  const { width, height } = node.getBoundingClientRect()
  send('bubble:measured', { mode, width, height })
}

// —— 说话的小气泡 ——

function renderSpeech() {
  const close = iconButton('close', t('关掉'), (event) => { event.stopPropagation(); send('bubble:close') })
  const card = el('div', { class: 'card glass', role: 'button', onclick: () => send('bubble:tap') }, view.text, (view.opensDiary || view.goes) && el('span', { class: 'hint' }, view.goes ? `${t('点一下就去办')} ›` : t('翻开日记 ›')), close, el('span', { class: 'tail' }))
  const speech = el('div', { class: 'speech', onpointerenter: () => send('bubble:hold', true), onpointerleave: () => send('bubble:hold', false) }, card)
  root.replaceChildren(speech)
  report('speech', speech)
}

// —— 聊天 ——

const header = (subtitle, ...buttons) => el('header', {}, avatar(view.person, 34), el('div', { class: 'who' }, el('b', {}, view.mode === 'diary' ? t('{name}的日记', { name: view.person.name }) : view.person.name), el('small', {}, subtitle)), ...buttons)

function messageRow(message) {
  if (Number.isInteger(message.crib)) return cribCard(message)
  if (message.isNote) return message.got === undefined ? el('div', { class: 'note' }, message.text) : traceRow(message)
  const row = el('div', { class: `row ${message.role}` }, el('div', { class: 'words' }, ...linked(shownText(message.text))))
  if (message.role === 'pet' && message.date) {
    const copy = iconButton('copy', t('复制这句'), () => { send('text:copy', message.text); copy.replaceChildren(icon('check')); setTimeout(() => copy.replaceChildren(icon('copy')), 1200) })
    row.append(copy)
  }
  return row
}

function conversation() {
  const rows = view.messages.flatMap((message, index) => {
    const isLater = index === 0 || message.date - view.messages[index - 1].date > HALF_HOUR
    return [isLater && el('div', { class: 'time' }, momentLabel(message.date)), messageRow(message)].filter(Boolean)
  })
  if (view.isReplying) rows.push(view.draft ? messageRow({ role: 'pet', text: view.draft }) : el('div', { class: 'row pet' }, el('div', { class: 'words dots', 'aria-label': t('正在想') }, el('i'), el('i'), el('i'))))
  if (view.notice) {
    rows.push(el('div', { class: 'notice', role: 'alert' }, view.notice.text, iconButton('close', t('知道了'), () => send('chat:dismiss')),
      el('div', {}, view.notice.canRetry && el('button', { class: 'primary', onclick: () => send('chat:retry') }, t('再试一次')), el('button', { class: 'soft', onclick: () => send('settings:open') }, t('打开设置')))))
  }
  return rows
}

function welcome() {
  // 放着附件时不给现成的话，免得一点就把文件也带出去
  const ideas = view.peek || view.isBusy ? [] : [...IDEAS.map((idea) => t(idea)), view.canAct ? t('25 分钟后叫我歇会儿') : t('讲个冷笑话')]
  return [el('div', { class: 'welcome' }, avatar(view.person, 76), el('p', {}, t('想到什么说什么，吐槽也行。')), ...ideas.map((idea) => el('button', { class: 'soft', onclick: () => send('chat:send', idea) }, idea)), el('small', {}, t('右键点她可以换人、换衣服')))]
}

/** 带着附件时可以不写字 */
const canSend = (input) => !view.isReplying && !view.isBusy && (input.value.trim() !== '' || Boolean(view.peek))

function submit() {
  const input = document.getElementById('input')
  if (!canSend(input)) return
  send('chat:send', input.value)
  input.value = ''
  drafts.delete(view.person.id)
  resize(input)
  renderPicker()
}

// —— 打 / 点名用哪个做法 ——

let [choices, chosen] = [[], 0]
const typedSlash = () => /^\/(\S*)$/.exec(document.getElementById('input').value)

function pickSkill(name) {
  const input = document.getElementById('input')
  input.value = `/${name} `
  drafts.set(view.person.id, input.value)
  resize(input)
  renderPicker()
  input.focus()
}

function renderPicker(next = 0) {
  const [, typed] = typedSlash() ?? []
  choices = typed === undefined || !view.canAct ? [] : skillChoices(view, typed)
  chosen = choices.length ? (next + choices.length) % choices.length : 0
  const isNone = typed === '' && view.canAct && !view.skills.length
  const picker = document.getElementById('picker')
  picker.replaceChildren(...(isNone ? [el('button', { onclick: () => send('settings:open') }, el('b', {}, t('还没教过她做法')), el('small', {}, t('去「设置 → 本事」里教')))] : pickerRows(choices, chosen, pickSkill)))
  picker.children[chosen]?.scrollIntoView({ block: 'nearest' })
}

/** 挑做法时的按键；用掉了返回 true */
function pickerKey({ key }) {
  if (!choices.length) return false
  if (key === 'ArrowDown') renderPicker(chosen + 1)
  else if (key === 'ArrowUp') renderPicker(chosen - 1)
  else if (key === 'Enter' || key === 'Tab') pickSkill(choices[chosen].name)
  else return false
  return true
}

function resize(input) {
  input.style.height = '24px'
  input.style.height = `${Math.min(96, input.scrollHeight)}px`
  const button = document.getElementById('go')
  if (!view.isReplying) button.disabled = !canSend(input)
}

function buildChat() {
  const input = el('textarea', { id: 'input', rows: 1, maxLength: 8000, 'aria-label': t('输入消息'), oninput: () => { drafts.set(view.person.id, input.value); resize(input); renderPicker() } })
  input.value = drafts.get(view.person.id) ?? ''
  input.addEventListener('keydown', (event) => {
    if (!event.isComposing && !event.shiftKey && pickerKey(event)) { event.preventDefault(); return }
    // 输入法选字时的回车不算发送
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    submit()
  })
  const panel = el('section', { class: 'panel glass entering', id: 'chat', 'data-drop': t('松手，我看看') }, el('div', { id: 'top' }), el('div', { id: 'messages', 'aria-live': 'polite' }), el('footer', {}, el('div', { id: 'tasks', role: 'status' }), el('div', { id: 'extra' }), el('div', { id: 'picker', role: 'listbox' }), el('div', { class: 'box' }, iconButton('clip', t('选一个文件给她看'), () => send('file:choose'), { id: 'clip' }), input, el('button', { class: 'primary', id: 'go', onclick: () => (view.isReplying ? send('chat:stop') : submit()) }))))
  root.replaceChildren(panel)
  acceptDrops(panel)
}

let extra = ''

/** 输入框上面那块：要你点头的卡片、等着发的附件。没变就不重画，免得正点着的按钮没了 */
function renderExtra(isNew) {
  const { ask, peek, isBusy, person } = view
  // 后台的一次只放一张，点完再出下一张
  const task = view.tasks.find((item) => item.ask)
  const key = JSON.stringify([ask?.id, task?.ask.id, peek?.label, peek?.scope, peek?.image?.length, peek?.text, isBusy])
  if (key === extra && !isNew) return
  extra = key
  document.getElementById('extra').replaceChildren(...[askCard(view), task && askCard({ ask: task.ask, person, task }), previewCard(view)].filter(Boolean))
}

function renderChat() {
  const key = `chat:${view.person.id}`
  const isNew = entered !== key
  if (isNew) buildChat()
  entered = key
  document.getElementById('top').replaceChildren(header(view.status, iconButton('eye', view.isPlaying ? t('对局里不看屏幕') : t('看一眼我正在用的窗口'), () => send('peek:take', 'window'), { disabled: view.isPlaying || view.isReplying || view.isBusy }), iconButton('book', t('看她的日记'), () => send('diary:open')), iconButton('more', t('更多'), () => send('chat:more')), iconButton('close', t('收起'), () => send('bubble:close'))))
  renderTasks(document.getElementById('tasks'), view.tasks)
  renderExtra(isNew)
  if (isNew) renderPicker()
  const list = document.getElementById('messages')
  const isAtEnd = isNew || list.scrollHeight - list.scrollTop - list.clientHeight < 60 || view.messages.at(-1)?.role === 'user'
  const isEmpty = !view.messages.length && !view.isReplying && !view.notice
  // 正选着字时不重画，免得选区丢掉
  if (isNew || getSelection().isCollapsed || !list.contains(getSelection().anchorNode)) list.replaceChildren(...(isEmpty ? welcome() : conversation()))
  if (isAtEnd) list.scrollTop = list.scrollHeight
  const [input, go] = [document.getElementById('input'), document.getElementById('go')]
  input.placeholder = view.peek ? t('想问什么？不写就直接看') : t('跟{name}说点什么', { name: view.person.name })
  document.getElementById('clip').disabled = view.isReplying || view.isBusy
  go.replaceChildren(icon(view.isReplying ? 'stop' : 'send'))
  go.title = view.isReplying ? t('打断她') : t('发送')
  go.setAttribute('aria-label', go.title)
  go.disabled = !view.isReplying && !canSend(input)
  if (isNew && !view.isQuiet) requestAnimationFrame(() => input.focus())
}

// —— 海克斯小抄 ——

/** 没变就不重画，免得正打着的英雄名丢了 */
function renderCrib() {
  const key = `crib:${JSON.stringify([view.person.id, view.crib])}`
  if (entered === key) return
  const isNew = !entered.startsWith('crib:')
  entered = key
  const [title, detail, buttons, ...body] = cribPanel(view.crib)
  root.replaceChildren(el('section', { class: `panel glass${isNew ? ' entering' : ''}`, id: 'crib' },
    el('header', {}, avatar(view.person, 34), el('div', { class: 'who' }, el('b', {}, title), el('small', {}, detail)), ...buttons, iconButton('chat', t('去聊天'), () => send('chat:open')), iconButton('close', t('收起'), () => send('bubble:close'))), ...body))
}

// —— 日记 ——

function renderDiary() {
  const { entries } = view
  const key = `diary:${view.person.id}`
  if (entered !== key) page = Math.max(0, entries.length - 1)
  const isNew = entered !== key
  entered = key
  page = Math.min(page, Math.max(0, entries.length - 1))
  const entry = entries[page]
  const turn = (step) => { page = Math.max(0, Math.min(entries.length - 1, page + step)); renderDiary() }
  root.replaceChildren(el('section', { class: `panel glass${isNew ? ' entering' : ''}` },
    header(entries.length ? t('写了 {count} 篇', { count: entries.length }) : t('还没开始写'), iconButton('folder', t('打开日记文件夹'), () => send('diary:folder')), iconButton('chat', t('去聊天'), () => send('chat:open')), iconButton('close', t('收起'), () => send('bubble:close'))),
    el('div', { class: 'diary' },
      el('article', { class: 'page', tabIndex: 0 }, ...(entry ? [el('h2', {}, entry.title), el('p', {}, entry.text)] : [el('p', {}, t('本子还是空的。每晚 22 点写今天的，那会儿电脑关着的话，下次开机补上。'))])),
      el('div', { class: 'pager' }, iconButton('left', t('前一篇'), () => turn(-1), { disabled: page <= 0 }), entries.length ? `${page + 1} / ${entries.length}` : '—', iconButton('right', t('后一篇'), () => turn(1), { disabled: page >= entries.length - 1 })))))
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' || (event.ctrlKey && event.key.toLowerCase() === 'w')) send('bubble:close')
  if (view.mode !== 'diary' || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
  page = Math.max(0, Math.min(view.entries.length - 1, page + (event.key === 'ArrowLeft' ? -1 : 1)))
  renderDiary()
})

on('bubble:anchor', ({ side, tail }) => {
  const speech = document.querySelector('.speech')
  if (!speech) return
  speech.className = `speech ${side}`
  const half = speech.getBoundingClientRect().width / 2 - 40
  speech.querySelector('.tail').style.left = `calc(50% - 8px + ${Math.max(-half, Math.min(half, tail))}px)`
})

function render(next) {
  const isSameSpeech = next.mode === 'speech' && shown === `speech:${next.text}`
  view = next
  document.documentElement.style.setProperty('--accent', next.person.accent)
  if (next.mode === 'hidden') { entered = shown = ''; return }
  if (isSameSpeech) return
  shown = next.mode === 'speech' ? `speech:${next.text}` : next.mode
  if (next.mode === 'speech') { entered = ''; renderSpeech(); return }
  ;({ chat: renderChat, crib: renderCrib, diary: renderDiary })[next.mode]()
  report(next.mode, root.firstElementChild)
}
on('bubble:view', render)
// 换了语言，已经画好的也重画一遍
onLanguage(() => { if (view.person) { entered = shown = ''; render(view) } })
send('bubble:ready')
