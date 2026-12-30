/** 纯本地计时，不调模型。离开 5 分钟以上算休息过。 */
const REST_SECONDS = 300
export const RESTED = Object.freeze({ activeSince: null, lastLateNight: null, lastSeen: null })
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()

export function advanceReminders(state, { now, idleSeconds, breakMinutes }) {
  if (idleSeconds >= REST_SECONDS) return { state: { ...state, activeSince: null, lastSeen: now }, reminder: null }
  // 合盖睡眠期间不会计时，醒来发现隔了很久，也算休息过
  const hasSlept = state.lastSeen !== null && now - state.lastSeen >= REST_SECONDS * 1000
  const since = hasSlept ? now : (state.activeSince ?? now)
  if (breakMinutes > 0 && now - since >= breakMinutes * 60_000) {
    return { state: { ...state, activeSince: now, lastSeen: now }, reminder: { kind: 'break', minutes: breakMinutes } }
  }
  const isLate = new Date(now).getHours() < 5
  if (isLate && !(state.lastLateNight !== null && sameDay(state.lastLateNight, now))) {
    return { state: { activeSince: since, lastLateNight: now, lastSeen: now }, reminder: { kind: 'late' } }
  }
  return { state: { ...state, activeSince: since, lastSeen: now }, reminder: null }
}
