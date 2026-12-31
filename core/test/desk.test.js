import assert from 'node:assert/strict'
import { test } from 'node:test'
import { eventually, fakeShell, makeDesk, pause, temporary } from './helpers.js'

const ask = (desk, title = '写周报', more) => desk.use('start_task', { title, brief: '把这周的事写成一篇' }, more)
const idOf = (reply) => /编号 (t\w+)/.exec(reply.text)[1]
const card = (desk) => desk.view().find((task) => task.ask)?.ask ?? null
const never = () => new Promise(() => {})

test('交代一件事：查东西自己做，写东西等你点头，办完说一声', async () => {
  const { desk, shell, talks } = makeDesk(async (use) => {
    await use('find_files', { name: '周报' })
    const written = await use('add_note', { title: '周报' })
    return `写好了（${written.text}）`
  })
  await desk.start()
  const id = idOf(ask(desk))
  await eventually(() => card(desk), '卡片')
  assert.deepEqual(shell.done.map((job) => job.name), ['find_files'], '没点头之前不能写')
  assert.deepEqual([card(desk).title, desk.view()[0].state], ['写笔记：周报', 'waiting'])
  desk.answer(id, card(desk).id, 'allowed')
  await eventually(() => shell.reports.length, '结果')
  const { step, at, signal, ...how } = shell.done[1].how
  assert.deepEqual(how, { isTainted: false, approved: { title: '写笔记：周报', detail: '周报' }, isAlways: false, title: '写周报', owner: null, place: null })
  assert.ok(step && at && !signal.aborted)
  const [report] = shell.reports
  assert.deepEqual([report.isDone, report.text, report.steps.map((step) => step.label)], [true, '写好了（add_note 好了）', ['正在 find_files', '写笔记：周报']])
  assert.match(talks[0].message, /对方交代的事：写周报/)
  assert.ok(!talks[0].options.tools.definitions.some((tool) => tool.name === 'open_app'), '打开应用这类不在后台做')
  assert.deepEqual(desk.view(), [])
})

test('点了不用：告诉她别再试，也没有动手', async () => {
  const { desk, shell } = makeDesk(async (use) => (await use('add_note', { title: '周报' })).text)
  await desk.start()
  const id = idOf(ask(desk))
  await eventually(() => card(desk), '卡片')
  desk.answer(id, card(desk).id, 'declined')
  await eventually(() => shell.reports.length, '结果')
  assert.match(shell.reports[0].text, /不用.*别再试/)
  assert.deepEqual(shell.done, [])
})

test('你走开了：先放下这件，办后面的；回来一点头就接着办，做过的不重做', async () => {
  const { desk, shell, talks } = makeDesk(async (use, message, count) => {
    if (message.includes('第二件')) return '第二件好了'
    if (count === 1) { await use('cal__list'); await use('add_note', { title: '周报' }); return '不该到这里' }
    return '接着办完了'
  }, { times: { holdMs: 30 } })
  await desk.start()
  const id = idOf(ask(desk, '第一件'))
  ask(desk, '第二件')
  await eventually(() => shell.reports.length === 1, '第二件先办完')
  assert.equal(shell.reports[0].title, '第二件')
  assert.ok(talks[0].isClosed, '放下时要断开模型')
  desk.answer(id, card(desk).id, 'allowed')
  await eventually(() => shell.reports.length === 2, '第一件')
  assert.deepEqual(shell.done.map((job) => job.name), ['cal__list', 'add_note'])
  assert.match(talks.at(-1).message, /做过的步骤[\s\S]*1\. 用 cal__list[\s\S]*2\. 用 add_note[\s\S]*做成了/)
})

