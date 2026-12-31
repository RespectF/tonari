import { el, icon } from './icons.js'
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

/** 她想做一件有影响的事，先问你。故意不设回车键：你正打着字时弹出来，不能一按就同意了 */
export function askCard({ ask, person }) {
  if (!ask) return null
  const answer = (isAllowed, isAlways = false) => () => send('chat:answer', { isAllowed, id: ask.id, isAlways })
  const detail = el('div', { class: 'detail', tabIndex: 0 }, ask.detail)
  const more = el('small', { class: 'warning', hidden: true }, t('共 {count} 字，往下滚动看完整内容', { count: [...ask.detail].length }))
  // 一屏放不下才提醒，要等画出来才量得到
  requestAnimationFrame(() => { more.hidden = detail.scrollHeight <= detail.clientHeight + 1 })
  const title = t('{name}想{action}', { name: person.name, action: ask.title })
  return el('div', { class: 'ask', role: 'alertdialog', 'aria-label': title },
    el('b', {}, icon('hand'), title), ask.to && el('span', { class: 'to' }, ask.to), detail, more,
    el('div', { class: 'answers' }, el('button', { class: `soft${ask.canAlways ? ' first' : ''}`, onclick: answer(false) }, t('不用')), ask.canAlways && el('button', { class: 'soft', title: t('这个工具以后不再问，在「设置 → 本事」里能改回来'), onclick: answer(true, true) }, t('以后都行')), el('button', { class: 'primary', onclick: answer(true) }, t('好，去吧'))))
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
