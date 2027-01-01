import { visible } from './tools.js'

/** 读 ARAMKit 资料时共用的几样 */

/** 对方换了数据的写法，看不懂了 */
export class ShapeError extends Error {}

export const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
export const isId = (value) => Number.isInteger(value) && value > 0 && value < 1e7
export const line = (raw, limit) => [...visible(typeof raw === 'string' ? raw : '').replace(/\s+/g, ' ').trim()].slice(0, limit).join('')

/** 说明分成一段段带格式的字，只要字；图标是装饰，略过 */
export function plainWords(node) {
  if (Array.isArray(node)) return node.map(plainWords).join('')
  if (!isRecord(node)) return ''
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : ''
  return `${plainWords(node.spans)}${plainWords(node.blocks)}${node.role ? ' ' : ''}`
}
