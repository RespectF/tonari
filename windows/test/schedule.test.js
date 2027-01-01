import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { makePet, pause } from './helpers.js'

const until = async (ready, what = '等到了') => {
  for (let round = 0; round < 400; round += 1) { const value = ready(); if (value) return value; await pause() }
  throw new Error(`没${what}`)
}
const WALK = { kind: 'remind', title: '起来走走', brief: '三点啦，起来走走', repeat: 'daily', time: '15:00' }
const RECAP = { kind: 'task', title: '收工小结', brief: '看今天跑完了什么', repeat: 'daily', time: '18:30', uses: 'work_log' }
const answerWith = (call, act) => { act(call); call.finish() }
const isTask = (call) => call.messages[0].content.includes('你正在后台一个人办')
const opened = []
afterEach(() => { for (const pet of opened.splice(0)) pet.stop() })

/** 钟由测试拨：`at('2027-01-04T15:00:05')` */
function open(config, parts) {
  const made = makePet(config, parts)
  opened.push(made.pet)
  made.pet.start()
  const { planner } = made.pet.tasks.desk ?? {}
  let now = new Date('2027-01-04T08:00:00').getTime()
  if (planner) planner.now = () => now
  return { ...made, planner, at: (text) => { now = new Date(text).getTime(); planner.tick() } }
}

/** 在聊天里说一句，她用 `set_schedule` 定下来 */
async function say({ pet, api }, args, text = '以后帮我') {
  pet.openChat()
  const { length } = api.calls
  pet.send(text)
  answerWith(await until(() => api.calls[length], '收到这句话'), (call) => call.use('set_schedule', args))
}
const spoken = (pet) => pet.history.map(({ text }) => text)

test('聊天里定一个到点叫一声的：直接定好，留一行；到点冒泡，安静的时候也响', async () => {
  const made = open({ quiet: true })
  const { pet, api, at } = made
  await say(made, WALK)
  answerWith(await until(() => api.calls[1]), (call) => call.say('定好了'))
  await until(() => !pet.isReplying)
  assert.equal(pet.ask, null)
  assert.ok(spoken(pet).includes('⏰ 定好了：起来走走，每天 15:00'))
  pet.closeBubble()
  at('2027-01-04T15:00:05')
  assert.deepEqual([pet.bubble.text, spoken(pet).at(-1)], ['⏰ 三点啦，起来走走', '⏰ 三点啦，起来走走'])
})

test('到点去办的先弹卡片：点不用就没定；点了好，到点自己办，办好冒泡', async () => {
  const made = open()
  const { pet, api, at } = made
  await say(made, RECAP)
  const card = await until(() => pet.ask, '等到卡片')
  assert.deepEqual([card.title, card.yes, card.rows.map(({ name }) => name)], ['定一件定时的事', '好，定下', ['叫它', '什么时候', '会用到', '到点以后', '办什么']])
  pet.answer(false, card.id)
  assert.match(JSON.stringify((await until(() => api.calls[1])).messages.at(-1)), /不用/)
  assert.deepEqual(pet.tasks.schedule.items, [])
  api.calls[1].finish()
  await until(() => !pet.isReplying)
  await say(made, RECAP)
  pet.answer(true, (await until(() => pet.ask, '第二张卡片')).id)
  answerWith(await until(() => api.calls[3]), (call) => call.say('定好了'))
  await until(() => !pet.isReplying)
  pet.tasks.worked({ project: 'tonari', seconds: 600 })
  pet.closeBubble()
  at('2027-01-04T18:30:05')
  const task = await until(() => api.calls.find(isTask), '开始办')
  assert.deepEqual(task.tools.map((tool) => tool.function.name), ['work_log'])
  answerWith(task, (call) => call.say('今天跑完一件'))
  await until(() => pet.bubble.text === '今天跑完一件', '冒泡')
  assert.equal(pet.tasks.schedule.items[0].history[0].text, '办完了')
})

test('用 Claude Code：到点先冒泡问，点一下气泡就去办；点叉的，聊天里还能点；安静的时候只在聊天里', async () => {
  const made = open({ changes: { claude: { brain: { kind: 'claude-code', model: 'sonnet', path: '/没有这个程序', baseURL: '' } } } })
  const { pet, at } = made
  pet.tasks.arrange({ action: 'save', form: { kind: 'task', title: '收工小结', brief: '看看', when: { repeat: 'daily', time: '18:30' }, uses: ['work_log'], mode: 'ask' } })
  at('2027-01-04T18:30:05')
  await until(() => pet.bubble.goes, '冒泡')
  assert.equal(pet.view().text, '18:30 了，「收工小结」现在办吗？')
  assert.equal(pet.tasks.isBusy, false)
  pet.closeBubble()
  pet.openChat()
  assert.deepEqual([pet.view().tasks[0].ask.title, pet.view().status], ['现在办「收工小结」', '等你点头'])
  pet.closeBubble()
  at('2027-01-05T18:30:05')
  await until(() => pet.bubble.goes, '第二天又冒泡')
  pet.tapSpeech()
  assert.equal(pet.bubble.mode, 'chat')
  await until(() => /^没办成/.test(pet.tasks.schedule.items[0].history[0].text), '去办了，程序找不到')
  pet.closeBubble()
  pet.update({ quiet: true })
  at('2027-01-06T18:30:05')
  assert.ok(await until(() => pet.tasks.needsYou))
  await pause(20)
  assert.equal(pet.bubble.mode, 'hidden')
})

test('换了角色、换了模型，马上照新的来；关了「在后台办」就都停着', async () => {
  const { pet } = open()
  pet.tasks.arrange({ action: 'save', form: { kind: 'task', title: '小结', brief: '看看', when: { repeat: 'daily', time: '18:30' }, uses: [], mode: 'go' } })
  const seen = () => { const { asksFirst, items: [item] } = pet.tasks.schedule; return [asksFirst, item.mode, item.owner] }
  assert.deepEqual(seen(), [false, 'go', null])
  pet.reshape('claude', { brain: { kind: 'claude-code', model: '', path: '', baseURL: '' } })
  assert.deepEqual(seen(), [true, 'ask', null], '没特意选过直接办的，跟着模型变')
  pet.switchTo('deepseek')
  assert.equal(seen()[2], '小克')
  let count = 0
  pet.on('schedule', () => { count += 1 })
  pet.update({ tasks: false })
  assert.deepEqual([pet.tasks.schedule, count], [null, 1])
  assert.throws(() => pet.tasks.arrange({ action: 'remove', id: 's1' }), /关着/)
  assert.equal(pet.chat.definitions().some(({ name }) => ['set_schedule', 'get_weather'].includes(name)), false)
})
