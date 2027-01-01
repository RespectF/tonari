import { call, foot, group } from './form.js'
import { language, t } from './i18n.js'
import { el } from './icons.js'

const LOCALES = { 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', en: 'en-US', ja: 'ja-JP' }
/** 12.3万、1.2M */
const short = (count) => new Intl.NumberFormat(LOCALES[language()], { notation: 'compact', maximumFractionDigits: 1 }).format(count)
const exact = (count) => count.toLocaleString(LOCALES[language()])

const stat = (title, { input, output }) => el('div', { class: 'stat', title: `${t('输入')} ${exact(input)} · ${t('输出')} ${exact(output)}` },
  el('small', {}, title), el('b', {}, short(input + output)), el('small', {}, t('输入 {input} · 输出 {output}', { input: short(input), output: short(output) })))
const modelLine = ({ service, model, input, output, calls }) => el('div', { class: 'line' },
  el('span', { class: 'text' }, el('b', {}, model), el('small', {}, t('{service} · {count} 次请求', { service, count: exact(calls) }))), el('span', { class: 'amount' }, short(input + output)))

let drawn = null
async function redraw() {
  const { today, week, month, models } = await call('usage:get')
  if (!drawn?.isConnected) return
  const notes = [month.cached > 0 && t('本月输入命中缓存 {count}', { count: short(month.cached) }), month.missed > 0 && t('{count} 次请求没拿到用量', { count: exact(month.missed) }), t('以服务商账单为准')].filter(Boolean)
  drawn.replaceChildren(
    ...group(t('Token 用量'), el('div', { class: 'stats' }, stat(t('今天'), today), stat(t('近 7 天'), week), stat(t('本月'), month)), ...(models.length > 1 ? models.map(modelLine) : [])),
    foot(notes.join(' · ')))
}

/** 「角色和模型」里的用量，只在用自己的 API 时出现。聊着聊着数字会自己变 */
export function usageGroup() {
  drawn = el('div', { class: 'usage' })
  requestAnimationFrame(redraw)
  return [drawn]
}

window.desk.on('usage:changed', redraw)
