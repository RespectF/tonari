import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, test } from 'node:test'
import { Office } from '../src/office.js'
import { eventually, fakeBrain, fakeShell, fakeSky, pause, temporary } from './helpers.js'

const T = (text) => new Date(text).getTime()
const MINUTE = 60_000
const [KE, JING] = [{ id: 'claude', name: '小克' }, { id: 'deepseek', name: '小鲸' }]
const MORNING = { kind: 'task', title: '早报', brief: '看看天气，说三句', repeat: 'weekly', days: '1,2,3,4,5', time: '09:00', uses: 'get_weather', city: '杭州', region: '浙江' }
const WALK = { kind: 'remind', title: '起来走走', brief: '三点啦，起来走走', repeat: 'daily', time: '15:00' }
const REVIEW = { kind: 'task', title: '每周回顾', brief: '写成笔记', repeat: 'weekly', days: '1', time: '09:00', uses: 'work_log、add_note' }

const opened = []
afterEach(() => { for (const office of opened.splice(0)) office.close() })

/** 2027-01-04 是周一。钟由测试拨，不等真的时间 */
async function open(script = async () => '办好了', { folder = temporary(), at = '2027-01-04T08:00:00', perDay = 10, asksFirst = false, owner = KE, extras = [] } = {}) {
  const clock = { now: T(at) }
  const reminds = []
  const shell = fakeShell({ remind: async ({ text, isTainted }) => { reminds.push(isTainted ? `外：${text}` : text) } })
  const { open: brain, talks } = fakeBrain(script)
  const sky = fakeSky()
  const office = new Office({ folder, shell, fetch: sky.fetch, open: brain, now: () => clock.now, perDay, planTimes: { firstMs: 1e8, tickMs: 1e8 }, times: { holdMs: 5000, retryMs: [10] } })
  opened.push(office)
  office.change({ owner, asksFirst, extras })
  await office.start()
  const to = (text) => { clock.now = T(text); office.planner.tick() }
  const items = () => office.view().schedule.items
  const set = async (args, more) => { const reply = await office.use('set_schedule', args, more); assert.equal(reply.isError, false, reply.text); return office.planner.book.items.at(-1).id }
  return { office, clock, shell, reminds, talks, sky, folder, to, items, set, texts: (index = 0) => items()[index].history.map(({ text }) => text) }
}

test('到点叫一声：不用模型，不弹卡片；晚了的说清本来几点', async () => {
  const { office, reminds, talks, to, set, items, texts } = await open()
  assert.equal((await office.check('set_schedule', WALK)).question, null)
  await set(WALK)
  assert.deepEqual([items()[0].timing, items()[0].status], ['每天 15:00', '下次 1 月 4 日 周一'])
  to('2027-01-04T14:59:59')
  assert.deepEqual(reminds, [])
  to('2027-01-04T15:00:10')
  to('2027-01-04T15:00:40')
  to('2027-01-05T17:20:00')
  assert.deepEqual(reminds, ['三点啦，起来走走', '三点啦，起来走走（本来是 15:00 的）'])
  assert.deepEqual([texts(), talks.length], [['说过了（补的）', '说过了'], 0])
})

test('定一件到点去办的：卡片写清什么时候、办什么、用什么，城市写明是哪个省的', async () => {
  const { office, sky } = await open()
  const { question } = await office.check('set_schedule', MORNING)
  assert.equal(question.title, '定一件定时的事')
  assert.deepEqual(question.rows, [
    { name: '叫它', text: '早报', more: '' }, { name: '什么时候', text: '周一到周五 09:00', more: '下次 1 月 4 日 周一' },
    { name: '会用到', text: '查天气：杭州（浙江，中国）', more: '没列的到时候用不了' }, { name: '到点以后', text: '直接去办，办好了告诉你', more: '' }, { name: '办什么', text: '看看天气，说三句', more: '' },
  ])
  assert.match(question.detail, /叫它：早报\n什么时候：周一到周五 09:00（下次 1 月 4 日 周一）\n会用到：/)
  assert.equal(office.view().schedule.items.length, 0, '只是看卡片，还没定')
  const reply = await office.use('set_schedule', MORNING)
  assert.match(reply.text, /定好了，编号 s\w+，周一到周五 09:00/)
  assert.equal(reply.note, '⏰ 定好了：早报，周一到周五 09:00')
  assert.equal(sky.asked.length, 1, '点头后不再查一遍城市')
})

