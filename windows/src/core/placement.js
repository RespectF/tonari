const HEADROOM = 10

/**
 * 气泡放在她的哪一边：先头顶，再脚下，都放不下就站到旁边。
 * 坐标以屏幕左上角为原点；`margin` 是气泡四周留给阴影的空白，可以伸到屏幕外。
 */
export function placeBubble({ bubble, pet, area, margin }) {
  const room = { left: area.x - margin, top: area.y - margin, right: area.x + area.width + margin, bottom: area.y + area.height + margin }
  const [petRight, petBottom] = [pet.x + pet.width, pet.y + pet.height]
  const above = pet.y + margin + HEADROOM - bubble.height
  const below = petBottom - margin
  const [left, right] = [pet.x + margin - bubble.width, petRight - margin]
  const center = pet.x + pet.width / 2 - bubble.width / 2
  const beside = petBottom + margin - bubble.height

  const side = (() => {
    if (above >= room.top) return 'above'
    if (below + bubble.height <= room.bottom) return 'below'
    if (left >= room.left && pet.x - area.x >= area.x + area.width - petRight) return 'left'
    if (right + bubble.width <= room.right) return 'right'
    return left >= room.left ? 'left' : 'above'
  })()
  const wanted = { above: [center, above], below: [center, below], left: [left, beside], right: [right, beside] }[side]
  const x = Math.round(Math.max(room.left, Math.min(wanted[0], room.right - bubble.width)))
  const y = Math.round(Math.max(room.top, Math.min(wanted[1], room.bottom - bubble.height)))
  return { x, y, side, tail: Math.round(pet.x + pet.width / 2 - (x + bubble.width / 2)) }
}
