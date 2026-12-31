/** 截图长边上限（像素），再大模型也会缩小，只会白传 */
export const MAX_SIDE = 2000

/** 按长边缩小，不放大 */
export function fit({ width, height }, limit = MAX_SIDE) {
  const ratio = Math.min(1, limit / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) }
}

/**
 * 窗口在整屏截图里的位置。`frame` 和 `display` 都是屏幕上的真实像素，`image` 是截图的大小；
 * 伸出屏幕的部分去掉，剩得太少返回 null。
 */
export function cropBox(frame, display, image) {
  const [across, down] = [image.width / display.width, image.height / display.height]
  const [left, top] = [Math.max(0, frame.x - display.x), Math.max(0, frame.y - display.y)]
  const [right, bottom] = [Math.min(display.width, frame.x + frame.width - display.x), Math.min(display.height, frame.y + frame.height - display.y)]
  if (right - left < 50 || bottom - top < 50) return null
  const [x, y] = [Math.round(left * across), Math.round(top * down)]
  return { x, y, width: Math.min(image.width - x, Math.round((right - left) * across)), height: Math.min(image.height - y, Math.round((bottom - top) * down)) }
}
