import { el, icon } from './icons.js'

const { send } = window.desk

/** 发送前的预览：看清楚要发什么，不想发就去掉 */
export function previewCard({ peek, isBusy }) {
  if (!peek) return isBusy ? el('div', { class: 'peek waiting', role: 'status' }, el('span', { class: 'spin' }), '稍等，正在看……') : null
  const other = peek.scope === 'window' ? ['screen', '改拍整屏'] : ['window', '只拍窗口']
  return el('div', { class: 'peek' },
    el('div', { class: 'sheet' }, peek.image ? el('img', { src: peek.image, alt: `${peek.label}的预览` }) : el('pre', { tabIndex: 0 }, peek.text), el('button', { class: 'drop', onclick: () => send('peek:drop') }, '不发了')),
    el('div', { class: 'about' }, icon(peek.scope ? 'screen' : 'file'), el('span', { class: 'label' }, el('b', { title: peek.label }, peek.label), peek.note && el('small', {}, peek.note)),
      peek.scope && el('button', { class: 'soft', disabled: isBusy, onclick: () => send('peek:take', other[0]) }, other[1])),
    peek.warning && el('div', { class: 'warning' }, peek.warning))
}

/** 她想做一件有影响的事，先问你。故意不设回车键：你正打着字时弹出来，不能一按就同意了 */
export function askCard({ ask, person }) {
  if (!ask) return null
  const answer = (isAllowed) => () => send('chat:answer', { isAllowed, id: ask.id })
  const detail = el('div', { class: 'detail', tabIndex: 0 }, ask.detail)
  const more = el('small', { class: 'warning', hidden: true }, `共 ${[...ask.detail].length} 字，往下滚动看完整内容`)
  // 一屏放不下才提醒，要等画出来才量得到
  requestAnimationFrame(() => { more.hidden = detail.scrollHeight <= detail.clientHeight + 1 })
  return el('div', { class: 'ask', role: 'alertdialog', 'aria-label': `${person.name}想${ask.title}` },
    el('b', {}, icon('hand'), `${person.name}想${ask.title}`), detail, more,
    el('div', { class: 'answers' }, el('button', { class: 'soft', onclick: answer(false) }, '不用'), el('button', { class: 'primary', onclick: answer(true) }, '好，去吧')))
}
