import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { lineReader } from '../src/core/api.js'
import { AttachmentDesk } from '../src/main/desk.js'
import { readJSON } from '../src/main/files.js'
import { Hands, searchFiles } from '../src/main/hands.js'
import { fileReader } from '../src/main/reader.js'
import { ToolHost } from '../src/main/toolhost.js'
import { ToolPipe } from '../src/main/toolpipe.js'
import { makePet, pause, temporary } from './helpers.js'

const relay = fileURLToPath(new URL('../tools/relay.cjs', import.meta.url))
const texts = (pet) => pet.history.map((item) => item.text)
/** 发一句，让模型请求一个工具，返回它收到的工具结果 */
async function useTool({ pet, api }, text, name, args) {
  const sending = pet.send(text)
  await pause()
  const { calls } = api
  calls.at(-1).use(name, args)
  calls.at(-1).finish()
  return { sending, result: async () => { await pause(); return calls.at(-1).messages.at(-1) } }
}

test('说一句就定提醒：直接办，聊天里留一行，重启还在，到点说出来', async () => {
  const made = makePet()
  const { pet, api, paths } = made
  const { sending, result } = await useTool(made, '10 分钟后叫我开会', 'set_timer', { minutes: 10, text: '开会啦' })
  const answer = await result()
  assert.equal(answer.role, 'tool')
  assert.match(answer.content, /记下了，编号 1/)
  assert.equal(api.calls[0].tools.length, 14)
  assert.deepEqual(api.calls[1].messages.at(-2).tool_calls[0].function.name, 'set_timer')
  api.calls[1].say('好，到点叫你')
  api.calls[1].finish()
  await sending
  assert.match(texts(pet)[1], /^⏰ .+ 提醒：开会啦$/)
  assert.equal(texts(pet).at(-1), '好，到点叫你')
  const again = makePet({}, { paths }).pet
  assert.equal(again.errands.timers.length, 1)
  assert.deepEqual(again.errands.due(Date.now()), [])
  assert.equal(again.errands.due(Date.now() + 601_000)[0].text, '开会啦')
  assert.deepEqual(readJSON(paths.timers), [])
})

test('有影响的事先弹卡片：点了不用就不做，点了好才做；聊天窗关着会自己打开但不抢焦点', async () => {
  for (const [isAllowed, count, reply] of [[false, 0, /对方点了“不用”/], [true, 1, /办好了/]]) {
    const made = makePet()
    const { pet, done } = made
    const { result, sending } = await useTool(made, '打开官网', 'open_website', { url: 'example.com' })
    await pause()
    assert.deepEqual([pet.ask.title, pet.ask.detail, pet.bubble.mode, pet.bubble.isQuiet, pet.view().status], ['打开网页 example.com', 'https://example.com/', 'chat', true, '等你点头'])
    pet.answer(true, '过期的编号')
    assert.equal(done.length, 0)
    pet.answer(isAllowed, pet.ask.id)
    assert.match((await result()).content, reply)
    assert.deepEqual([done.length, pet.ask], [count, null])
    pet.stopReply()
    await sending
  }
})

test('卡片等着你时打断她：撤掉卡片，事情不做', async () => {
  const made = makePet()
  const { sending } = await useTool(made, '写个笔记', 'add_note', { title: '想法', content: '内容' })
  await pause()
  assert.ok(made.pet.ask)
  made.pet.stopReply()
  await sending
  await pause()
  assert.deepEqual([made.pet.ask, made.pet.isReplying, fs.existsSync(made.documents)], [null, false, false])
})

test('看过文件之后，平时不用问的小事也要先问', async () => {
  const made = makePet()
  const { pet, api } = made
  await pet.takeFile({ name: '来信.txt' })
  assert.equal(pet.view().peek.text, '来信.txt的内容')
  const { result, sending } = await useTool(made, '', 'remember', { text: '对方的老板叫老王' })
  assert.match(api.calls[0].messages.at(-1).content, /（看文件：来信\.txt）\n你看看这个\n\n〔文件内容开始 \w+〕\n来信\.txt的内容/)
  await pause()
  assert.deepEqual([pet.ask.title, pet.ask.detail, pet.memory.book.notes.length], ['记住一件事', '对方的老板叫老王', 0])
  pet.answer(true, pet.ask.id)
  assert.match((await result()).content, /记下了/)
  assert.equal(pet.memory.book.notes[0].text, '对方的老板叫老王')
  api.calls.at(-1).say('好')
  api.calls.at(-1).finish()
  await sending
  assert.ok(!JSON.stringify(pet.history).includes('来信.txt的内容'), '聊天记录里不该有文件内容')
  // 换了新对话，记录里还带着那句，仍然要问；清空后才不用
  pet.chat.renew()
  pet.chat.ready()
  assert.equal(pet.chat.hasOutsideContent, true)
  pet.clearChat()
  pet.chat.ready()
  assert.equal(pet.chat.hasOutsideContent, false)
})

