/** 每个状态在每个时刻用哪张立绘；和 Mac 版的 PoseBook 一致。 */
export const TICKS_PER_SECOND = 8
export const POSES = ['stand', 'blink', 'talk', 'think', 'type', 'type-pause', 'wave', 'cheer', 'sleep', 'shy', 'lifted', 'tea', 'dizzy', 'angry', 'sulk', 'write']
export const PEEKS = ['peek', 'peek-blink', 'peek-sleep', 'peek-work']
const BLINK_EVERY = 34

/** 每套衣服只画了八个动作，其余的用同一套里相近的 */
export const OUTFIT_SUBSTITUTES = { blink: 'stand', talk: 'stand', 'type-pause': 'type', write: 'type', wave: 'cheer', lifted: 'cheer', tea: 'talk', sulk: 'angry', dizzy: 'blink' }

const FIXED = {
  waiting: 'wave', thinking: 'think', celebrating: 'cheer', sleeping: 'sleep', petted: 'shy', dragged: 'lifted',
  caring: 'tea', dizzy: 'dizzy', angry: 'angry', sulking: 'sulk', writing: 'write',
}

const isBlinking = (tick) => tick % BLINK_EVERY === BLINK_EVERY - 1

export function standingPose(mood, tick) {
  if (mood === 'idle') return isBlinking(tick) ? 'blink' : 'stand'
  if (mood === 'talking') return isBlinking(tick) ? 'blink' : Math.floor(tick / 2) % 2 === 0 ? 'talk' : 'stand'
  if (mood === 'working') return tick % 40 < 34 ? 'type' : 'type-pause'
  return FIXED[mood] ?? 'stand'
}

export function dockedPose(mood, tick) {
  if (mood === 'sleeping') return 'peek-sleep'
  if (mood === 'working' || mood === 'writing') return 'peek-work'
  if (mood === 'angry' || mood === 'sulking') return 'peek-blink'
  return isBlinking(tick) ? 'peek-blink' : 'peek'
}