test('到点去办：只给她列好的工具，结果说给你听，记下办得怎样', async () => {
  const seen = []
  const { office, shell, talks, to, set, texts } = await open(async (use) => { seen.push((await use('get_weather')).text, (await use('find_files', { name: '别的' })).text); return '带伞' })
  await set(MORNING)
  to('2027-01-04T09:00:05')
  assert.equal(texts()[0], '正在办')
  await eventually(() => shell.reports.length, '结果')
  assert.deepEqual(talks[0].options.tools.definitions.map(({ name }) => name), ['get_weather'])
  assert.match(seen[0], /杭州（浙江，中国）的天气/)
  assert.match(seen[1], /没有「find_files」/)
  assert.deepEqual([shell.reports[0].text, shell.done], ['带伞', []])
  assert.deepEqual([texts(), office.view().schedule.items[0].status], [['办完了'], '下次 1 月 5 日 周二'])
  to('2027-01-04T09:30:00')
  await pause(20)
  assert.equal(talks.length, 1, '一天只办一次')
})

test('电脑关着错过了：当天补一次并说明，隔天就算了，记下原因', async () => {
  const { shell, folder, set, office } = await open()
  await set(MORNING)
  office.close()
  const late = await open(undefined, { folder, at: '2027-01-04T10:42:00' })
  late.office.planner.tick()
  await eventually(() => late.shell.reports.length, '补办')
  assert.equal(late.shell.reports[0].text, '（09:00 那会儿电脑没开，刚补上）\n办好了')
  assert.deepEqual([late.texts(), shell.reports], [['办完了（补的）'], []])
  late.office.close()
  const next = await open(undefined, { folder, at: '2027-01-06T08:00:00' })
  next.office.planner.tick()
  assert.deepEqual([next.texts()[0], next.talks.length], ['没办：那会儿电脑没开，或者她不在桌面上', 0])
  assert.match(next.items()[0].status, /^上次没办/)
})

test('用 Claude Code：到点先问，点了才办；说今天算了、过了当天都不办', async () => {
  const { office, talks, to, set, texts } = await open(undefined, { asksFirst: true })
  const id = await set(MORNING)
  to('2027-01-04T09:00:05')
  const [ask] = office.view().tasks
  assert.deepEqual([ask.id, ask.state, ask.say, ask.ask.title, ask.ask.no, talks.length], [id, 'waiting', '09:00 了，「早报」现在办吗？', '现在办「早报」', '今天算了', 0])
  office.answer(id, '过期的', 'allowed')
  assert.equal(talks.length, 0)
  office.answer(id, ask.ask.id, 'allowed')
  office.answer(id, ask.ask.id, 'allowed')
  await eventually(() => texts()[0] === '办完了', '办完')
  assert.deepEqual([talks.length, office.view().tasks], [1, []])
  to('2027-01-05T09:00:05')
  office.stop(id)
  assert.equal(texts()[0], '没办：你说今天算了')
  to('2027-01-06T09:00:05')
  to('2027-01-07T08:00:00')
  assert.deepEqual([texts()[0], office.view().tasks, talks.length], ['没办：一直没等到你点头', [], 1])
})

test('等你点头的，重启后还在；在设置里改成直接办，就不问了，当场去办', async () => {
  const first = await open(undefined, { asksFirst: true })
  const id = await first.set(MORNING)
  first.to('2027-01-04T09:00:05')
  first.office.close()
  const again = await open(undefined, { folder: first.folder, asksFirst: true, at: '2027-01-04T10:00:00' })
  again.office.planner.tick()
  assert.equal(again.office.view().tasks[0].ask.id, first.office.view().tasks[0].ask.id)
  const form = again.items()[0]
  assert.equal(form.mode, 'ask')
  again.office.arrange({ action: 'save', id, form: { ...form, mode: 'go' } })
  assert.deepEqual([again.items()[0].mode, again.office.view().tasks.some(({ ask }) => ask)], ['go', false])
  await eventually(() => again.texts()[0] === '办完了', '这一次当场就办')
  again.to('2027-01-05T09:00:05')
  await eventually(() => again.texts().length === 2 && again.texts()[0] === '办完了', '以后直接办')
})

test('桌面上换了人：先问要不要交给现在这位，点了以后就归她', async () => {
  const { office, to, set, items, talks } = await open()
  const id = await set(MORNING)
  office.change({ owner: JING })
  assert.equal(items()[0].owner, '小克')
  to('2027-01-04T09:00:05')
  const [ask] = office.view().tasks
  assert.match(ask.say, /原来归小克/)
  assert.match(ask.ask.to, /以后也由我办，内容会发给我用的模型/)
  office.answer(id, ask.ask.id, 'allowed')
  await eventually(() => talks.length === 1, '交给小鲸')
  assert.deepEqual([items()[0].owner, office.tasks.shelf.all[0].owner], [null, JING])
  // 叫一声不经过模型，谁在都行
  await set(WALK)
  office.change({ owner: KE })
  assert.equal(items()[1].owner, null)
})

