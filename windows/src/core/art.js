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

/** 认宽高要读文件开头这么多字节 */
export const HEAD_BYTES = 30

/** 图片的宽和高，认 PNG 和 WebP 的三种写法；认不出来返回 null */
function sizeOf(bytes) {
  if (!(bytes?.length >= 24)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint16(0) === 0x8950) return [view.getUint32(16), view.getUint32(20)]
  if (bytes.length < HEAD_BYTES || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250) return null
  const kind = String.fromCharCode(...bytes.subarray(12, 16))
  const small = (at) => view.getUint16(at, true) + bytes[at + 2] * 65536 + 1
  if (kind === 'VP8X') return [small(24), small(27)]
  if (kind === 'VP8 ') return [view.getUint16(26, true) & 0x3FFF, view.getUint16(28, true) & 0x3FFF]
  const packed = view.getUint32(21, true)
  return kind === 'VP8L' ? [(packed & 0x3FFF) + 1, ((packed >>> 14) & 0x3FFF) + 1] : null
}

/** 从图片开头读出宽高比；认不出来或离谱时用自带角色的比例 */
export function ratioOf(bytes, fallback = USUAL_RATIO) {
  const [width, height] = sizeOf(bytes) ?? [0, 0]
  return width > 0 && height > 0 ? Math.min(1.8, Math.max(0.2, width / height)) : fallback
}
