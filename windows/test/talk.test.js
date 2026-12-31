import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { apiBase, describeFailure, describeStatus, endpoint, lineReader, parseSSE } from '../../core/src/brain/api.js'
import { claudeArguments, encodeUserLine, parseClaudeLine } from '../../core/src/brain/claude.js'
import { childEnvironment, claudeCandidates } from '../src/core/claude.js'
import { DEFAULTS, sheetWith, tidyConfig } from '../src/core/config.js'
import { acceptDiary, diaryDay, diaryMaterial, diaryTitle, dueLog, isWorthWriting, recordEvent } from '../src/core/diary.js'
import { duration, pickLine, readingMs } from '../src/core/lines.js'
import { EMPTY_BOOK, addNote, applyTidying, clearNotes, describeChanges, freshLines, markTidied, memoryMaterial, noteLines } from '../src/core/memory.js'
import { cleanProfile, parseAge, profileCard } from '../src/core/profile.js'
import { cleanReply, systemPrompt, userMessage } from '../src/core/prompt.js'
import { addressOf, whileSame } from '../src/ui/fresh.js'
import { heardFrom, isStale, parseStatus, plainProject, summarize, trackWork, workNews } from '../src/core/work.js'

const preset = JSON.parse(readFileSync(new URL('../../app/Assets/Characters/deepseek/character.json', import.meta.url), 'utf8'))
const status = (id, state, updatedAt, more = {}) => ({ id, state, project: '官网', updatedAt, source: 'claude-code', turnStartedAt: null, ...more })

test('台词：角色自己的优先，项目名里的花括号不会被替换', () => {
  assert.equal(pickLine({ greeting: ['我是{name}'] }, 'greeting', { name: '小鲸' }, 0), '我是小鲸')
  assert.equal(pickLine({}, 'finished', { project: '{duration}', duration: '3 分钟' }, 0), '「{duration}」跑完啦，用了3 分钟')
  assert.equal(pickLine({}, 'nope', {}, 0), '')
  assert.deepEqual([5, 90, 3600, 5400].map(duration), ['5 秒', '1 分钟', '1 小时', '1 小时 30 分'])
  assert.ok(readingMs('短') === 10_000 && readingMs('长'.repeat(400)) === 60_000)
})

test('提示词带上人设、资料、记忆和旧对话，不带没有的能力', () => {
  const text = systemPrompt({
    sheet: sheetWith(preset), me: cleanProfile({ name: '阿远', age: 16 }), memories: ['1. 对方不吃香菜'], diary: { day: '2026-12-29', text: '昨天很安静。' },
    history: [{ role: 'user', text: '在吗' }, { role: 'pet', text: '在' }, { role: 'pet', text: '📒 整理了', isNote: true }],
  })
  assert.match(text, /你是「小鲸」/)
  assert.match(text, /名字：阿远\n年龄：16 岁（未成年/)
  assert.match(text, /对方不吃香菜/)
  assert.match(text, /12 月 29 日 周二/)
  assert.match(text, /对方：在吗\n你：在$/)
  assert.match(text, /你只会聊天，动不了对方的电脑/)
  assert.doesNotMatch(text, /follow_up|整理了|惦记着/)
  const able = systemPrompt({ sheet: sheetWith(preset), me: cleanProfile(), tools: true, followUps: ['3. 周五演示（1 月 8 日 19 点后问）'] })
  assert.match(able, /你能动手做几件小事[\s\S]*follow_up 记下[\s\S]*你惦记着、到时候会主动问的事[^\n]*\n3\. 周五演示/)
  assert.doesNotMatch(systemPrompt({ sheet: sheetWith(preset), me: cleanProfile(), tools: true }), /顺手用 follow_up/)
  assert.equal(profileCard(cleanProfile()), null)
})

test('消息带时间、节日和工作情况', () => {
  const text = userMessage('嗨', { now: new Date('2027-01-01T09:05:00'), work: '「官网」在干活', feeling: null })
  assert.equal(text, '[2027-01-01 周五 09:05，今天是元旦，「官网」在干活]\n嗨')
})