test('过期的、乱填的点击不算数', async () => {
  const { desk, shell } = makeDesk((use) => use('add_note', { title: '周报' }))
  await desk.start()
  const id = idOf(ask(desk))
  await eventually(() => card(desk), '卡片')
  for (const [task, call, answer] of [[id, '别的', 'allowed'], ['没有', card(desk).id, 'allowed'], [id, card(desk).id, true]]) desk.answer(task, call, answer)
  await pause(20)
  assert.deepEqual([shell.done, desk.view()[0].state], [[], 'waiting'])
  desk.close()
})

test('在哪一步断电，重新打开都能接上；写东西不会写两遍', async () => {
  // 断在：查东西的时候、等点头的时候、点了头还没写、写到一半、写完还没说完
  for (const place of ['reading', 'asking', 'answered', 'writing', 'talking']) {
    const folder = temporary()
    const dead = fakeShell({ run: async (name, args, how) => {
      if ((place === 'reading' && name === 'cal__list') || (place === 'writing' && name === 'add_note')) return never()
      dead.done.push({ name, args, how })
      return { text: `${name} 好了` }
    } })
    const script = async (use, message) => {
      if (!message.includes('用 cal__list')) await use('cal__list')
      if (!message.includes('用 add_note')) await use('add_note', { title: '周报' })
      return place === 'talking' ? never() : '好了'
    }
    const first = makeDesk(script, { folder, shell: dead, times: { holdMs: place === 'answered' ? 10 : 5000 } })
    await first.desk.start()
    const id = idOf(ask(first.desk))
    if (place === 'reading') await eventually(() => first.desk.view()[0].activity, place)
    else {
      await eventually(() => card(first.desk), place)
      if (place === 'answered') { await pause(40); first.desk.isOpen = false }
      if (place !== 'asking') first.desk.answer(id, card(first.desk).id, 'allowed')
      if (place === 'writing') await eventually(() => first.desk.view()[0].activity === '正在 add_note', place)
      if (place === 'talking') await eventually(() => dead.done.length === 2, place)
    }
    // 断电：旧的那边什么都不再做，直接用同一份记录重新打开
    const shell = fakeShell()
    const second = makeDesk(async (use, message) => { await script(use, message).catch(() => {}); return '好了' }, { folder, shell })
    if (place === 'talking') second.desk.open = () => ({ send: async (message) => { assert.match(message, /用 add_note/); return '好了' }, close() {} })
    await second.desk.start()
    if (['reading', 'asking', 'writing'].includes(place)) {
      await eventually(() => card(second.desk), `${place} 重开后的卡片`)
      assert.equal(card(second.desk).isAgain, place === 'writing', `${place}：断在写的那一下，要说明可能已经写过`)
      second.desk.answer(id, card(second.desk).id, place === 'writing' ? 'declined' : 'allowed')
    }
    await eventually(() => shell.reports.length, `${place} 的结果`)
    const written = [...dead.done, ...shell.done].filter((job) => job.name === 'add_note').length
    assert.equal(written, place === 'writing' ? 0 : 1, place)
    assert.equal(shell.reports[0].isDone, true, place)
    second.desk.close()
  }
})

test('模型没接上话：自己再试两次，还不行才说没办成；你可以让她再试', async () => {
  let isBack = false
  const { desk, shell, talks } = makeDesk(async () => { if (!isBack) throw new Error('断网了'); return '好了' })
  await desk.start()
  const id = idOf(ask(desk))
  await eventually(() => shell.reports.length, '没办成')
  assert.deepEqual([talks.length, shell.reports[0].isDone, shell.reports[0].text], [3, false, '断网了'])
  assert.deepEqual([desk.view()[0].state, desk.view()[0].text], ['failed', '断网了'])
  isBack = true
  desk.retry(id)
  await eventually(() => shell.reports.length === 2, '再试')
  assert.equal(shell.reports[1].isDone, true)
  desk.dismiss(id)
  assert.deepEqual(desk.view(), [])
})

