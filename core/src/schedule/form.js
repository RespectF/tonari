import { t } from '../words.js'
import { nextAfter, tidyWhen, tooFar } from './when.js'

const [MAX_TITLE, MAX_BRIEF] = [40, 1000]
const list = (value) => String(value ?? '').split(/[,，、;；\s]+/).filter(Boolean)
const clean = (value) => (typeof value === 'string' ? value.trim() : '')

/** 她在聊天里填的，变成和设置里那张表一样的写法 */
export const formFrom = (args) => ({
  kind: args?.kind, title: args?.title, brief: args?.brief, uses: list(args?.uses),
  when: { repeat: args?.repeat, days: list(args?.days).map(Number), date: clean(args?.date), day: clean(args?.date), time: args?.time },
})

/** 收拾好、查一遍；不对就抛错说清楚。`known` 是能挑的工具 */
export function tidyForm(form, { known, now }) {
  const [title, brief] = [clean(form?.title).split(/\s+/).join(' '), clean(form?.brief)]
  if (!['task', 'remind'].includes(form?.kind)) throw new Error('kind 要填 remind 或 task')
  if (!title) throw new Error(t('还没起名字'))
  if (!brief) throw new Error(form.kind === 'task' ? t('还没写要办什么') : t('还没写到点要说什么'))
  if ([...title].length > MAX_TITLE) throw new Error(t('名字太长了，最多 {count} 字', { count: MAX_TITLE }))
  if ([...brief].length > MAX_BRIEF) throw new Error(t('内容太长了，最多 {count} 字', { count: MAX_BRIEF }))
  const when = tidyWhen(form.when)
  if (nextAfter(when, now) === null) throw new Error(tooFar(when, now))
  if (form.kind === 'remind') return { kind: 'remind', title, brief, when, uses: [], canNote: false, place: null }
  const uses = [...new Set(Array.isArray(form.uses) ? form.uses : [])]
  const strange = uses.filter((name) => !known.includes(name))
  if (strange.length) throw new Error(`没有「${strange.join('、')}」这样工具，uses 只能填：${known.join('、')}`)
  return { kind: 'task', title, brief, when, uses, canNote: form.canNote === true && uses.includes('add_note'), place: null }
}
