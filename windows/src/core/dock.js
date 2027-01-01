/** 什么时候躲到屏幕边上：安静了一小会儿，或者被你亲手塞过去。 */
const DELAY_MS = 15_000
const TUCKED_DELAY_MS = 3000
const ENOUGH_OUTSIDE = 0.25
const RESTFUL = ['idle', 'working', 'sleeping', 'writing']
/** 你亲手藏的，生着气也躲：闭着眼不理你 */
const TUCKED = [...RESTFUL, 'waiting', 'celebrating', 'caring', 'angry', 'sulking']

export const OUT = Object.freeze({ edge: null, quietSince: null })
export const tuckedAt = (edge) => ({ edge, quietSince: -Infinity })
export const cameOut = (dock) => ({ ...dock, quietSince: null })

export function observe(dock, { mood, isEngaged, now }) {
  const allowed = dock.edge === null ? RESTFUL : TUCKED
  if (!allowed.includes(mood) || isEngaged) return cameOut(dock)
  return { ...dock, quietSince: dock.quietSince ?? now }
}

export const isDocked = (dock, now) => dock.quietSince !== null && now - dock.quietSince >= (dock.edge === null ? DELAY_MS : TUCKED_DELAY_MS)

/** 松手时该藏到哪一边；`pet`、`screen` 是 `{ left, right }` */
export function reachedEdge(pet, pointer, screen) {
  const enough = (pet.right - pet.left) * ENOUGH_OUTSIDE
  if (pointer <= screen.left + 1 || screen.left - pet.left >= enough) return 'left'
  if (pointer >= screen.right - 2 || pet.right - screen.right >= enough) return 'right'
  return null
}