test('模型没配好这种，再试也没用，马上说', async () => {
  const { desk, shell, talks } = makeDesk(async () => '', { shell: fakeShell({ prepare: async () => { throw new Error('还没填密钥') } }) })
  await desk.start()
  const id = idOf(ask(desk))
  await eventually(() => shell.reports.length, '没办成')
  assert.deepEqual([talks.length, shell.reports[0].text], [0, '还没填密钥'])
  desk.dismiss(id)
  assert.deepEqual(desk.view(), [])
})

test('一开始办整个核心就倒下的，重来几次就不试了', async () => {
  const folder = temporary()
  for (let round = 0; round < 3; round += 1) {
    const { desk } = makeDesk(never, { folder })
    await desk.start()
    if (round === 0) ask(desk)
    await pause()
  }
  const last = makeDesk(never, { folder })
  await last.desk.start()
  await eventually(() => last.shell.reports.length, '放弃')
  assert.match(last.shell.reports[0].text, /试了几次/)
})

test('喊停：马上断开，正在做的那步做完也不再接着办', async () => {
  let finish
  const shell = fakeShell({ run: () => new Promise((resolve) => { finish = () => resolve({ text: '查到了' }) }) })
  const { desk, talks } = makeDesk(async (use) => { await use('cal__list'); return '不该说' }, { shell })
  await desk.start()
  const id = idOf(ask(desk))
  await eventually(() => finish, '动手')
  desk.stop(id)
  assert.deepEqual([desk.view(), talks[0].isClosed], [[], true])
  finish()
  await pause(20)
  assert.deepEqual([shell.reports, talks.length], [[], 1])
})

test('关掉再打开：没办完的留着接着办；正做着的那步记下了，不重做', async () => {
  let finish
  const shell = fakeShell({ run: async (name) => { shell.done.push(name); if (!finish) await new Promise((resolve) => { finish = resolve }); return { text: '查到了' } } })
  const { desk } = makeDesk(async (use, message) => { if (!message.includes('查到了')) await use('cal__list'); return '好了' }, { shell })
  await desk.start()
  ask(desk)
  await eventually(() => finish, '动手')
  desk.close()
  finish()
  await pause(20)
  assert.equal(shell.reports.length, 0)
  await desk.start()
  await eventually(() => shell.reports.length, '结果')
  assert.deepEqual(shell.done, ['cal__list'])
})

test('工具次数有上限，到了就让她收尾；收不了尾的停掉', async () => {
  const { desk, shell } = makeDesk(async (use) => {
    for (;;) { const { text, isError } = await use('cal__list'); if (isError) return text }
  })
  await desk.start()
  ask(desk)
  await eventually(() => shell.reports.length, '收尾')
  assert.deepEqual([shell.done.length, shell.reports[0].text.includes('到上限')], [30, true])
  const stubborn = makeDesk(async (use) => { for (;;) await use('cal__list', { bad: true }) })
  await stubborn.desk.start()
  ask(stubborn.desk)
  await eventually(() => stubborn.shell.reports.length, '停掉')
  assert.deepEqual([stubborn.shell.reports[0].isDone, stubborn.shell.done.length], [false, 0])
})

test('办得太久就停下', async () => {
  const { desk, shell } = makeDesk(never, { times: { runMs: 30 } })
  await desk.start()
  ask(desk)
  await eventually(() => shell.reports.length, '停下')
  assert.match(shell.reports[0].text, /半个小时/)
})

test('碰过外来内容之后，后面每一步都带着这个标记，重新打开也在', async () => {
  const seen = []
  const shell = fakeShell({ look: async (name, _args, { isTainted }) => { seen.push([name, isTainted]); return { question: null, activity: name } } })
  const { desk } = makeDesk(async (use) => { await use('find_files'); await use('cal__list'); await use('find_files'); return '好了' }, { shell })
  await desk.start()
  ask(desk)
  await eventually(() => shell.reports.length, '结果')
  assert.deepEqual(seen, [['find_files', false], ['cal__list', false], ['find_files', true]])
  assert.equal(shell.reports[0].isTainted, true)
  ask(desk, '被带偏的', { isTainted: true })
  await eventually(() => shell.reports.length === 2, '结果')
  assert.equal(seen[3][1], true)
})