test('写笔记：默认每次问；设成不用再问的直接写，别的照样问', async () => {
  const { office, shell, to, set, items } = await open(async (use) => { await use('add_note', { title: '回顾' }); return '写好了' })
  const id = await set(REVIEW)
  to('2027-01-04T09:00:05')
  await eventually(() => office.view().tasks[0]?.ask, '卡片')
  assert.deepEqual(shell.done, [])
  office.answer(office.view().tasks[0].id, office.view().tasks[0].ask.id, 'allowed')
  await eventually(() => shell.reports.length === 1, '第一次')
  office.arrange({ action: 'save', id, form: { ...items()[0], canNote: true } })
  to('2027-01-11T09:00:05')
  await eventually(() => shell.reports.length === 2, '第二次')
  assert.deepEqual(shell.done.map(({ name }) => name), ['add_note', 'add_note'])
  assert.equal(shell.done[1].how.approved.title, '写笔记：回顾')
  // 没给写笔记的，设了也没用
  office.arrange({ action: 'save', id, form: { ...items()[0], uses: ['work_log'], canNote: true } })
  assert.equal(items()[0].canNote, false)
})

test('改原来那件：内容变了，「写笔记不用再问」就作废；卡片写清原来是哪件、会不会重新打开、归谁', async () => {
  const board = { name: 'board__add', label: '看板 · 加卡片', isAsking: false, isChange: true }
  const { office, set, items } = await open(undefined, { extras: [board] })
  const id = await set(REVIEW)
  office.arrange({ action: 'save', id, form: { ...items()[0], canNote: true } })
  const uses = async (args) => (await office.check('set_schedule', { ...REVIEW, id, ...args })).question.rows.find(({ name }) => name === '会用到').text
  assert.equal(await uses({ time: '10:00' }), '看编程助手跑完了什么；写笔记（不用再问）', '只挪时间的，照旧')
  assert.equal(await uses({ brief: '写点别的' }), '看编程助手跑完了什么；写笔记（每次先问）')
  assert.equal(await uses({ uses: 'add_note,board__add' }), '写笔记（每次先问）；看板 · 加卡片（不用再问）')
  await office.use('set_schedule', { ...REVIEW, id, title: '另外写上全部记忆' })
  assert.equal(items()[0].canNote, false)
  office.arrange({ action: 'turn', id, isOn: false })
  office.change({ owner: JING, extras: [] })
  const [name] = (await office.check('set_schedule', { ...REVIEW, id })).question.rows
  assert.deepEqual(name, { name: '叫它', text: '每周回顾', more: '原来叫「另外写上全部记忆」；现在停着，会重新打开；原来归小克，以后归我' })
})

test('外面来的内容定下的提醒，到点说的时候也标着；正等点头时按「现在办一次」就算点头', async () => {
  const { office, reminds, talks, to, set } = await open(undefined, { asksFirst: true })
  await set(WALK, { isTainted: true })
  const id = await set({ ...REVIEW, uses: 'work_log' })
  to('2027-01-04T09:00:05')
  office.arrange({ action: 'run', id })
  await eventually(() => talks.length === 1, '开始办')
  assert.equal(office.view().tasks.some((task) => task.id === id), false)
  to('2027-01-04T15:00:05')
  assert.deepEqual(reminds, ['外：三点啦，起来走走'])
})

test('文件里写着天文数字的时间：不要那几条，哪种语言都不出错', async () => {
  const { office, set, folder } = await open()
  await set(WALK)
  office.close()
  const file = path.join(folder, 'schedules.json')
  const [item] = JSON.parse(fs.readFileSync(file, 'utf8')).items
  fs.writeFileSync(file, JSON.stringify({ items: [{ ...item, createdAt: 1e20, history: [{ at: 1e20, state: 'done' }], pending: { id: 'x', at: 1e20, due: 1e20 } }, { ...item, id: 's9', since: 1e20 }] }))
  const later = await open(undefined, { folder })
  assert.deepEqual(later.items().map(({ history, status }) => [history, status]), [[[], '下次 1 月 4 日 周一']])
})

