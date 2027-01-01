import { el } from './icons.js'

/** 主进程把出错原因放在 error 里带回来 */
export async function call(name, value) {
  const { error, value: result } = await window.desk.call(name, value)
  if (error) throw new Error(error)
  return result
}

export const lead = (title, summary) => [el('h1', {}, title), summary && el('p', { class: 'lead' }, summary)].filter(Boolean)
export const group = (title, ...lines) => [title && el('h2', {}, title), el('div', { class: 'group' }, ...lines.filter(Boolean))].filter(Boolean)
export const field = (label, ...controls) => el('div', { class: 'line' }, el('span', { class: 'label' }, label), ...controls)
/** 开关和下拉框点整行都行；按钮只认自己，名字也是自己的 */
export const option = (title, detail, control) => el(control.tagName === 'BUTTON' ? 'div' : 'label', { class: 'line' }, el('span', { class: 'text' }, el('b', {}, title), detail && el('small', {}, detail)), control)
export const foot = (...words) => el('p', { class: 'foot' }, ...words)

/** 页面底下那条：左边说结果，右边放按钮 */
export function bar(...buttons) {
  const say = el('span', { class: 'say', role: 'status' })
  const tell = (text, isBad = false) => { say.textContent = text; say.classList.toggle('bad', isBad) }
  return { node: el('div', { class: 'bar' }, say, ...buttons), tell }
}

export const choice = (value, choices, onchange) => {
  const select = el('select', { onchange: () => onchange(select.value) }, ...choices.map(([name, id]) => el('option', { value: id }, name)))
  select.value = String(value)
  return select
}