test('一次要用好几样也一样一样来，不会同时弹两张卡片', async () => {
  const { desk, shell } = makeDesk(async (use) => { await Promise.all([use('add_note', { title: '一' }), use('add_note', { title: '二' })]); return '好了' })
  await desk.start()
  const id = idOf(ask(desk))
  for (const title of ['一', '二']) {
    await eventually(() => card(desk)?.detail === title, title)
    desk.answer(id, card(desk).id, 'allowed')
  }
  await eventually(() => shell.reports.length, '结果')
  assert.deepEqual(shell.done.map((job) => job.args.title), ['一', '二'])
})

test('不给的工具、参数不对的，说清楚，不动手', async () => {
  const { desk, shell } = makeDesk(async (use) => `${(await use('open_app', { name: '微信' })).text}；${(await use('find_files', { bad: true })).text}`)
  await desk.start()
  ask(desk)
  await eventually(() => shell.reports.length, '结果')
  assert.match(shell.reports[0].text, /没有「open_app」.*；没做成：参数不对/)
  assert.deepEqual(shell.done, [])
})

test('每天有上限，过了零点重新算；写得不全的不接', async () => {
  let now = new Date(2027, 0, 5, 12).getTime()
  const { desk } = makeDesk(async () => '好了', { perDay: 2, now: () => now })
  await desk.start()
  assert.equal(desk.use('start_task', { title: '', brief: '写' }).isError, true)
  assert.deepEqual([ask(desk, '一').isError, ask(desk, '二').isError], [false, false])
  assert.match(ask(desk, '三').text, /到上限/)
  now += 86_400_000
  assert.equal(ask(desk, '三').isError, false)
})

test('结果没说出去，下次打开再说一遍', async () => {
  const folder = temporary()
  const { desk, logs } = makeDesk(async () => '好了', { folder, shell: fakeShell({ report: async () => { throw new Error('正在退出') } }) })
  await desk.start()
  ask(desk)
  await eventually(() => logs.some((line) => line.includes('没说出去')), '日志')
  const again = makeDesk(async () => '', { folder })
  await again.desk.start()
  await eventually(() => again.shell.reports.length, '补说')
  assert.equal(again.shell.reports[0].text, '好了')
})

test('聊天里问办到哪了、说不用办了', async () => {
  const { desk } = makeDesk(never)
  await desk.start()
  assert.equal(desk.use('check_tasks', {}).text, '没有交代过的事')
  const [one, two] = [idOf(ask(desk, '第一件')), idOf(ask(desk, '第二件'))]
  await pause()
  assert.match(desk.use('check_tasks', {}).text, new RegExp(`${one}「第一件」正在办\n${two}「第二件」排着队`))
  assert.match(desk.use('stop_task', { id: two }).text, /第二件.*不办了/)
  assert.equal(desk.use('stop_task', { id: two }).isError, true)
  assert.equal(desk.use('别的', {}).isError, true)
  desk.close()
})

test('设置不对、连对话都开不了的，马上说没办成，不白等着重试', async () => {
  const { desk, shell } = makeDesk(async () => '用不到', { open: () => { throw new Error('还没填密钥') } })
  await desk.start()
  desk.use('start_task', { title: '写周报', brief: '写一篇' })
  await eventually(() => shell.reports.length, '结果')
  assert.deepEqual([shell.reports[0].isDone, shell.reports[0].text, shell.prepared], [false, '还没填密钥', 1])
  desk.close()
})

