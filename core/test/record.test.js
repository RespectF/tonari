import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { replay } from '../src/task/record.js'
import { TaskShelf } from '../src/task/shelf.js'

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-core-'))
const call = { id: 'c1', name: 'add_note', args: { title: '周报' }, question: { title: '写进备忘录：周报', detail: '…' } }
const created = { kind: 'created', id: 't1', title: '周报', brief: '写一篇', at: 1 }

test('从记录里算出现在到哪了', () => {
  assert.equal(replay([]), null)
  const waiting = replay([created, { kind: 'started' }, { kind: 'waiting', call }])
  assert.deepEqual([waiting.state, waiting.pending.name, waiting.pending.answer], ['waiting', 'add_note', null])
  const answered = replay([created, { kind: 'started' }, { kind: 'waiting', call }, { kind: 'answered', answer: 'allowed' }])
  assert.deepEqual([answered.state, answered.pending.answer], ['queued', 'allowed'])
  const broken = replay([created, { kind: 'started' }, { kind: 'doing', call }])
  assert.equal(broken.broken.name, 'add_note')
  const done = replay([created, { kind: 'started' }, { kind: 'doing', call }, { kind: 'did', call, text: '写好了', label: '写周报' }, { kind: 'finished', text: '好了' }])
  assert.deepEqual([done.state, done.broken, done.steps.length, done.text], ['done', null, 1, '好了'])
})

test('碰过外来内容的标记一直跟着，重读也不清', () => {
  const did = (isOutside) => ({ kind: 'did', call, text: '', label: '', isOutside })
  assert.equal(replay([created, did(false)]).isTainted, false)
  assert.equal(replay([created, did(true), did(false), { kind: 'started' }]).isTainted, true)
})

test('没进展就反复重来会数着，有进展就清零', () => {
  const start = { kind: 'started' }
  assert.equal(replay([created, start, start, start]).starts, 3)
  assert.equal(replay([created, start, start, { kind: 'did', call, text: '', label: '' }, start]).starts, 1)
})

test('正常放下的不算断过；等你点头的、断在动手那一下的都还在', () => {
  const [start, paused] = [{ kind: 'started' }, { kind: 'paused' }]
  const task = replay([created, start, paused, start, paused])
  assert.deepEqual([task.state, task.starts], ['queued', 0])
  assert.equal(replay([created, start, { kind: 'waiting', call }, paused]).state, 'waiting')
  assert.equal(replay([created, start, { kind: 'doing', call }, paused]).broken.name, 'add_note')
  assert.equal(replay([created, start, { kind: 'finished', text: '好了' }, paused]).state, 'done')
})

test('以后的版本加了新记录，旧版也读得了', () => assert.equal(replay([created, { kind: '未来的' }, { kind: 'started' }]).state, 'running'))

test('写下去的，重新打开还在；最后一行断在一半，不影响前面的，也不影响接着写', () => {
  const place = folder()
  const { id } = new TaskShelf({ folder: place }).create({ title: '周报', brief: '写一篇' })
  fs.appendFileSync(path.join(place, `${id}.jsonl`), '{"kind":"fini')
  const again = new TaskShelf({ folder: place })
  assert.equal(again.find(id).state, 'queued')
  again.add(id, { kind: 'started' })
  assert.equal(new TaskShelf({ folder: place }).find(id).state, 'running')
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(place, `${id}.jsonl`)).mode & 0o777, 0o600)
})

test('同一毫秒交代两件，编号不会撞', () => {
  const shelf = new TaskShelf({ folder: folder(), now: () => 5 })
  assert.notEqual(shelf.create({ title: '一', brief: '' }).id, shelf.create({ title: '二', brief: '' }).id)
  assert.deepEqual(shelf.all.map((task) => task.title), ['一', '二'])
})

test('办完、告诉过你的，三十天后清掉；没办完的一直留着', () => {
  const place = folder()
  const old = new TaskShelf({ folder: place, now: () => 0 })
  const [done, open] = [old.create({ title: '办完的', brief: '' }), old.create({ title: '没办完的', brief: '' })]
  old.add(done.id, { kind: 'finished', text: '好了' })
  assert.equal(new TaskShelf({ folder: place, now: () => 40 * 86_400_000 }).all.length, 2, '还没告诉你的不能清')
  old.add(done.id, { kind: 'told' })
  assert.deepEqual(new TaskShelf({ folder: place, now: () => 40 * 86_400_000 }).all.map((task) => task.id), [open.id])
})

test('混进来的别的文件不当成一件事', () => {
  const place = folder()
  fs.writeFileSync(path.join(place, '别的.jsonl'), JSON.stringify(created))
  fs.writeFileSync(path.join(place, 't2.jsonl'), JSON.stringify(created))
  assert.equal(new TaskShelf({ folder: place }).all.length, 0)
})