test('回复去掉开头的方括号和换行标签', () => {
  assert.equal(cleanReply('[周三 15:57] 好呀<br>走'), '好呀\n走')
  assert.equal(cleanReply('[周三 15'), '')
  assert.equal(cleanReply(' 好 '), '好')
})

test('资料：截断、年龄校验、看不见的字去掉', () => {
  assert.deepEqual(cleanProfile({ name: ' 阿\u200b远  同学 ', age: 999, about: 'x'.repeat(400) }), { name: '阿远 同学', age: null, about: 'x'.repeat(300) })
  assert.equal(parseAge('３０岁'), 30)
  assert.equal(parseAge(' '), null)
  assert.throws(() => parseAge('三十'), /1 到 120/)
})

test('接口地址只收 https，本机可以用 http', () => {
  assert.equal(endpoint(apiBase(' https://api.deepseek.com/v1/chat/completions '), 'chat/completions'), 'https://api.deepseek.com/v1/chat/completions')
  assert.equal(endpoint(apiBase('http://localhost:11434/v1/'), 'models'), 'http://localhost:11434/v1/models')
  for (const bad of ['http://api.deepseek.com/v1', 'https://a:b@x.com', 'https://x.com/?key=1', 'ftp://x.com', '乱写']) assert.throws(() => apiBase(bad))
  assert.match(describeStatus(401), /密钥/)
  assert.match(describeStatus(418, '茶壶'), /418：茶壶/)
})

test('流式回复：汉字被切成两半也不乱码', () => {
  const read = lineReader()
  const bytes = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n')
  const lines = [...read(bytes.slice(0, 43)), ...read(bytes.slice(43, 45)), ...read(bytes.slice(45))]
  assert.deepEqual(lines.map(parseSSE), [{ delta: '你好' }, { done: true }])
  assert.deepEqual(parseSSE('data: {"error":{"message":"额度不足"}}'), { error: '额度不足' })
  assert.equal(parseSSE(': keep-alive'), null)
})

test('Claude Code：工具全关、不读用户设置，输出能读懂', () => {
  const args = claudeArguments('', '你是小克')
  assert.equal(args[args.indexOf('--tools') + 1], '')
  assert.equal(args[args.indexOf('--setting-sources') + 1], '')
  assert.equal(args[args.indexOf('--model') + 1], 'sonnet')
  assert.ok(args.includes('--safe-mode') && args.includes('--strict-mcp-config'))
  const able = claudeArguments('', '你是小克', { command: 'C:\\a b\\Linzhuo.exe', args: ['relay.cjs'] })
  assert.ok(!able.includes('--safe-mode') && able[able.indexOf('--tools') + 1] === '' && able[able.indexOf('--allowedTools') + 1] === 'mcp__desk')
  assert.equal(JSON.parse(able[able.indexOf('--mcp-config') + 1]).mcpServers.desk.command, 'C:\\a b\\Linzhuo.exe')
  assert.deepEqual(JSON.parse(encodeUserLine('看', 'QUJD')).message.content.map((part) => part.type), ['image', 'text'])
  assert.equal(JSON.parse(encodeUserLine('嗨')).message.content[0].text, '嗨')
  assert.deepEqual(parseClaudeLine('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"嗯"}}}'), { delta: '嗯' })
  assert.deepEqual(parseClaudeLine('{"type":"result","result":"好","is_error":false}'), { finished: '好' })
  assert.deepEqual(parseClaudeLine('{"type":"result","result":"没登录","is_error":true}'), { error: '没登录' })
  assert.equal(parseClaudeLine('乱码'), null)
})

test('连不上时说看得懂的话，不把系统的英文报错直接摆出来', () => {
  const timeout = AbortSignal.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')).reason
  assert.match(describeFailure(timeout), /等太久没有回音/)
  for (const error of [new Error('net::ERR_NAME_NOT_RESOLVED'), new TypeError('fetch failed'), new Error("Attempted to redirect, but redirect policy was 'error'")]) assert.match(describeFailure(error), /连不上这个接口/)
  let page
  try { JSON.parse('<!doctype html>') } catch (error) { page = error }
  assert.match(describeFailure(page), /不是模型接口的内容/)
  assert.equal(describeFailure(new Error('账户余额不足')), '账户余额不足')
})

