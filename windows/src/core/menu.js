/** 子菜单和主菜单叠住这么多，看着才是一体的 */
const OVERLAP = 5
const clamp = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)))

/**
 * 右键菜单摆哪：从鼠标处往右下展开，放不下就往左、往上翻；子菜单放不下就开在左边。
 * 窗口一次开够，主菜单和最大的子菜单都在里面，展开时不用再改窗口大小。
 * `main`、`sub` 是量好的大小，`margin` 是四周留给阴影的空白，可以伸到屏幕外。
 */
export function placeMenu({ point, area, main, sub, margin }) {
  const [right, bottom] = [area.x + area.width, area.y + area.height]
  const x = clamp(point.x + main.width <= right ? point.x : point.x - main.width, area.x, right - main.width)
  const y = clamp(point.y + main.height <= bottom ? point.y : point.y - main.height, area.y, bottom - main.height)
  const extra = sub.width ? sub.width - OVERLAP : 0
  const side = x + main.width + extra <= right ? 'right' : 'left'
  const height = Math.min(area.height, Math.max(main.height, sub.height))
  const top = clamp(y, area.y, bottom - height)
  const left = side === 'right' ? x : x - extra
  return {
    side, left: x - left + margin, top: y - top + margin, height,
    bounds: { x: left - margin, y: top - margin, width: main.width + extra + margin * 2, height: height + margin * 2 },
  }
}

/** 给页面的那份：只有字和勾，点了哪一项用 `path` 报回来 */
export const plainItems = (items, path = []) => items.map((item, index) => ({
  path: [...path, index], label: item.label ?? '', type: item.type ?? 'normal', glyph: item.glyph ?? null, isOn: item.checked === true,
  items: item.submenu ? plainItems(item.submenu, [...path, index]) : null,
}))

/** 页面报来的位置只认真的能点的那一项 */
export function itemAt(items, path) {
  if (!Array.isArray(path) || !path.length || path.length > 3) return null
  const [first, ...rest] = path
  const item = Number.isInteger(first) ? items[first] : null
  if (!item) return null
  if (rest.length) return item.submenu ? itemAt(item.submenu, rest) : null
  return typeof item.click === 'function' ? item : null
}