test('关掉「动手帮忙」：不给工具，提示词也说自己动不了', async () => {
  const { pet, api } = makePet({ tools: false })
  const sending = pet.send('打开微信')
  await pause()
  assert.equal(api.calls[0].tools, undefined)
  assert.match(api.calls[0].messages[0].content, /你只会聊天，动不了对方的电脑/)
  pet.stopReply()
  await sending
})

test('模型不支持工具：自动改成只聊天，不报错；别的错照样说', async () => {
  const { pet, api } = makePet({}, { refuse: [{ status: 400, text: '{"error":{"message":"gemma does not support tools"}}' }] })
  const sending = pet.send('在吗')
  await pause()
  assert.deepEqual([api.calls.length, api.calls[1].tools], [2, undefined])
  assert.match(api.calls[1].messages[0].content, /你只会聊天/)
  api.calls[1].say('在')
  api.calls[1].finish()
  await sending
  assert.equal(texts(pet).at(-1), '在')
  const other = makePet({}, { refuse: [{ status: 400, text: 'bad key k-k-k-k-k' }] })
  await other.pet.send('在吗')
  assert.match(other.pet.view().notice.text, /接口返回 400/)
})

test('事情办了一半才断线：不给「再试一次」，免得重复办', async () => {
  const made = makePet()
  const { result, sending } = await useTool(made, '5 分钟后叫我', 'set_timer', { minutes: 5, text: '到点' })
  await result()
  made.api.calls[1].say('data')
  made.pet.chat.session.fetch = null
  made.pet.chat.session.abort.signal.dispatchEvent(new Event('abort'))
  await sending
  const { notice } = made.pet.view()
  assert.match(notice.text, /刚才那件事可能已经办了/)
  assert.equal(notice.canRetry, false)
  assert.equal(made.pet.retry(), undefined)
})

test('没发成时留着附件，再试一次会原样带上，聊天里不留两遍；关窗就丢掉', async () => {
  const { pet, api } = makePet({}, { refuse: [{ status: 500, text: '' }, { status: 500, text: '' }] })
  await pet.takePeek('window')
  await pet.send('这是什么')
  assert.deepEqual([pet.view().peek, pet.view().notice.canRetry], [null, true])
  await pet.retry()
  assert.deepEqual(texts(pet), ['（看一眼：「记事本」窗口）\n这是什么'])
  assert.equal(api.calls[1].messages.at(-1).content[0].image_url.url, 'data:image/jpeg;base64,QUJD')
  pet.openChat()
  pet.closeBubble()
  assert.deepEqual([pet.retry(), pet.view().notice], [undefined, null])
})

test('附件：一次一个，丢掉后迟到的结果不要，太久会说一声', async () => {
  const waiting = []
  const desk = new AttachmentDesk({ read: () => new Promise((resolve) => { waiting.push(resolve) }), capture: async () => { throw new Error('没拍到') }, limitMs: 30 })
  const problems = []
  desk.on('problem', (error) => problems.push(error.message))
  desk.take({})
  desk.take({})
  assert.deepEqual([waiting.length, desk.isBusy], [1, true])
  desk.discard()
  waiting[0]({ label: '迟到' })
  await pause()
  assert.deepEqual([desk.peek, desk.isBusy], [null, false])
  await desk.take({})
  await desk.look('window')
  assert.deepEqual(problems, ['读了半天还没读完，先复制到本机再给我', '没拍到'])
})

test('惦记的事：到时候写一句问出来，问过就划掉，下一句聊天她知道自己问过', async () => {
  const made = makePet()
  const { pet, api, paths } = made
  const soon = new Date(Date.now() + 86_400_000)
  const day = `${soon.getFullYear()}-${soon.getMonth() + 1}-${soon.getDate()}`
  const { result, sending } = await useTool(made, '明天要给老板演示', 'follow_up', { about: '给老板演示', day, hour: 19 })
  assert.match((await result()).content, /你会主动问/)
  api.calls[1].say('加油')
  api.calls[1].finish()
  await sending
  assert.match(texts(pet)[1], /📌 会惦记着：给老板演示/)
  const later = new Date(soon.getFullYear(), soon.getMonth(), soon.getDate(), 20).getTime()
  const ask = () => pet.care.nextLine({ now: later, sheet: pet.sheet, me: pet.config.me, memories: [] })
  assert.equal(ask(), null)
  await pause()
  api.calls.at(-1).say('「今天讲得怎么样？」')
  api.calls.at(-1).finish()
  await pause()
  assert.equal(ask(), '今天讲得怎么样？')
  assert.deepEqual([pet.care.book.items, readJSON(paths.followUps).items, ask()], [[], [], null])
})