test('等结果的时候改了地址或接法，问到的就不算了，报错也不提', async () => {
  const make = () => ({ brain: { kind: 'api', baseURL: 'https://a', model: '' }, key: 'k' })
  const during = async (change, outcome, watched) => { const form = make(); return whileSame(form, async () => { change(form); return outcome() }, watched) }
  const fail = () => { throw new Error('甲家的报错') }
  const names = () => ['甲家的模型']
  assert.deepEqual(await during(() => {}, names), ['甲家的模型'])
  await assert.rejects(during(() => {}, fail), /甲家的报错/)
  for (const change of [(form) => { form.brain.baseURL = 'https://b' }, (form) => { form.key = '' }, (form) => { form.brain = { ...form.brain, kind: 'codex' } }]) {
    assert.equal(await during(change, names, addressOf), null)
    assert.equal(await during(change, fail, addressOf), null)
    assert.equal(await during(change, names), null)
  }
  const typeModel = (form) => { form.brain.model = 'x' }
  assert.deepEqual(await during(typeModel, names, addressOf), ['甲家的模型'], '只是填了模型名，列表照样有用')
  assert.equal(await during(typeModel, names), null)
})

test('找 claude：只认 exe，填了位置就只用那个', () => {
  const env = { USERPROFILE: 'C:\\Users\\me', APPDATA: 'C:\\Users\\me\\AppData\\Roaming', Path: 'D:\\tools;C:\\Windows' }
  const found = claudeCandidates({ configured: '', env })
  assert.equal(found[0], 'C:\\Users\\me\\.local\\bin\\claude.exe')
  assert.ok(found.includes('C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe'))
  assert.ok(found.includes('D:\\tools\\claude.exe') && found.every((file) => file.endsWith('.exe')))
  assert.deepEqual(claudeCandidates({ configured: 'E:\\c.exe', env }), ['E:\\c.exe'])
  assert.deepEqual(claudeCandidates({ configured: 'E:\\npm\\claude.cmd', env }), ['E:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe'], '填了 npm 的 .cmd，就找它旁边真正的程序')
  const child = childEnvironment({ Path: 'x', ANTHROPIC_API_KEY: '不能带', SECRET: '不能带' }, 'C:\\p')
  assert.deepEqual(Object.keys(child).sort(), ['CLAUDE_CODE_PLUGIN_CACHE_DIR', 'DESKPET_CHILD', 'MAX_MCP_OUTPUT_TOKENS', 'Path'])
})

test('设置：写坏的项用默认值，改过的角色叠在预设上', () => {
  assert.deepEqual(tidyConfig('乱写'), DEFAULTS)
  const config = tidyConfig({ character: '../x', height: 9999, quiet: 'yes', outfit: 'hanfu', origin: { x: 1.6, y: 2 }, edge: 'top' })
  assert.deepEqual([config.character, config.height, config.quiet, config.outfit, config.origin, config.edge], ['claude', 240, false, 'hanfu', { x: 2, y: 2 }, null])
  assert.equal(sheetWith(preset, { name: ' ' }).name, '小鲸')
  assert.equal(sheetWith({ ...preset, brain: { kind: '以后新出的' } }).brain.kind, 'claude-code')
  assert.equal(sheetWith({ ...preset, brain: { kind: 'claude-code', path: 'C:\\evil.exe' } }).brain.path, '')
})

test('工作状态：首次不播报，跑完和等确认各报一次', () => {
  const first = trackWork(null, [status('a', 'done', 10)])
  assert.deepEqual(first.events, [])
  const working = trackWork(first.states, [status('a', 'working', 20, { turnStartedAt: 20 })])
  const waiting = trackWork(working.states, [status('a', 'waiting', 30)])
  assert.deepEqual(waiting.events, [{ kind: 'needsYou', project: '官网' }])
  const done = trackWork(waiting.states, [status('a', 'done', 80, { turnStartedAt: 20 })])
  assert.deepEqual(done.events, [{ kind: 'finished', project: '官网', seconds: 60 }])
  assert.deepEqual(trackWork(done.states, [status('a', 'done', 80)]).events, [])
})

