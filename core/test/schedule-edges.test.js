import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Office } from '../src/office.js'
import { eventually, fakeBrain, fakeShell, fakeSky, temporary } from './helpers.js'

const T = (text) => new Date(text).getTime()
const [KE, JING] = [{ id: 'claude', name: '小克' }, { id: 'deepseek', name: '小鲸' }]
const WALK = { kind: 'remind', title: '起来走走', brief: '起来走走', repeat: 'daily', time: '15:00' }
const RECAP = { kind: 'task', title: '早报', brief: '看看昨天', repeat: 'daily', time: '09:00', uses: 'work_log' }
const opened = []
afterEach(() => { for (const office of opened.splice(0)) office.close() })

async function open(script, { at = '2027-01-04T08:00:00', perDay = 20, asksFirst = false, isStarted = true } = {}) {
  const clock = { now: T(at) }
  const reminds = []
  const { open: brain, talks } = fakeBrain(script ?? (async () => '好了'))
  const office = new Office({ folder: temporary(), shell: fakeShell({ remind: async ({ text }) => { reminds.push(text) } }), fetch: fakeSky().fetch, open: brain, now: () => clock.now, perDay, planTimes: { firstMs: 1e8, tickMs: 1e8 }, times: { holdMs: 5000, retryMs: [10] } })
  opened.push(office)
  office.change({ owner: KE, asksFirst, extras: [] })
  if (isStarted) await office.start()
  const book = () => office.planner.book.items
  const set = async (args) => { const reply = await office.use('set_schedule', args); assert.equal(reply.isError, false, reply.text); return book().at(-1).id }
  return { office, clock, reminds, talks, book, set, to: (text) => { clock.now = T(text); office.planner.tick() }, item: () => office.view().schedule.items[0], texts: () => office.view().schedule.items[0].history.map(({ text }) => text) }
}
const never = () => new Promise(() => {})

test('一直没办完的，过多少天都不会再接一份；天天跳过的只留一笔', async () => {
  const { office, set, to, texts } = await open(never)
  await set(RECAP)
  for (let day = 4; day <= 28; day += 1) to(`2027-01-${String(day).padStart(2, '0')}T09:00:05`)
  assert.deepEqual([office.tasks.shelf.all.length, texts()], [1, ['没办：上一次的还没办完', '正在办']])
})

test('等点头时改名字：照样等，旧卡片作废；改了时间、关掉的，记一笔不再等', async () => {
  const { office, set, to, item, texts } = await open(undefined, { asksFirst: true })
  const id = await set(RECAP)
  to('2027-01-04T09:00:05')
  const [old] = office.view().tasks
  office.arrange({ action: 'save', id, form: { ...item(), title: '晨报' } })
  const [now] = office.view().tasks
  assert.deepEqual([now.title, now.ask.id === old.ask.id], ['晨报', false])
  office.answer(id, old.ask.id, 'allowed')
  assert.equal(office.view().tasks[0].ask.id, now.ask.id, '点的是旧内容，不算')
  office.arrange({ action: 'save', id, form: { ...item(), when: { repeat: 'daily', time: '10:00' } } })
  assert.deepEqual([office.view().tasks, texts()], [[], ['没办：你改了安排']])
  to('2027-01-04T10:00:05')
  assert.equal(office.view().tasks.length, 1, '改到十点，今天十点还会问')
  office.arrange({ action: 'turn', id, isOn: false })
  assert.deepEqual([office.view().tasks, texts().length], [[], 2])
})

test('你点了现在办、点了头，却接不下：当面说清原因', async () => {
  const { office, set, to, reminds } = await open(undefined, { asksFirst: true, perDay: 1 })
  const id = await set(RECAP)
  assert.deepEqual(office.arrange({ action: 'run', id }), { isAsking: false })
  await eventually(() => office.view().schedule.items[0].history[0].text.startsWith('办完了'), '办完')
  assert.throws(() => office.arrange({ action: 'run', id }), /没办：当天接的事到上限了/)
  to('2027-01-04T09:00:05')
  office.answer(id, office.view().tasks[0].ask.id, 'allowed')
  assert.deepEqual(reminds, ['「早报」没办：当天接的事到上限了'])
})

test('归别的角色的：要看过卡片才算点头；现在办一次也先问', async () => {
  const { office, set } = await open()
  const id = await set(RECAP)
  office.change({ owner: JING })
  assert.deepEqual(office.arrange({ action: 'run', id }), { isAsking: true })
  const [task] = office.view().tasks
  assert.equal(task.needsCard, true)
  assert.match(task.ask.to, /内容会发给我用的模型/)
})

test('往西换了时区，当天同一个钟点不再来一次；改到晚些的照样到点；时钟往前拨了又拨回来也不多办', async () => {
  const zone = process.env.TZ
  try {
    process.env.TZ = 'Asia/Shanghai'
    const { office, set, clock, reminds, item } = await open()
    const id = await set(WALK)
    clock.now = Date.parse('2027-01-04T07:00:05Z'); office.planner.tick()
    process.env.TZ = 'Europe/London'
    clock.now = Date.parse('2027-01-04T15:00:05Z'); office.planner.tick()
    assert.equal(reminds.length, 1)
    office.arrange({ action: 'save', id, form: { ...item(), when: { repeat: 'daily', time: '16:00' } } })
    clock.now = Date.parse('2027-01-04T16:00:05Z'); office.planner.tick()
    clock.now = Date.parse('2027-01-05T16:00:05Z'); office.planner.tick()
    assert.equal(reminds.length, 3)
    // 拨快三小时又拨回来
    clock.now = Date.parse('2027-01-06T16:00:05Z'); office.planner.tick()
    clock.now = Date.parse('2027-01-06T13:00:00Z'); office.planner.tick()
    clock.now = Date.parse('2027-01-06T16:00:10Z'); office.planner.tick()
    assert.equal(reminds.length, 4)
    // 拨快了将近一天，那次在明天，拨回来今天的照样到点
    clock.now = Date.parse('2027-01-08T16:00:05Z'); office.planner.tick()
    clock.now = Date.parse('2027-01-07T15:59:00Z'); office.planner.tick()
    clock.now = Date.parse('2027-01-07T16:00:05Z'); office.planner.tick()
    clock.now = Date.parse('2027-01-08T16:00:05Z'); office.planner.tick()
    assert.equal(reminds.length, 7)
  } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone }
})

test('最多十件：把办过的改成每天也算一件；还没开好就关了的，不再看钟', async () => {
  const { office, set, to } = await open()
  const id = await set({ ...WALK, repeat: 'once', date: '2027-01-04' })
  to('2027-01-04T15:00:05')
  for (let index = 0; index < 10; index += 1) await set({ ...WALK, title: `第 ${index}` })
  assert.throws(() => office.arrange({ action: 'save', id, form: { ...WALK, when: { repeat: 'daily', time: '16:00' } } }), /最多定 10 件/)
  const early = await open(undefined, { isStarted: false })
  early.office.tasks.pipe = { open: async () => {}, close: () => {} }
  const starting = early.office.start()
  early.office.close()
  await starting
  assert.deepEqual(early.office.planner.timers, [])
})
