import { OUTFIT_SUBSTITUTES, PEEKS, POSES } from './pose.js'

/** 自己的形象至少一张 `stand`，缺的用相近的代替 */
const SUBSTITUTES = { blink: 'stand', talk: 'stand', 'type-pause': 'type', sulk: 'angry', write: 'type' }
const KINDS = ['png', 'webp']
const USUAL_RATIO = 600 / 775
/** 没画探头时，用站姿的左半边，像半个身子藏在屏幕外 */
export const HALF = 0.55

/** 文件夹里有哪些姿势：`{ stand: 'stand.png' }` */
export function posesIn(names) {
  const have = new Set(names)
  return Object.fromEntries([...POSES, ...PEEKS].flatMap((pose) => {
    const kind = KINDS.find((ending) => have.has(`${pose}.${ending}`))
    return kind ? [[pose, `${pose}.${kind}`]] : []
  }))
}

/** 每个姿势用哪张图。`worn` 是这身衣服的图，没有这套就是空的；探头只看得见脑袋和手，都用平时的 */
export function artFor(usual, worn = {}) {
  const standing = (pose) => (worn.stand ? worn[pose] ?? worn[OUTFIT_SUBSTITUTES[pose]] ?? worn.stand : usual[pose] ?? usual[SUBSTITUTES[pose]] ?? usual.stand)
  return Object.fromEntries([...POSES.map((pose) => [pose, standing(pose)]), ...PEEKS.map((pose) => [pose, usual[pose] ?? usual.peek ?? null])])
}

/** 从 PNG 开头读出宽高比；不是 PNG 或离谱时用自带角色的比例 */
export function ratioOf(bytes, fallback = USUAL_RATIO) {
  const isPNG = bytes?.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50
  if (!isPNG) return fallback
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ratio = view.getUint32(16) / Math.max(1, view.getUint32(20))
  return ratio > 0 ? Math.min(1.8, Math.max(0.2, ratio)) : fallback
}
