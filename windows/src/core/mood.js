export const SLEEP_AFTER_SECONDS = 300

/** 优先级：你正在和她互动 > 需要你处理 > 赌气 > 后台在干活 > 睡觉或发呆。 */
export function resolveMood(input) {
  const grudge = { angry: 'angry', softening: 'sulking' }[input.temper] ?? null
  if (input.temper === 'dizzy') return 'dizzy'
  if (input.isDragged) return 'dragged'
  if (input.isPetted) return 'petted'
  if (input.isTalking) return grudge ?? 'talking'
  if (input.isThinking) return 'thinking'
  if (input.someoneWaiting) return 'waiting'
  if (grudge) return grudge
  if (input.isCelebrating) return 'celebrating'
  if (input.isCaring) return 'caring'
  if (input.isWriting) return 'writing'
  if (input.someoneWorking) return 'working'
  return (input.idleSeconds ?? 0) >= SLEEP_AFTER_SECONDS ? 'sleeping' : 'idle'
}
