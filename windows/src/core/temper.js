/** 被晃晕后的小脾气：先晕，再生气，哄几下才好；放着不管 5 分钟自己消气。时间一律是毫秒。 */
export const CALM = Object.freeze({ shakenAt: null, strokes: 0, lastStrokeAt: null })
const DIZZY_MS = 2500
const COOLS_AFTER_MS = 300_000
const STROKES_TO_FORGIVE = 3
const STROKE_GAP_MS = 1000

export function phase(temper, now) {
  if (temper.shakenAt === null) return 'calm'
  const elapsed = now - temper.shakenAt
  if (elapsed < DIZZY_MS) return 'dizzy'
  if (elapsed >= COOLS_AFTER_MS) return 'calm'
  return temper.strokes >= STROKES_TO_FORGIVE - 1 ? 'softening' : 'angry'
}

const isUpset = (temper, now) => ['angry', 'softening'].includes(phase(temper, now))

export const shaken = (now) => ({ shakenAt: now, strokes: 0, lastStrokeAt: null })

/** 摸一下；摸得太急或没在生气时 reaction 是 null */
export function soothed(temper, now) {
  if (!isUpset(temper, now) || (temper.lastStrokeAt !== null && now - temper.lastStrokeAt < STROKE_GAP_MS)) return { temper, reaction: null }
  const strokes = temper.strokes + 1
  if (strokes >= STROKES_TO_FORGIVE) return { temper: CALM, reaction: 'forgiven' }
  return { temper: { ...temper, strokes, lastStrokeAt: now }, reaction: strokes === STROKES_TO_FORGIVE - 1 ? 'softening' : 'stillAngry' }
}

export const apologized = (temper, now) => (isUpset(temper, now) ? { temper: CALM, reaction: 'forgiven' } : { temper, reaction: null })

/** 不看界面用哪种语言，哪种道歉都认；和 Mac 版一致 */
const APOLOGIES = [
  '对不起', '抱歉', '我错了', '别生气', '不生气', '消消气', '原谅我', '對不起', '我錯了', '別生氣', '不生氣', '消消氣', '原諒我',
  'sorry', 'apologize', 'apologise', 'apologies', 'my bad', 'my fault', 'forgive me', "don't be mad", "don't be angry",
  'ごめん', 'すみません', 'すいません', '申し訳', '許して', 'ゆるして', '怒らないで', '悪かった',
]
export function isApology(text) {
  const plain = text.toLowerCase().replaceAll('’', "'")
  return APOLOGIES.some((word) => plain.includes(word))
}

/** 聊天时告诉她自己此刻的心情 */
export function feeling(temper, now) {
  return {
    dizzy: '你刚被对方拎着一通乱晃，还晕着',
    angry: '你刚才被对方晃晕了，正在赌气',
    softening: '你被晃晕后在赌气，对方哄了几下，快消气了',
  }[phase(temper, now)] ?? null
}

const SWING = 40
const WINDOW_MS = 2000
const TURNS_TO_DIZZY = 6
const STILL_AXIS = { turningPoint: null, direction: 0, turns: [] }
export const STILL = Object.freeze({ x: STILL_AXIS, y: STILL_AXIS })

function moveAxis(axis, value, now) {
  const turns = axis.turns.filter((time) => now - time < WINDOW_MS)
  if (axis.turningPoint === null) return { ...axis, turns, turningPoint: value }
  const travel = value - axis.turningPoint
  if (axis.direction !== 0 && travel * axis.direction >= 0) return { ...axis, turns, turningPoint: value }
  if (Math.abs(travel) < SWING) return { ...axis, turns }
  return { turningPoint: value, direction: travel > 0 ? 1 : -1, turns: axis.direction === 0 ? turns : [...turns, now] }
}

/** 拎着她来回甩才算晃，正常挪位置不算 */
export const moveMeter = (meter, x, y, now) => ({ x: moveAxis(meter.x, x, now), y: moveAxis(meter.y, y, now) })
export const isShaken = (meter) => Math.max(meter.x.turns.length, meter.y.turns.length) >= TURNS_TO_DIZZY