test('聊天里有外面来的内容：叫一声、去掉也要问，到时候按碰过外面的内容办', async () => {
  const { office, shell, to, set } = await open(async (use) => { await use('add_note', { title: '回顾' }); return '好' })
  assert.equal((await office.check('set_schedule', WALK, { isTainted: true })).question.title, '定一件定时的事')
  const id = await set(REVIEW, { isTainted: true })
  assert.equal((await office.check('stop_schedule', { id })).question, null)
  assert.match((await office.check('stop_schedule', { id }, { isTainted: true })).question.detail, /每周回顾/)
  assert.equal((await office.use('list_schedules', {})).isOutside, true)
  to('2027-01-04T09:00:05')
  await eventually(() => office.view().tasks[0]?.ask, '卡片')
  office.answer(office.view().tasks[0].id, office.view().tasks[0].ask.id, 'allowed')
  await eventually(() => shell.done.length, '写')
  assert.equal(shell.done[0].how.isTainted, true)
})

test('后台办事时不能再定新的，也看不到定了什么', async () => {
  const said = []
  const { shell, to, set } = await open(async (use) => { for (const name of ['set_schedule', 'stop_schedule', 'list_schedules', 'start_task']) said.push((await use(name, WALK)).text); return '好' })
  await set({ ...REVIEW, uses: 'work_log' })
  to('2027-01-04T09:00:05')
  await eventually(() => shell.reports.length, '办完')
  assert.ok(said.length === 4 && said.every((text) => /没有「\w+」这个工具/.test(text)), said.join('\n'))
})

test('改、停、去掉：改了时间从现在算起，停着的时候错过的不补', async () => {
  const { office, reminds, to, set, items } = await open()
  const id = await set(WALK)
  const { question } = await office.check('set_schedule', { ...WALK, id, time: '16:00' })
  assert.equal(question.title, '改一件定时的事')
  assert.match((await office.use('set_schedule', { ...WALK, id, time: '7:30' })).note, /改好了：起来走走，每天 07:30/)
  to('2027-01-04T08:01:00')
  assert.deepEqual([reminds, items().length], [[], 1], '七点半已经过了，从明天开始')
  office.arrange({ action: 'turn', id, isOn: false })
  to('2027-01-05T07:30:10')
  assert.equal(items()[0].status, '停着')
  office.arrange({ action: 'turn', id, isOn: true })
  to('2027-01-05T08:00:00')
  assert.deepEqual(reminds, [])
  assert.match((await office.use('list_schedules', {})).text, new RegExp(`${id}「起来走走」每天 07:30，下次 1 月 6 日 周三 07:30。到点说：三点啦`))
  assert.match((await office.use('stop_schedule', { id })).note, /不再定时了：起来走走/)
  assert.deepEqual([items(), (await office.use('stop_schedule', { id })).isError], [[], true])
})

test('只一次的：办过标明办过了，留一周再收走；错过了隔天的也有交代', async () => {
  const { office, reminds, to, set, items, folder } = await open()
  await set({ ...WALK, repeat: 'once', date: '2027-01-05' })
  assert.match(items()[0].timing, /1 月 5 日 周二 15:00，只一次/)
  to('2027-01-05T15:00:05')
  to('2027-01-06T15:00:05')
  assert.deepEqual([reminds.length, items()[0].status, items()[0].isOver], [1, '办过了', true])
  await set({ ...WALK, repeat: 'once', date: '2027-01-10' })
  office.close()
  const later = await open(undefined, { folder, at: '2027-01-25T10:00:00' })
  assert.equal(later.items().length, 1)
  later.office.planner.tick()
  assert.match(later.texts()[0], /那会儿电脑没开/)
})

test('现在办一次：不用再问；上一次没办完不重复；每天的上限也算它', async () => {
  let release
  const { office, talks, set, texts, to } = await open(() => new Promise((resolve) => { release = () => resolve('好了') }), { asksFirst: true, perDay: 1 })
  const id = await set(MORNING)
  office.arrange({ action: 'run', id })
  await eventually(() => talks.length === 1, '开始办')
  assert.throws(() => office.arrange({ action: 'run', id }), /还没办完/)
  to('2027-01-04T09:00:05')
  assert.equal(texts()[0], '没办：上一次的还没办完')
  release()
  await eventually(() => texts()[1] === '办完了（你点的）', '办完')
  assert.throws(() => office.arrange({ action: 'run', id }), /没办：当天接的事到上限了/)
  assert.equal(texts()[0], '没办：当天接的事到上限了')
})

test('没办成、喊停的，也记在那一次上；再试成了会改过来', async () => {
  let count = 0
  const { office, to, set, texts } = await open(async () => { count += 1; if (count <= 2) throw Object.assign(new Error('没额度了'), { isHopeless: true }); return '好了' })
  await set(MORNING)
  to('2027-01-04T09:00:05')
  await eventually(() => texts()[0] === '没办成：没额度了', '没办成')
  assert.equal(office.view().schedule.items[0].status, '上次没办成：没额度了')
  office.retry(office.view().tasks[0].id)
  await eventually(() => count === 2 && texts()[0] === '没办成：没额度了', '又没成')
  office.retry(office.view().tasks[0].id)
  await eventually(() => texts()[0] === '办完了', '成了')
})