test('模型连不上时用备用的话问；关掉后不再问', async () => {
  const { pet } = makePet({}, { refuse: [{ status: 500, text: '' }] })
  pet.care.add({ about: '看牙', day: '2027-03-01', hour: 9 }, new Date('2027-02-01T10:00:00').getTime())
  const ask = () => pet.care.nextLine({ now: new Date('2027-03-01T10:00:00').getTime(), sheet: pet.sheet, me: pet.config.me, memories: [] })
  ask()
  await pause()
  assert.equal(pet.care.ready.text, '你之前说的「看牙」，后来怎么样了？')
  pet.care.stop()
  assert.equal(pet.care.ready, null)
  pet.update({ care: false })
  assert.equal(pet.errands.settings().care, false)
  assert.throws(() => pet.errands.run({ name: 'follow_up', input: { about: 'x', day: '2027-03-01', hour: 9 } }, 0), /关掉了/)
})

test('笔记和待办：只新建和追加，不覆盖你的文件', async () => {
  const { pet, documents } = makePet()
  const now = new Date('2026-12-31T10:00:00').getTime()
  const run = (name, input) => pet.errands.run({ name, input }, now)
  run('add_note', { title: '..\\想法: a/b?', content: '一\n二' })
  run('add_note', { title: '..\\想法: a/b?', content: '另一篇' })
  const folder = path.join(documents, '邻桌笔记')
  assert.deepEqual(fs.readdirSync(folder), ['2026-12-31 .. 想法 a b 2.txt', '2026-12-31 .. 想法 a b.txt'])
  assert.equal(fs.readFileSync(path.join(folder, '2026-12-31 .. 想法 a b.txt'), 'utf8'), '..\\想法: a/b?\r\n\r\n一\r\n二\r\n')
  fs.writeFileSync(path.join(folder, '待办.txt'), '我自己写的')
  assert.match(run('add_todo', { title: '买奶', minutes_from_now: 60 }), /待办\.txt。记下了，编号 1/)
  assert.equal(fs.readFileSync(path.join(folder, '待办.txt'), 'utf8'), '我自己写的\r\n[ ] 买奶（12 月 31 日记）\r\n')
  assert.equal(pet.errands.timers[0].text, '买奶')
})

test('找文件：不进系统和隐藏文件夹；只能打开刚找到的，程序和快捷方式只显示位置', async () => {
  const { root } = temporary()
  const put = (...parts) => { const file = path.join(root, ...parts); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'x'); return file }
  const report = put('工作', '定价 方案.pdf')
  const tool = put('工作', '定价方案.exe')
  put('AppData', '定价方案.pdf'); put('.git', '定价方案.pdf'); put('a', 'node_modules', '定价方案.pdf')
  const { found } = await searchFiles('定价方案', [root, path.join(root, '工作')])
  assert.deepEqual(found.sort(), [report, tool].sort())
  const shown = []
  const hands = new Hands({ shell: { openPath: async (file) => { shown.push(['open', file]); return '' }, showItemInFolder: (file) => shown.push(['show', file]) }, script: async () => ({ volume: -1 }), roots: () => [root] })
  await assert.rejects(hands.run({ name: 'open_file', input: { path: report } }), /只能打开刚才找到的/)
  assert.match(await hands.run({ name: 'find_files', input: { name: '定价方案' } }), /定价 方案\.pdf（改于 \d{4}-/)
  assert.equal(await hands.run({ name: 'open_file', input: { path: report } }), '已打开')
  assert.match(await hands.run({ name: 'open_file', input: { path: tool } }), /显示出来/)
  assert.deepEqual(shown.map(([how]) => how), ['open', 'show'])
  await assert.rejects(hands.run({ name: 'set_volume', input: { percent: 3 } }), /没有接扬声器/)
  assert.match(await hands.run({ name: 'find_files', input: { name: '没有的' } }), /没找到/)
})

