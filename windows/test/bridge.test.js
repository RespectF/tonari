import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../src/', import.meta.url))
const read = (folder) => fs.readdirSync(path.join(source, folder)).filter((name) => name.endsWith('.js')).map((name) => fs.readFileSync(path.join(source, folder, name), 'utf8')).join('\n')
const preload = fs.readFileSync(path.join(source, 'main', 'preload.cjs'), 'utf8')
/** 桥上放行的名字 */
const allowed = (list) => [...new RegExp(`const ${list} = \\[([^\\]]*)\\]`).exec(preload)[1].matchAll(/'([^']+)'/g)].map(([, name]) => name)
/** 写成 `'前缀:名字'` 的消息名 */
const names = (text) => new Set([...text.matchAll(/'([a-z]+:[a-z-]+)'/g)].map(([, name]) => name))

test('页面和主程序之间的消息：页面发的都放行，放行的主程序都接得住', () => {
  const [passed, page, main] = [['SENDS', 'CALLS', 'EVENTS'].flatMap(allowed), names(read('ui')), names(read('main'))]
  assert.ok(page.size > 40)
  assert.deepEqual([...page].filter((name) => !passed.includes(name)), [], '页面在用，桥上没放行，点了会没反应')
  assert.deepEqual(passed.filter((name) => name.includes(':') && !main.has(name)), [], '放行了，主程序没人接')
})
