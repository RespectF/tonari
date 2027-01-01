import { el, icon, iconButton } from './icons.js'
import { t } from './i18n.js'

const { send } = window.desk

/** 发送前的预览：看清楚要发什么，不想发就去掉 */
export function previewCard({ peek, isBusy }) {
  if (!peek) return isBusy ? el('div', { class: 'peek waiting', role: 'status' }, el('span', { class: 'spin' }), t('稍等，正在看……')) : null
  const other = peek.scope === 'window' ? ['screen', t('改拍整屏')] : ['window', t('只拍窗口')]
  return el('div', { class: 'peek' },
    el('div', { class: 'sheet' }, peek.image ? el('img', { src: peek.image, alt: t('{label}的预览', { label: peek.label }) }) : el('pre', { tabIndex: 0 }, peek.text), el('button', { class: 'drop', onclick: () => send('peek:drop') }, t('不发了'))),
    el('div', { class: 'about' }, icon(peek.scope ? 'screen' : 'file'), el('span', { class: 'label' }, el('b', { title: peek.label }, peek.label), peek.note && el('small', {}, peek.note)),
      peek.scope && el('button', { class: 'soft', disabled: isBusy, onclick: () => send('peek:take', other[0]) }, other[1])),
    peek.warning && el('div', { class: 'warning' }, peek.warning))
}

/** 后台的卡片刚换上来时先点不动，免得连点两下把没看过的也同意了 */
const SETTLE_MS = 600

/**
 * 她想做一件有影响的事，先问你。聊天时和在后台办事时都用这一张，`task` 是哪件交代的事。
 * 故意不设回车键：你正打着字时弹出来，不能一按就同意了
 */
export function askCard({ ask, person, task = null }) {
  if (!ask) return null
  const buttons = []
  const hold = (ms) => { for (const button of buttons) { button.disabled = true; setTimeout(() => { button.disabled = false }, ms) } }
  const answer = (isAllowed, isAlways = false) => () => {
    if (!task) { send('chat:answer', { isAllowed, id: ask.id, isAlways }); return }
    hold(3000)
    send('task:answer', { id: task.id, call: ask.id, isAllowed, isAlways })
  }
  buttons.push(...[el('button', { class: `soft${ask.canAlways ? ' first' : ''}`, onclick: answer(false) }, ask.no ?? t('不用')), ask.canAlways && el('button', { class: 'soft', title: t('这个工具以后不再问，在「设置 → 本事」里能改回来'), onclick: answer(true, true) }, t('以后都行')), el('button', { class: 'primary', onclick: answer(true) }, ask.yes ?? t('好，去吧'))].filter(Boolean))
  if (task) hold(SETTLE_MS)
  // 有几行的排成表，看得更清楚；写的和 `detail` 是同一份
  const detail = ask.rows ? el('dl', { class: 'detail', tabIndex: 0 }, ...ask.rows.flatMap(({ name, text, more }) => [el('dt', {}, name), el('dd', {}, text, more && el('small', {}, more))])) : el('div', { class: 'detail', tabIndex: 0 }, ask.detail)
  const more = el('small', { class: 'warning', hidden: true }, t('共 {count} 字，往下滚动看完整内容', { count: [...ask.detail].length }))
  // 一屏放不下才提醒，要等画出来才量得到
  requestAnimationFrame(() => { more.hidden = detail.scrollHeight <= detail.clientHeight + 1 })
  const title = t('{name}想{action}', { name: person.name, action: ask.title })
  return el('div', { class: 'ask', role: 'alertdialog', 'aria-label': title },
    task && el('span', { class: 'of' }, ask.from ?? t('在后台办「{title}」', { title: task.title })), el('b', {}, icon(ask.icon === 'clock' ? 'clock' : 'hand'), title), ask.to && el('span', { class: 'to' }, ask.to), detail, more,
    ask.isAgain && el('small', { class: 'warning' }, t('上次正好断在这一步，可能已经做过了。先去看一眼，没做过再让她做')),
    el('div', { class: 'answers' }, ...buttons))
}

const TASKS_SHOWN = 3
const taskStatus = ({ state, steps, activity, text }) => ({
  queued: () => t('排着队'), away: () => activity, running: () => activity ?? (steps ? t('正在想下一步…') : t('刚开始办…')), waiting: () => activity ?? t('等你点头'), failed: () => t('没办成：{reason}', { reason: text ?? '' }),
})[state]()

const taskMark = { queued: 'clock', away: 'clock', waiting: 'hand', failed: 'alert' }

function taskRow(task) {
  const isFailed = task.state === 'failed'
  return el('div', { class: `task ${task.state}` }, task.state === 'running' ? el('span', { class: 'spin' }) : icon(taskMark[task.state]), el('span', { class: 'label', title: task.title }, el('b', {}, task.title), el('small', { title: isFailed ? taskStatus(task) : '' }, taskStatus(task))),
    isFailed && el('button', { class: 'soft', onclick: () => send('task:retry', task.id) }, t('再试一次')), iconButton('close', isFailed ? t('知道了') : task.ask?.no ?? t('不办了'), () => send(isFailed ? 'task:dismiss' : 'task:stop', task.id)))
}

/** 在后台办着什么、办到哪了。只是进度变了就改那行字，免得正点着的按钮没了 */
export function renderTasks(box, tasks) {
  const key = JSON.stringify(tasks.map(({ id, state, text }) => [id, state, text]))
  if (box.dataset.key !== key) {
    const rest = tasks.length - TASKS_SHOWN
    box.replaceChildren(...tasks.slice(0, TASKS_SHOWN).map(taskRow), ...(rest > 0 ? [el('small', { class: 'rest' }, t('还有 {count} 件排在后面', { count: rest }))] : []))
    box.dataset.key = key
  }
  box.querySelectorAll('.task small').forEach((line, index) => { line.textContent = taskStatus(tasks[index]) })
}

/** 点开过的记录，重画时还开着 */
const opened = new Set()

/** 用了外面的工具、翻了做法：一行小字，点开看发了什么、收到什么 */
export function traceRow({ text, sent, got, date }) {
  const row = el('details', { class: 'trace', open: opened.has(date), ontoggle: () => { if (row.open) opened.add(date); else opened.delete(date) } }, el('summary', {}, text),
    el('dl', {}, el('dt', {}, t('发了')), el('dd', {}, sent), el('dt', {}, t('收到')), el('dd', {}, got)))
  return row
}

/** 输入框里打 `/` 时能挑的做法。`typed` 是斜杠后面的字，`now` 是选中第几个 */
export function skillChoices({ skills }, typed) {
  const wanted = typed.toLowerCase()
  return skills.filter(({ name }) => name.toLowerCase().includes(wanted))
}

export function pickerRows(choices, now, onpick) {
  return choices.map(({ name, summary }, index) => el('button', { role: 'option', 'aria-selected': index === now ? 'true' : 'false', onclick: () => onpick(name) }, el('b', {}, `/${name}`), el('small', {}, summary)))
}