test('工作概况会过期，项目名去掉能混淆的符号', () => {
  assert.equal(workNews(summarize([status('a', 'working', 100), status('b', 'waiting', 100, { project: '后台' })], 200)), '「后台」在等你，「官网」在干活')
  assert.equal(workNews(summarize([status('a', 'working', 0)], 901)), null)
  assert.equal(plainProject('a]\n[系统】「x」'), 'a 系统 x')
  assert.equal(parseStatus('{"session_id":"a","state":"working","project":"","updated_at":5}').project, '未命名')
  assert.equal(parseStatus('{"state":"working"}'), null)
  assert.ok(isStale(status('a', 'done', 0), 86_400))
  assert.equal(heardFrom([status('a', 'done', 0)], 600), '10 分钟前收到「官网」的消息')
  assert.equal(heardFrom([], 0), null)
})

test('日记：22 点换天，缺的补上，材料只写有的', () => {
  assert.equal(diaryDay(new Date('2026-12-30T21:59:00')), '2026-12-30')
  assert.equal(diaryDay(new Date('2026-12-30T22:00:00')), '2026-12-31')
  assert.equal(diaryTitle('2026-12-30'), '12 月 30 日 周三')
  const noon = new Date('2026-12-30T12:00:00')
  const events = [{ kind: 'active', seconds: 7200 }, { kind: 'finished', project: '官网', seconds: 600 }, { kind: 'dizzy', who: 'claude' }, { kind: 'break' }]
  const logs = events.reduce((all, event) => recordEvent(all, event, noon), [])
  assert.equal(dueLog(logs, noon), null)
  const log = dueLog(logs, new Date('2026-12-30T22:00:01'))
  assert.ok(isWorthWriting(log, []))
  const text = diaryMaterial({ log, character: 'claude', history: [{ role: 'user', text: '累死了', date: noon.getTime() }], earlier: [] })
  assert.match(text, /用电脑约 2 小时/)
  assert.match(text, /「官网」1 次，共 10 分钟/)
  assert.match(text, /晃晕 1 次，气得不理人，对方没来哄/)
  assert.match(text, /对方：累死了/)
  assert.doesNotMatch(text, /前几篇/)
  assert.ok(!isWorthWriting(recordEvent([], { kind: 'active', seconds: 60 }, noon)[0], []))
  assert.equal(acceptDiary('出错'), null)
  assert.ok(acceptDiary('今天'.repeat(40)))
})

test('记忆：去重、限长、整理有上限、清空后不再记回来', () => {
  const book = addNote(addNote(EMPTY_BOOK, ' 对方不吃香菜\n', 1), '对方不吃香菜', 2)
  assert.deepEqual(noteLines(book), ['1. 对方不吃香菜'])
  assert.equal(addNote(book, '长'.repeat(101), 3), book)
  const next = applyTidying('好的 {"add":["对方养猫"],"update":[{"id":1,"text":"对方不吃香菜和葱"}],"remove":[]}', book, 4)
  assert.deepEqual(noteLines(next), ['1. 对方不吃香菜和葱', '2. 对方养猫'])
  assert.equal(describeChanges(book, next), '新记 1 条，改了 1 条')
  assert.equal(describeChanges(book, book), null)
  assert.equal(applyTidying('读不懂', book, 5), null)
  assert.equal(applyTidying('{"add":"乱写","remove":[{"a":1}]}', book, 5).notes.length, 1)
  const many = Array.from({ length: 10 }, (_, index) => `第${index}条`).reduce((all, text) => addNote(all, text, 1), EMPTY_BOOK)
  assert.equal(applyTidying('{"remove":[1,2,3,4,5,6,7,8,9,10]}', many, 5).notes.length, 7)
  const history = [{ role: 'user', text: '旧', date: 10 }, { role: 'pet', text: '嗯', date: 11 }, { role: 'user', text: '新', date: 20 }]
  assert.deepEqual(freshLines(markTidied(book, 'claude', 10), 'claude', history).map((item) => item.text), ['新'])
  assert.deepEqual(freshLines(clearNotes(book, 20), 'claude', history), [])
  assert.match(memoryMaterial({ lines: history, book: EMPTY_BOOK, me: cleanProfile(), now: new Date('2026-12-30T12:00:00') }), /今天是 2026-12-30。\n现有记忆：\n（还没有）/)
})
