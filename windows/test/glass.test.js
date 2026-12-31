import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { blurred, brightened } from '../src/core/glass.js'

const [width, height] = [40, 24]
const paint = (color) => Uint8Array.from({ length: width * height * 4 }, (_item, index) => (index % 4 === 3 ? 255 : color(Math.floor(index / 4) % width, Math.floor(index / 4 / width))[index % 4]))
const at = (pixels, x, y) => [...pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 3)]

test('糊一次：纯色不变，黑白分界变成慢慢过渡，不改原来那张', () => {
  const plain = paint(() => [40, 90, 200])
  assert.deepEqual(blurred(plain, width, height), plain)
  const split = paint((x) => (x < width / 2 ? [0, 0, 0] : [255, 255, 255]))
  const before = split.slice()
  const soft = blurred(split, width, height)
  assert.deepEqual(split, before)
  const row = Array.from({ length: width }, (_item, x) => at(soft, x, 10)[0])
  assert.ok(row.every((value, x) => x === 0 || value >= row[x - 1]), '应该一路变亮')
  assert.ok(Math.max(...row.slice(1).map((value, x) => value - row[x])) < 24, '不能还有明显的分界')
})

/** 对比度按 WCAG 的算法 */
const light = (rgb) => rgb.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
const contrast = (a, b) => { const [high, low] = [light(a), light(b)].sort((x, y) => y - x); return (high + 0.05) / (low + 0.05) }
const over = (top, share, below) => top.map((value, index) => value * share + below[index] * (1 - share))
const hex = (text) => [1, 3, 5].map((start) => Number.parseInt(text.slice(start, start + 2), 16))

test('全黑的壁纸上，正文和小字也看得清', () => {
  const css = fs.readFileSync(new URL('../src/ui/theme.css', import.meta.url), 'utf8')
  const value = (name, block = css) => new RegExp(`--${name}: ([^;]+);`).exec(block)[1]
  const glassy = /:root\.glassy \{([^}]+)\}/.exec(css)[1]
  const share = (name) => Number(/(\d+)%/.exec(value(name, glassy))[1]) / 100
  const [ink, cream] = [hex(value('ink')), hex(value('cream'))]
  for (const wall of [[0, 0, 0], [120, 0, 0], [0, 0, 140], [255, 255, 255]]) {
    const ground = over(cream, share('glass-tint'), at(brightened(paint(() => wall)), 0, 0))
    assert.ok(contrast(ink, ground) >= 7, `正文 ${wall}：${contrast(ink, ground)}`)
    assert.ok(contrast(over(ink, share('faint'), ground), ground) >= 4.5, `小字 ${wall}：${contrast(over(ink, share('faint'), ground), ground)}`)
  }
})
