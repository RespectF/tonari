import { ToolError, spoken } from './tools.js'

const MAX_COUNT = 50

/** 你让她记着的提醒，存在本机，重启不丢；`dueAt` 是毫秒 */
export function tidyTimers(raw) {
  const list = Array.isArray(raw) ? raw : []
  return list.filter((item) => Number.isInteger(item?.id) && typeof item.text === 'string' && Number.isFinite(item.dueAt)).map(({ id, text, dueAt }) => ({ id, text, dueAt }))
}

export function addTimer(timers, text, minutes, now) {
  if (timers.length >= MAX_COUNT) throw new ToolError('提醒太多了，先取消几个')
  const timer = { id: Math.max(0, ...timers.map((item) => item.id)) + 1, text, dueAt: now + minutes * 60_000 }
  return { timer, timers: [...timers, timer].sort((a, b) => a.dueAt - b.dueAt) }
}

export function cancelTimer(timers, id) {
  if (!timers.some((item) => item.id === id)) throw new ToolError(`没有编号 ${id} 的提醒`)
  return timers.filter((item) => item.id !== id)
}

export const fireTimers = (timers, now) => ({ due: timers.filter((item) => item.dueAt <= now), timers: timers.filter((item) => item.dueAt > now) })

export function describeTimers(timers, now) {
  if (!timers.length) return '现在没有提醒'
  return timers.map((item) => `编号 ${item.id}：${spoken(Math.max(0, (item.dueAt - now) / 60_000))}后，${item.text}`).join('\n')
}
