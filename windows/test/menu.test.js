import assert from 'node:assert/strict'
import { test } from 'node:test'
import { itemAt, placeMenu, plainItems } from '../src/core/menu.js'

const area = { x: 0, y: 0, width: 1920, height: 1040 }
const [main, sub, margin] = [{ width: 220, height: 380 }, { width: 180, height: 460 }, 16]
const panelOf = ({ bounds, left, top }) => ({ x: bounds.x + left, y: bounds.y + top })

test('菜单从鼠标处往右下开，子菜单在右边', () => {
  const spot = placeMenu({ point: { x: 400, y: 200 }, area, main, sub, margin })
  assert.deepEqual([panelOf(spot), spot.side], [{ x: 400, y: 200 }, 'right'])
  assert.ok(spot.bounds.width >= main.width + sub.width, '子菜单要装得下')
})

test('贴着屏幕右下角：往左往上翻，子菜单开在左边，两块都在屏幕里', () => {
  const spot = placeMenu({ point: { x: 1900, y: 1000 }, area, main, sub, margin })
  const panel = panelOf(spot)
  assert.equal(spot.side, 'left')
  assert.ok(panel.x + main.width <= 1920 && panel.y + main.height <= 1040, JSON.stringify(panel))
  assert.ok(spot.bounds.x + margin >= 0 && spot.bounds.y + margin >= 0 && spot.bounds.y + margin + spot.height <= 1040)
  assert.ok(panel.x - (spot.bounds.x + margin) >= sub.width - 10, '左边要留出子菜单的位置')
})

test('左上角、副屏、没有子菜单、比屏幕还高，都不出界', () => {
  const second = { x: -1280, y: 100, width: 1280, height: 700 }
  for (const [where, size, child] of [[second, main, sub], [second, { width: 220, height: 900 }, sub], [area, main, { width: 0, height: 0 }]]) for (const point of [{ x: where.x, y: where.y }, { x: where.x + where.width - 1, y: where.y + where.height - 1 }]) {
    const spot = placeMenu({ point, area: where, main: size, sub: child, margin })
    assert.ok(spot.bounds.x + margin >= where.x && spot.bounds.x + spot.bounds.width - margin <= where.x + where.width, JSON.stringify([point, spot]))
    assert.ok(spot.bounds.y + margin >= where.y && spot.height <= where.height)
  }
})

test('页面只拿到字和勾；报来的位置不对就不办', () => {
  const done = []
  const items = [{ label: '聊天', click: () => done.push('聊天') }, { type: 'separator' }, { label: '大小', submenu: [{ label: '小', type: 'radio', checked: true, click: () => done.push('小') }] }]
  const plain = plainItems(items)
  assert.doesNotThrow(() => structuredClone(plain))
  assert.deepEqual(plain[2].items[0], { path: [2, 0], label: '小', type: 'radio', glyph: null, isOn: true, items: null })
  itemAt(items, [2, 0]).click()
  assert.deepEqual(done, ['小'])
  for (const path of [null, [], [1], [2], [9], [0, 0], ['0'], [2, 5], [2, 0, 0, 0], '0']) assert.equal(itemAt(items, path), null, JSON.stringify(path))
})
