import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { connect, lineReader } from '../src/wire.js'

const line = (message) => `${JSON.stringify(message)}\n`

/** 送进去几段，收回来几条 */
async function talk(chunks, methods) {
  const [input, output, notes] = [new PassThrough(), new PassThrough(), []]
  const { ended } = connect({ input, output, methods, log: (text) => notes.push(text) })
  chunks.forEach((chunk) => input.write(chunk))
  input.end()
  await ended
  output.end()
  const said = (await output.toArray()).join('')
  return { replies: said.split('\n').filter(Boolean).map(JSON.parse), notes }
}

test('一段里有几行、一行分几段送来，都能拼对', () => {
  const read = lineReader()
  assert.deepEqual(read(Buffer.from('一\n二')), ['一'])
  const [head, tail] = [Buffer.from('三\n').subarray(0, 2), Buffer.from('三\n').subarray(2)]
  assert.deepEqual(read(head), [])
  assert.deepEqual(read(tail), ['二三'])
})

test('文字里的特殊换行符不算换行', () => {
  assert.deepEqual(lineReader()(Buffer.from('a\u2028b\u2029c\rd\n')), ['a\u2028b\u2029c\rd'])
})

test('一行太长就报错，不会一直攒着', () => {
  const read = lineReader(8)
  assert.throws(() => read(Buffer.from('123456789')), /太长/)
  assert.throws(() => lineReader(8)(Buffer.from('123456789\n')), /太长/)
})

test('问一句答一句，编号对得上', async () => {
  const { replies } = await talk([line({ jsonrpc: '2.0', id: 1, method: 'add', params: { a: 2, b: 3 } })], { add: ({ a, b }) => a + b })
  assert.deepEqual(replies, [{ jsonrpc: '2.0', id: 1, result: 5 }])
})

test('不会的事、办砸的事都回错误，后面的照常办', async () => {
  const { replies } = await talk([line({ id: 1, method: 'nope' }), line({ id: 2, method: 'bad' }), line({ id: 3, method: 'constructor' }), line({ id: 4, method: 'ok' })], { bad: async () => { throw new Error('坏了') }, ok: () => null })
  const byId = Object.fromEntries(replies.map((reply) => [reply.id, reply]))
  assert.equal(byId[1].error.code, -32601)
  assert.deepEqual(byId[2].error, { code: -32000, message: '坏了' })
  assert.equal(byId[3].error.code, -32601)
  assert.equal(byId[4].result, null)
})

test('抛出来的不是正经错误、结果写不成 JSON，也只回一个错误', async () => {
  const { replies } = await talk([line({ id: 1, method: 'empty' }), line({ id: 2, method: 'big' }), line({ id: 3, method: 'ok' })], { empty: () => { throw null }, big: () => 1n, ok: () => 1 })
  assert.deepEqual(replies.map(({ id, error, result }) => [id, error?.code ?? result]).sort(), [[1, -32000], [2, -32000], [3, 1]])
})

test('看不懂的一行跳过并记下来，不会退出', async () => {
  const { replies, notes } = await talk(['不是 JSON\n', 'null\n', '[1]\n', line({ id: 5, method: 'ok' })], { ok: () => 'yes' })
  assert.deepEqual(replies.map((reply) => reply.result), ['yes'])
  assert.equal(notes.length, 3)
})

test('没有编号的是通知，不回话', async () => {
  let heard = 0
  const { replies } = await talk([line({ method: 'note' })], { note: () => { heard += 1 } })
  assert.deepEqual([replies, heard], [[], 1])
})

test('桌宠走了，一直没办完的事不会拖住它', async () => {
  const [input, output, began] = [new PassThrough(), new PassThrough(), performance.now()]
  input.end(line({ id: 1, method: 'forever' }))
  const keep = setInterval(() => {}, 1000)
  await connect({ input, output, methods: { forever: () => new Promise(() => {}) }, log: () => {}, graceMs: 50 }).ended
  clearInterval(keep)
  assert.ok(performance.now() - began < 1000)
})

test('反过来问桌宠：回话对得上号，答不了的说原因；两边同时问也不乱', async () => {
  const [there, back] = [new PassThrough(), new PassThrough()]
  const core = connect({ input: back, output: there, methods: { ping: () => 'pong' }, log: () => {} })
  const pet = connect({ input: there, output: back, methods: { slow: async () => { await new Promise((resolve) => { setTimeout(resolve, 20) }); return '慢的' }, fast: () => '快的', bad: () => { throw new Error('锁着') } }, log: () => {} })
  assert.deepEqual(await Promise.all([core.ask('slow'), core.ask('fast'), pet.ask('ping')]), ['慢的', '快的', 'pong'])
  await assert.rejects(core.ask('bad'), /锁着/)
})
