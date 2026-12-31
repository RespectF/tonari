import { joined, t } from './lang.js'

const DISCARD_AFTER = 24 * 3600
const WORKING_EXPIRES = 15 * 60
const WAITING_EXPIRES = 10 * 60
const MAX_PROJECT = 40
const STATES = ['started', 'working', 'waiting', 'done']

/** 项目名就是文件夹名，谁都能起；去掉换行、括号和看不见的字，免得混进她的提示里 */
export function plainProject(name) {
  const plain = String(name ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').split(/[\s[\]【】「」]+/).filter(Boolean).join(' ')
  return [...plain].slice(0, MAX_PROJECT).join('') || t('未命名')
}

/** 读不懂返回 null；时间是秒 */
export function parseStatus(text) {
  try {
    const raw = JSON.parse(text)
    if (typeof raw.session_id !== 'string' || !STATES.includes(raw.state) || !Number.isFinite(raw.updated_at)) return null
    return {
      id: raw.session_id, state: raw.state, project: plainProject(raw.project), updatedAt: raw.updated_at, source: raw.source ?? 'claude-code',
      turnStartedAt: Number.isFinite(raw.turn_started_at) ? raw.turn_started_at : null,
    }
  } catch {
    return null
  }
}

/** Codex 会先报「等确认」，再由它自己的自动审批放行；等几秒还没放行才当真 */
const SETTLE_SECONDS = 3
export const settled = (status, nowSeconds) => (status.state === 'waiting' && status.source === 'codex' && nowSeconds - status.updatedAt < SETTLE_SECONDS ? { ...status, state: 'working' } : status)

export const isStale = (status, nowSeconds) => nowSeconds - status.updatedAt >= DISCARD_AFTER

/** 按 Esc 打断、点了批准都不会触发 hook，久未更新的状态视为已过去 */
export function summarize(statuses, nowSeconds) {
  const fresh = (state, limit) => statuses.filter((item) => item.state === state && nowSeconds - item.updatedAt < limit)
  return { working: fresh('working', WORKING_EXPIRES), waiting: fresh('waiting', WAITING_EXPIRES) }
}

function names(items) {
  const unique = [...new Set(items.map((item) => item.project))]
  const [first, second] = unique
  const shown = second ? t('「{first}」「{second}」', { first, second }) : t('「{name}」', { name: first })
  return unique.length > 2 ? t('{names}等 {count} 个项目', { names: shown, count: unique.length }) : shown
}

/** 谁在等你、谁在干活；都没有就是 null */
export function workNews(summary) {
  const parts = [summary.waiting.length ? t('{names}在等你', { names: names(summary.waiting) }) : null, summary.working.length ? t('{names}在干活', { names: names(summary.working) }) : null].filter(Boolean)
  return parts.length ? joined(parts) : null
}

/** 比较前后两次状态，得出值得说的变化；首次读取只记录，不播报旧事 */
export function trackWork(previous, statuses) {
  const next = Object.fromEntries(statuses.map((item) => [item.id, item.state]))
  if (previous === null) return { states: next, events: [] }
  const events = statuses.flatMap((item) => {
    const old = previous[item.id]
    if (old === item.state) return []
    if (item.state === 'waiting') return [{ kind: 'needsYou', project: item.project }]
    if (item.state === 'done' && (old === 'working' || old === 'waiting')) {
      return [{ kind: 'finished', project: item.project, seconds: item.turnStartedAt === null ? 0 : Math.max(0, item.updatedAt - item.turnStartedAt) }]
    }
    return []
  })
  return { states: next, events }
}

export function heardFrom(statuses, nowSeconds) {
  const latest = statuses.reduce((best, item) => (!best || item.updatedAt > best.updatedAt ? item : best), null)
  if (!latest) return null
  const ago = nowSeconds - latest.updatedAt
  const when = ago < 60 ? t('刚刚') : ago < 3600 ? t('{count} 分钟前', { count: Math.floor(ago / 60) }) : t('{count} 小时前', { count: Math.floor(ago / 3600) })
  return t('{when}收到「{project}」的消息', { when, project: latest.project })
}