test('卡片放了很久才点头：动手时告诉桌宠她是什么时候提出来的', async () => {
  let time = 1_000_000
  const { desk, shell } = makeDesk(async (use) => { await use('add_note', { title: '周报' }); return '好了' }, { now: () => time })
  await desk.start()
  ask(desk)
  await eventually(() => card(desk), '卡片')
  time += 7_200_000
  desk.answer(desk.view()[0].id, card(desk).id, 'allowed')
  await eventually(() => shell.reports.length, '结果')
  assert.equal(shell.done[0].how.at, 1_000_000)
  desk.close()
})

test('说过“以后都行”的步骤，断在动手那一下也先问你，不悄悄再做一遍', async () => {
  const [folder, card] = [temporary(), { title: '用「日历」的「建日程」', detail: '周会' }]
  const look = async (name) => ({ question: null, activity: '正在建', again: name === 'cal__add' ? card : null })
  const dead = fakeShell({ look, run: (name) => { dead.done.push(name); return never() } })
  const first = makeDesk(async (use) => { await use('cal__add', { title: '周会' }) }, { folder, shell: dead })
  await first.desk.start()
  const id = idOf(ask(first.desk))
  await eventually(() => dead.done.length, '动手')
  // 强行结束：什么都来不及记。换一个从同样的记录读起来
  const { desk, shell } = makeDesk(async () => '建好了', { folder, shell: fakeShell({ look }) })
  await desk.start()
  await eventually(() => desk.view()[0]?.ask, '卡片')
  assert.deepEqual([shell.done, desk.view()[0].ask.title, desk.view()[0].ask.isAgain], [[], card.title, true])
  desk.answer(id, desk.view()[0].ask.id, 'declined')
  await eventually(() => shell.reports.length, '结果')
  assert.deepEqual(shell.done, [])
  first.desk.close()
  desk.close()
})

test('关了又开多少次都不算没办成；中间断一次网照样会再试', async () => {
  let isBroken = false
  const { desk, shell } = makeDesk(async (use, message, count) => {
    if (count <= 5) return never()
    if (!isBroken) { isBroken = true; throw new Error('断网了') }
    return '好了'
  })
  await desk.start()
  ask(desk)
  for (let round = 0; round < 5; round += 1) {
    await eventually(() => desk.view()[0]?.state === 'running', '在办')
    await pause()
    desk.close()
    await pause()
    await desk.start()
  }
  await eventually(() => shell.reports.length, '结果')
  assert.deepEqual([shell.reports[0].isDone, shell.reports[0].text, isBroken], [true, '好了', true])
})

test('喊停、关掉时，正在动手的那步也叫停；只是模型断线的不打断', async () => {
  for (const [stop, isAborted] of [[(desk, id) => desk.stop(id), true], [(desk) => desk.close(), true], [(_desk, _id, fail) => fail(), false]]) {
    let [signal, fail] = []
    const shell = fakeShell({ run: async (_name, _args, how) => { signal = how.signal; return never() } })
    const { desk } = makeDesk((use) => Promise.race([use('cal__list'), new Promise((_resolve, reject) => { fail = () => reject(new Error('断线')) })]), { shell })
    await desk.start()
    const id = idOf(ask(desk))
    await eventually(() => signal, '动手')
    stop(desk, id, fail)
    await pause(20)
    assert.equal(signal.aborted, isAborted)
    desk.close()
  }
})

test('问办到哪了：带回来的有外面的内容时说清楚，没有的不说', async () => {
  const { desk, shell } = makeDesk(async (use, message) => { if (message.includes('看邮件')) await use('mail__list'); return '好了' })
  await desk.start()
  ask(desk, '写周报')
  await eventually(() => shell.reports.length === 1, '第一件')
  assert.equal(desk.use('check_tasks', {}).isOutside, false)
  ask(desk, '看邮件')
  await eventually(() => shell.reports.length === 2, '第二件')
  assert.equal(desk.use('check_tasks', {}).isOutside, true)
})