test('读文件：密钥文件、文件夹、看不懂的都说清楚原因', async () => {
  const { root } = temporary()
  const jobs = []
  const read = fileReader(async (job) => { jobs.push(job.kind); if (job.kind === 'image') return { jpeg: Uint8Array.from([1, 2, 3]) }; return { text: 'PDF 里的字'.repeat(10), seen: 2, pages: 2 } })
  const bytes = (text) => new TextEncoder().encode(text)
  assert.deepEqual(await read({ name: '笔记.md', bytes: bytes('# 你好') }), { label: '笔记.md', scope: null, jpeg: null, text: '# 你好', note: '共 4 字', warning: null })
  assert.match((await read({ name: 'a.txt', bytes: bytes('password: hunter2222') })).warning, /密码或密钥/)
  assert.equal((await read({ name: 'a.txt', bytes: Uint8Array.from([0x89, 0x50, 0x4E, 0x47]) })).jpeg, 'AQID')
  assert.equal((await read({ name: 'a.pdf', bytes: bytes('%PDF-') })).note, '2 页，共 70 字')
  assert.deepEqual(jobs, ['image', 'pdf'])
  fs.writeFileSync(path.join(root, '.env'), 'A=1')
  for (const [file, reason] of [[{ path: path.join(root, '.env') }, /像是放密钥的文件/], [{ path: root }, /是文件夹/], [{ path: path.join(root, 'none.txt') }, /读不到/], [{ name: 'a.exe', bytes: Uint8Array.from([77, 90, 0, 0]) }, /看不懂/], [{ name: '空.txt', bytes: bytes('') }, /没有文字/]]) {
    await assert.rejects(read(file), reason)
  }
  const locked = fileReader(async () => ({ isLocked: true }))
  await assert.rejects(locked({ name: 'a.pdf', bytes: bytes('%PDF-') }), /加了密码/)
  const crashed = fileReader(async () => { throw new Error('crashed') })
  await assert.rejects(crashed({ name: 'a.pdf', bytes: bytes('%PDF-') }), /打不开/)
})

test('自己的形象：加上、换上桌、换图、删掉，记录留着', async () => {
  const { pet, paths } = makePet()
  const png = fs.readFileSync(new URL('../../app/Assets/Characters/deepseek/stand.png', import.meta.url))
  const id = pet.addPerson({ png, name: '阿橘', brain: { kind: 'claude-code', path: 'C:\\evil.exe' } })
  assert.match(id, /^my-[0-9a-f]{8}$/)
  pet.switchTo(id)
  assert.deepEqual([pet.sheet.name, pet.sheet.brain.path, Math.round(pet.art.ratio * 1000)], ['阿橘', '', 774])
  assert.deepEqual([pet.art.images.peek, pet.art.images.cheer, pet.people.closet(id)], [null, pet.art.images.stand, []])
  assert.match(pet.view().person.portrait, new RegExp(`^/characters/${id}/stand\\.png\\?v=\\d+$`))
  fs.copyFileSync(path.join(paths.characters, id, 'stand.png'), path.join(paths.characters, id, 'cheer.png'))
  pet.refreshArt()
  assert.match(pet.art.images.cheer, /cheer\.png/)
  assert.equal(makePet({ character: id }, { paths }).pet.sheet.name, '阿橘')
  await assert.rejects(pet.removePerson('claude', () => {}), /删不掉/)
  await pet.removePerson(id, async (folder) => fs.rmSync(folder, { recursive: true }))
  assert.deepEqual([pet.config.character, pet.people.has(id)], ['claude', false])
  assert.equal(makePet({ character: id }, { paths }).pet.config.character, 'claude')
})

test('Claude Code 的工具通道：转接脚本能连上，口令不对的连不上，聊天中断后旧连接办不了事', async () => {
  const host = new ToolHost({ run: async ({ name }) => `做了 ${name}` })
  const logs = []
  const pipe = new ToolPipe({ host, relay, program: process.execPath, log: (text) => logs.push(text) })
  assert.equal(pipe.command, null)
  assert.equal(await pipe.open(), true)
  const connect = (env) => {
    const { command, args } = pipe.command
    const child = spawn(command, args, { env: { ...process.env, ...pipe.command.env, ...env } })
    const read = lineReader()
    const replies = []
    child.stdout.on('data', (data) => replies.push(...read(data).map((line) => JSON.parse(line))))
    const closed = new Promise((resolve) => { child.on('close', resolve) })
    const say = (id, method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    const reply = async (id) => { for (let round = 0; round < 200; round += 1) { const found = replies.find((item) => item.id === id); if (found) return found.result; await pause(20) } throw new Error(`没等到 ${id}`) }
    return { child, closed, say, reply }
  }
  const good = connect({})
  good.say(1, 'initialize', {})
  good.say(2, 'tools/call', { name: 'open_app', arguments: { name: '微信' } })
  assert.equal((await good.reply(1)).serverInfo.name, 'desk')
  assert.equal((await good.reply(2)).content[0].text, '做了 open_app')
  const bad = connect({ LINZHUO_TOKEN: '猜的' })
  bad.say(1, 'initialize', {})
  await bad.closed
  host.endSession()
  good.say(3, 'tools/call', { name: 'open_app', arguments: { name: '微信' } })
  assert.match((await good.reply(3)).content[0].text, /聊天已中断/)
  good.child.kill()
  await good.closed
  pipe.close()
  assert.deepEqual(logs, [])
})
