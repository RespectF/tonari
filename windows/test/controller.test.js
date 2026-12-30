import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { claudeCandidates } from '../src/core/claude.js'
import { systemPrompt } from '../src/core/prompt.js'
import { PetController } from '../src/main/controller.js'
import { makePaths, prepare, readJSON, writeJSON } from '../src/main/files.js'
import { DiaryKeeper, MemoryKeeper } from '../src/main/keepers.js'
import { Stopped, openSession } from '../src/main/session.js'

const assets = fileURLToPath(new URL('../../app/Assets/Characters/', import.meta.url))
const brain = { kind: 'api', model: 'fake', path: '', baseURL: 'http://127.0.0.1:1/v1' }
const vault = { read: () => 'k', has: () => true }
const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
const sse = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`

function temporary() {
  const paths = makePaths(fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-test-')))
  prepare(paths)
  return paths
}

/** 能一段一段放行的假接口 */
function fakeAPI() {
  const calls = []
  const fetch = async (_url, { body }) => {
    let controls
    const stream = new ReadableStream({ start(controller) { controls = controller } })
    const encoder = new TextEncoder()
    calls.push({ messages: JSON.parse(body).messages, say: (text) => controls.enqueue(encoder.encode(sse(text))), finish: () => { controls.enqueue(encoder.encode('data: [DONE]\n\n')); controls.close() } })
    return { ok: true, status: 200, body: stream }
  }
  return { fetch, calls }
}

function makePet(config = {}, paths = temporary()) {
  const logs = []
  const api = fakeAPI()
  writeJSON(paths.config, { changes: { claude: { brain } }, ...config })
  const pet = new PetController({ paths, assets, vault, fetch: api.fetch, idleSeconds: () => 0, log: (text) => logs.push(text) })
  return { pet, api, paths, logs }
}

test('回复途中改了资料、记忆或角色，这句照样说完，下一句换新对话', async () => {
  for (const change of [(pet) => pet.update({ me: { name: '阿远', age: 30, about: '' } }), (pet) => pet.editMemory((book) => ({ ...book, notes: [] })), (pet) => pet.reshape('claude', { brain, name: '小克克' })]) {
    const { pet, api } = makePet()
    const sending = pet.send('在吗')
    await pause()
    api.calls[0].say('在')
    await pause()
    change(pet)
    api.calls[0].say('呢')
    api.calls[0].finish()
    await sending
    assert.equal(pet.isReplying, false)
    assert.deepEqual(pet.history.map((item) => item.text), ['在吗', '在呢'])
    pet.send('第二句')
    await pause()
    assert.equal(api.calls[1].messages.filter((item) => item.role !== 'system').length, 1, '应该是新对话')
    pet.stopReply()
  }
})

test('打断：说过的留着；换人和清空时不会把旧回复写进去', async () => {
  const { pet, api } = makePet()
  const sending = pet.send('讲个故事')
  await pause()
  api.calls[0].say('从前')
  await pause()
  pet.stopReply()
  await sending
  assert.deepEqual([pet.isReplying, pet.history.at(-1).text], [false, '从前'])
  const another = pet.send('接着讲')
  await pause()
  pet.clearChat()
  await another
  assert.deepEqual([pet.isReplying, pet.history], [false, []])
})

test('点开聊天时准备好的对话，不会马上被当成闲置关掉', () => {
  const { pet } = makePet()
  pet.send('在吗')
  assert.ok(Date.now() - pet.lastTalk < 1000)
  pet.stop()
})

test('接口停在半路：到点报错，不会一直等；手动停也马上停', async () => {
  for (const [act, expected] of [[() => {}, /等太久没有回音/], [(session) => session.close(), null]]) {
    const { fetch, calls } = fakeAPI()
    const session = openSession({ brain, system: '你是测试', vault, fetch, stallMs: 80 })
    const reply = session.send('在吗').then(() => null, (error) => error)
    await pause()
    calls[0].say('嗯')
    await pause()
    act(session)
    const error = await reply
    if (expected) assert.match(error.message, expected); else assert.ok(error instanceof Stopped)
  }
})

test('连接口都连不上时，也会到点报错', async () => {
  const session = openSession({ brain, system: '你是测试', vault, fetch: () => new Promise(() => {}), stallMs: 30 })
  await assert.rejects(session.send('在吗'), /等太久没有回音/)
})

test('聊过很长的内容，提示词也不会长到 Windows 启动不了程序', () => {
  const sheet = JSON.parse(fs.readFileSync(path.join(assets, 'claude', 'character.json'), 'utf8'))
  const history = Array.from({ length: 30 }, (_, index) => ({ role: index % 2 ? 'pet' : 'user', text: `${index}：${'长'.repeat(8000)}` }))
  const system = systemPrompt({ sheet: { ...sheet, persona: '格'.repeat(4000) }, me: { name: '', age: null, about: '描'.repeat(300) }, memories: Array(80).fill('记'.repeat(100)), history })
  assert.ok(system.length < 24_000, `有 ${system.length} 字`)
  assert.ok(system.includes('29：长'), '最近的一句要在')
})

test('关掉日记：当天的记录清掉，正在写的那篇作废', async () => {
  const paths = temporary()
  let answer
  const diary = new DiaryKeeper({ paths, ask: () => new Promise((resolve) => { answer = resolve }), log: () => {} })
  const yesterday = new Date(Date.now() - 36 * 3_600_000)
  diary.record({ kind: 'finished', project: '官网', seconds: 60 }, yesterday)
  const sheet = { name: '小克', persona: '' }
  const writing = diary.tryWriting({ now: new Date(), idleSeconds: 60, character: 'claude', sheet, me: { name: '', age: null, about: '' }, brain, history: [] })
  await pause()
  diary.forget()
  answer('今天陪你忙了一整天，茶都续了三回。'.repeat(4))
  assert.equal(await writing, false)
  assert.deepEqual([diary.entries('claude'), readJSON(paths.dayLog)], [[], []])
})

test('关掉长期记忆：正在整理的那次作废', async () => {
  let answer
  const memory = new MemoryKeeper({ paths: temporary(), ask: () => new Promise((resolve) => { answer = resolve }), log: () => {} })
  const old = Date.now() - 600_000
  const history = Array.from({ length: 12 }, (_, index) => ({ role: 'user', text: `第 ${index} 句`, date: old + index }))
  const tidying = memory.tryTidying({ now: new Date(), character: 'claude', history, me: {}, brain })
  await pause()
  memory.cancel()
  answer('{"add":["对方养猫"],"update":[],"remove":[]}')
  assert.equal(await tidying, null)
  assert.equal(memory.book.notes.length, 0)
})

test('没看过的新日记，重启后还会提醒；看过就不提醒了', () => {
  const { pet, paths } = makePet({ unread: { character: 'claude', day: '2026-12-29' } })
  assert.equal(pet.diary.unread.day, '2026-12-29')
  pet.openDiary()
  assert.equal(readJSON(paths.config).unread, null)
  assert.equal(makePet({ unread: { character: 'nobody', day: 'x' } }).pet.diary.unread, null)
})

test('手填的程序位置带引号也认', () => {
  assert.deepEqual(claudeCandidates({ configured: ' "C:\\Tools\\claude.exe" ', env: {} }), ['C:\\Tools\\claude.exe'])
})