test('换了角色：各办各的，她手上的先放着，换回来接着办，结果也只说给交代的那位', async () => {
  const [claude, whale] = [{ id: 'claude', name: '小克' }, { id: 'whale', name: '小鲸' }]
  const { desk, shell, talks } = makeDesk(async (use, message, count) => (count === 1 ? never() : `${message.includes('写周报') ? '周报' : '别的'}好了`))
  desk.change({ owner: claude })
  await desk.start()
  ask(desk, '写周报')
  await eventually(() => talks.length === 1, '开始办')
  desk.change({ owner: whale })
  await eventually(() => talks[0].isClosed && desk.view()[0].state === 'away', '放下')
  assert.equal(desk.view()[0].activity, '换回小克再接着办')
  assert.equal(desk.use('check_tasks', {}).text, '没有交代过的事')
  ask(desk, '查资料')
  await eventually(() => shell.reports.length === 1, '新来的办完自己的')
  assert.deepEqual([shell.reports[0].title, shell.reports[0].owner], ['查资料', 'whale'])
  desk.change({ owner: claude })
  await eventually(() => shell.reports.length === 2, '换回来办完')
  assert.deepEqual([shell.reports[1].title, shell.reports[1].text, shell.reports[1].owner], ['写周报', '周报好了', 'claude'])
})

test('桌宠那边已经换了人、还没告诉核心：先放一放，不算没办成', async () => {
  let isAway = true
  const shell = fakeShell()
  const { prepare } = shell
  const { desk } = makeDesk(async () => '好了', { shell: Object.assign(shell, { prepare: async (...values) => (isAway ? { isAway } : prepare(...values)) }) })
  await desk.start()
  ask(desk)
  await pause(5)
  isAway = false
  await eventually(() => shell.reports.length, '结果')
  assert.equal(shell.reports[0].isDone, true)
})

test('太长的不接，不悄悄截掉', async () => {
  const { desk } = makeDesk(never)
  await desk.start()
  assert.match(desk.use('start_task', { title: '周报', brief: '长'.repeat(4001) }).text, /太长/)
  assert.match(desk.use('start_task', { title: '长'.repeat(61), brief: '写' }).text, /太长/)
  assert.deepEqual(desk.view(), [])
})

test('动手时被叫停、说不准做没做成的，接着办时先问，不当成做过', async () => {
  const card = { title: '发消息', detail: '周会改到三点' }
  const [claude, whale] = [{ id: 'claude', name: '小克' }, { id: 'whale', name: '小鲸' }]
  const shell = fakeShell({
    look: async () => ({ question: null, activity: '正在发', again: card }),
    run: (name, _args, { signal }) => new Promise((resolve) => { shell.done.push(name); signal.addEventListener('abort', () => resolve({ text: '中途断了', isError: true, isOutside: true })) }),
  })
  const { desk } = makeDesk(async (use) => { await use('chat__send'); return '好了' }, { shell })
  desk.change({ owner: claude })
  await desk.start()
  ask(desk)
  await eventually(() => shell.done.length, '动手')
  desk.change({ owner: whale })
  await pause()
  desk.change({ owner: claude })
  await eventually(() => desk.view()[0].ask, '卡片')
  assert.deepEqual([desk.view()[0].ask.title, desk.view()[0].ask.isAgain, shell.done.length], ['发消息', true, 1])
  desk.close()
})

test('角色删掉了，她手上的事也不办了；别的角色手上的排在后面，不占自己的名额', async () => {
  const [claude, mine] = [{ id: 'claude', name: '小克' }, { id: 'my-1', name: '阿橘' }]
  const { desk } = makeDesk(never)
  desk.change({ owner: mine, perDay: 100 })
  await desk.start()
  for (let count = 0; count < 10; count += 1) ask(desk, `旧的${count}`)
  desk.change({ owner: claude })
  assert.equal(ask(desk, '新的').isError, false)
  assert.deepEqual([desk.view()[0].title, desk.view().length], ['新的', 11])
  desk.forget('my-1')
  assert.deepEqual(desk.view().map(({ title }) => title), ['新的'])
  desk.close()
})
