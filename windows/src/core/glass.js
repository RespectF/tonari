/** 玻璃底：把壁纸缩得很小，糊一次就存着用。后面窗口怎么动都只是挪位置，不再计算。 */
export const GLASS_WIDTH = 192
const [RADIUS, ROUNDS] = [7, 3]
/** 颜色往鲜亮里推一点，再整体提亮：再黑的壁纸，上面的深色字也看得清 */
const [VIVID, LIFT] = [1.35, 0.36]
const CHANNELS = 4
const byte = (value) => Math.max(0, Math.min(255, Math.round(value)))

/** 沿一个方向取平均，边上的用最边那一格补。`step` 是相邻两格隔多远，`turn` 是换一行隔多远 */
function smear(source, { count, lines, step, turn }) {
  const out = new Uint8Array(source.length)
  const size = RADIUS * 2 + 1
  for (let line = 0; line < lines; line += 1) for (let channel = 0; channel < CHANNELS; channel += 1) {
    const at = (index) => source[line * turn + Math.max(0, Math.min(count - 1, index)) * step + channel]
    let sum = 0
    for (let index = -RADIUS; index <= RADIUS; index += 1) sum += at(index)
    for (let index = 0; index < count; index += 1) {
      out[line * turn + index * step + channel] = Math.round(sum / size)
      sum += at(index + RADIUS + 1) - at(index - RADIUS)
    }
  }
  return out
}

/** 连着取三次平均，效果就和高斯模糊差不多 */
export function blurred(pixels, width, height) {
  const across = { count: width, lines: height, step: CHANNELS, turn: width * CHANNELS }
  const down = { count: height, lines: width, step: width * CHANNELS, turn: CHANNELS }
  return Array.from({ length: ROUNDS }).reduce((image) => smear(smear(image, across), down), pixels)
}

/** 每 4 个字节一个点，第 4 个是透明度；红蓝谁在前不影响 */
export function brightened(pixels) {
  const out = new Uint8Array(pixels.length)
  for (let at = 0; at < pixels.length; at += CHANNELS) {
    const gray = (pixels[at] + pixels[at + 1] * 2 + pixels[at + 2]) / 4
    for (let channel = 0; channel < 3; channel += 1) {
      const vivid = byte(gray + (pixels[at + channel] - gray) * VIVID)
      out[at + channel] = byte(vivid + (255 - vivid) * LIFT)
    }
    out[at + 3] = 255
  }
  return out
}