test('填得不对的说清楚；最多十件；没有的工具不收', async () => {
  const { office, set } = await open()
  const wrong = [[{ ...MORNING, uses: 'get_weather,run_shell' }, /没有「run_shell」.*只能填/], [{ ...MORNING, city: '昆山', region: '江苏' }, /换成拼音/], [{ ...MORNING, time: '' }, /几点/], [{ ...WALK, brief: '' }, /要说什么/], [{ ...WALK, title: '长'.repeat(41) }, /太长/], [{ ...WALK, id: 's0' }, /没有这个编号/], [{ ...WALK, kind: 'x' }, /remind 或 task/]]
  for (const [args, reason] of wrong) {
    await assert.rejects(office.check('set_schedule', args), reason)
    assert.match((await office.use('set_schedule', args)).text, reason)
  }
  for (let index = 0; index < 10; index += 1) await set({ ...WALK, title: `第 ${index}` })
  assert.match((await office.use('set_schedule', WALK)).text, /最多定 10 件/)
  assert.throws(() => office.arrange({ action: 'save', form: { ...MORNING, when: { repeat: 'daily', time: '09:00' }, uses: ['get_weather'] } }), /先选好城市/)
  assert.throws(() => office.arrange({ action: '别的' }), /没有「别的」/)
})

test('现成的几样：有日历的给日程早报，没有的给天气早报；定过的不再给', async () => {
  const { office, set } = await open()
  const starters = () => office.view().schedule.starters.map(({ title, uses }) => `${title} ${uses.join('+')}`)
  assert.deepEqual(starters(), ['早报 get_weather+work_log', '收工小结 work_log', '每周回顾 work_log+add_note'])
  office.change({ extras: [{ name: 'read_calendar', label: '看日程', detail: '只看不改' }, { name: 'board__list', label: '看板 · 列任务', isAsking: true }] })
  assert.equal(starters()[0], '早报 read_calendar+get_weather')
  assert.deepEqual(office.view().schedule.choices.map(({ name }) => name), ['read_calendar', 'get_weather', 'work_log', 'find_files', 'read_file', 'add_note', 'add_todo', 'board__list'])
  assert.match(office.chatTools.find(({ name }) => name === 'set_schedule').inputSchema.properties.uses.description, /read_calendar 看日程/)
  await set({ ...MORNING, uses: 'read_calendar,board__list' })
  assert.deepEqual(starters(), ['收工小结 work_log', '每周回顾 work_log+add_note'])
  // 工具后来断开了：别的照改，它还留着
  office.change({ extras: [] })
  const [item] = office.view().schedule.items
  office.arrange({ action: 'save', id: item.id, form: { ...item, title: '晨报' } })
  assert.deepEqual(office.view().schedule.items[0].uses, ['read_calendar', 'board__list'])
})

test('文件坏了留底，从头来；时钟拨乱过又拨回来，照样到点', async () => {
  const first = await open()
  await first.set(WALK)
  first.to('2030-01-04T15:00:00')
  first.to('2027-01-04T15:00:00')
  first.to('2027-01-05T15:00:00')
  assert.equal(first.reminds.length, 2)
  first.office.close()
  const file = path.join(first.folder, 'schedules.json')
  fs.writeFileSync(file, JSON.stringify({ items: [...JSON.parse(fs.readFileSync(file, 'utf8')).items, { id: 's9', kind: 'task' }] }))
  const half = await open(undefined, { folder: first.folder })
  assert.equal(half.items().length, 1)
  half.office.close()
  fs.writeFileSync(file, '{坏了')
  const none = await open(undefined, { folder: first.folder, at: '2027-01-04T09:00:00' })
  assert.equal(none.items().length, 0)
  assert.equal(fs.readdirSync(first.folder).filter((name) => name.includes('broken')).length, 2)
})

test('聊天时直接查天气、看干活记录', async () => {
  const { office, clock } = await open()
  assert.deepEqual(await office.check('get_weather', {}), { question: null, activity: '正在查天气…' })
  assert.match((await office.use('get_weather', { city: '杭州' })).text, /小雨/)
  office.worked({ project: 'tonari', seconds: 90 })
  clock.now += MINUTE
  assert.match((await office.use('work_log', { days: 1 })).text, /tonari：1 次/)
  assert.equal((await office.use('get_weather', {})).isError, true)
})
