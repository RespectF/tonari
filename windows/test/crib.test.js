import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, test } from 'node:test'
import { KINDS, LEVELS, ShapeError, augmentBook, findHeroes, heroBook, initials, makeSheet, pickHero, readable, tidyVersion } from '../src/core/crib.js'
import { itemBook, makeBuilds, readableBuilds } from '../src/core/crib-items.js'
import { readWhy, unexplained, whyQuestion } from '../src/core/crib-why.js'
import { setLanguage } from '../src/core/lang.js'
import { Aramkit } from '../src/main/aramkit.js'
import { MatchWatch } from '../src/main/match.js'
import { fakeSite, heroes, augments, builds, items, numbers } from './crib-data.js'
import { finishAll, makePet, pause, temporary } from './helpers.js'

afterEach(async () => { setLanguage('zh-Hans'); await finishAll() })
const settle = async (isDone) => { for (let i = 0; i < 400 && !isDone(); i += 1) await pause(5); assert.ok(isDone(), '等太久了') }
const book = augmentBook(augments)

test('找英雄：名字、俗称、英文名、拼音首字母都认，不清楚就都给出来', () => {
  const list = heroBook(heroes, 'zh-Hans')
  const names = (typed) => pickHero(list, typed).map((hero) => hero.name)
  for (const typed of ['阿狸', '狐狸', 'ahri', 'AL', ' 九尾妖狐 ']) assert.deepEqual(names(typed), ['阿狸'], typed)
  assert.deepEqual([names('mft'), names('石头人')], [['墨菲特'], ['墨菲特']])
  assert.deepEqual([names('亚').sort(), names('没这人'), names('  ')], [['亚托克斯', '亚索'].sort(), [], []])
  assert.equal(findHeroes(list, '亚索')[0].hero.name, '亚索')
  assert.deepEqual([initials('蕾欧娜'), initials('阿狸'), initials('Ahri')], ['lon', 'al', ''])
  // 繁体和英文的资料里，平时叫的名字在 name 里
  assert.equal(heroBook({ 103: { name: '阿璃', title: '九尾妖狐', riotId: 'Ahri' } }, 'zh-Hant')[0].name, '阿璃')
})

test('排小抄：按颜色和第几次分开，场数少的不会冒头，到时候出不来的、下架的不列', () => {
  const sheet = makeSheet(numbers(103), 103, book)
  assert.deepEqual(sheet.stages[0].gold, { good: [11, 12], more: [13, 14, 15], bad: [] }, '不满 10 个就往下补，场数太少的排最后，补进来的不再写绕开')
  assert.deepEqual(LEVELS, [1, 7, 11, 15])
  assert.deepEqual([sheet.stages[0].silver.good, sheet.stages[3].silver.good], [[21], []], '21 号只在前两次出现')
  assert.ok(!JSON.stringify(sheet).includes('99'), '下架的不列')
  assert.deepEqual(sheet.pairs, [[11, 31]], '场数太少的、重复出现的不算')
  assert.equal(sheet.stages.length, 4)
})

test('小抄里任何地方都没有胜率和场数', () => {
  const sheet = makeSheet(numbers(103), 103, book)
  assert.doesNotMatch(JSON.stringify(sheet), /rate|lift|count|0\.\d/i)
  assert.deepEqual(Object.keys(readable(sheet, book).stages[0].gold.good[0]), ['name', 'why'])
})

test('推荐出装：好的在前，只差一件的、没什么人用的不列，下架的装备不写', () => {
  const made = makeBuilds(builds, itemBook(items))
  assert.deepEqual(made.map(({ core }) => core), [[6676, 3031, 3036], [3032, 3085, 3031]])
  assert.deepEqual({ ...made[0], core: null }, { start: [1036, 1001], boots: 3006, core: null, later: [6333, 3072] })
  assert.doesNotMatch(JSON.stringify(made), /rate|count|0\.\d/i, '不留胜率和场数')
  assert.deepEqual(readableBuilds(made, itemBook(items))[0].boots, [{ id: 3006, name: '战靴', why: '战靴的效果' }])
})

test('出装的资料读不懂就当没有，海克斯照样排', () => {
  for (const raw of [undefined, null, {}, { filtered: { archetypes: 'x' } }, { filtered: { archetypes: [{ profiles: [null, { sampleCount: 9e5, winRate: 0.5 }] }] } }]) assert.deepEqual(makeBuilds(raw, itemBook(items)), [])
  assert.deepEqual(makeBuilds(builds, {}), [])
  assert.throws(() => itemBook([]), ShapeError)
  const { builds: none, stages } = makeSheet({ ...numbers(103), builds: undefined }, 103, book, itemBook(items))
  assert.deepEqual([none, stages.length], [[], 4])
})

test('每格至少推荐 10 个：够好的不满就用其次补齐，多的最多 12 个，和绕开不重复', () => {
  const made = (good, total = 30) => {
    const many = Object.fromEntries(Array.from({ length: total }, (_, i) => [i + 1, { name: `海克斯${i}`, rarity: 'gold', availability: 'available', tooltip: {} }]))
    const rows = Array.from({ length: total }, (_, i) => ({ id: i + 1, sampleCount: 1e5, winRate: i < good ? 0.6 : i < 17 ? 0.355 - i / 1e5 : 0.3 }))
    return makeSheet({ champion: { id: 1 }, augments: { all: [], stages: { 1: rows, 2: rows, 3: rows, 4: rows } } }, 1, augmentBook(many)).stages[0].gold
  }
  const sizes = ({ good, more, bad }) => [good.length, more.length, bad.length]
  assert.deepEqual([sizes(made(15)), sizes(made(3)), sizes(made(3, 7))], [[12, 0, 12], [3, 7, 12], [3, 4, 0]])
  const { good, more, bad } = made(3)
  assert.equal(new Set([...good, ...more, ...bad]).size, 22)
  assert.deepEqual(more, [4, 5, 6, 7, 8, 9, 10], '补的也按先后')
})

test('对方换了写法就说看不懂，不硬排', () => {
  for (const raw of [null, {}, { champion: { id: 7 } }, { ...numbers(103), augments: { stages: { 1: [], 2: [], 3: [], 4: [] } } }, { ...numbers(103), augments: { stages: {} } }]) assert.throws(() => makeSheet(raw, 103, book), ShapeError)
  for (const raw of [null, [], {}, { 1: { name: '' } }]) { assert.throws(() => augmentBook(raw), ShapeError); assert.throws(() => heroBook(raw, 'zh-Hans'), ShapeError) }
  const version = (more) => ({ latest: '16.24', versions: [{ version: '16.24', dataPath: 'data/16.24-a', resourcePath: 'resources/16.24-b', dataDate: '2026-12-31', ...more }] })
  assert.equal(tidyVersion(version()).date, '2026-12-31')
  for (const more of [{ dataPath: 'data/../../api' }, { dataPath: 'https://evil.example/x' }, { resourcePath: '/etc' }, { dataDate: '昨天' }, { dataPath: undefined }]) assert.throws(() => tidyVersion(version(more)), ShapeError)
})

test('理由：只认问过的编号，提到胜率的不要，太长的截断', () => {
  const sheet = makeSheet(numbers(103), 103, book)
  const ids = unexplained(sheet, book, { 11: '写过了' })
  assert.ok(!ids.includes(11) && ids.includes(12))
  const asked = whyQuestion({ hero: { name: '阿狸', title: '九尾妖狐' }, sheet, augments: book, ids })
  assert.match(asked, /12\|黄金\|/)
  assert.match(asked, /全部优先的：.*黄金丁/, '补进来的也写理由')
  assert.doesNotMatch(asked, /0\.\d|sampleCount/)
  const { why, direction } = readWhy(`好的：\n12|技能转得更快\n- 21｜胜率很高\n31|${'长'.repeat(200)}\n777|没问过的\n0|挑加伤害的`, ids)
  assert.deepEqual([Object.keys(why), why[12], direction], [['12', '31'], '技能转得更快', '挑加伤害的'])
  assert.ok([...why[31]].length <= 48)
  assert.deepEqual(readWhy('今天天气不错', ids), { why: {}, direction: '' })
})

test('取数据：翻到哪个取哪个，同一版不重复取；不碰 /api/，存下来的没有胜率', async () => {
  const { crib: folder } = temporary()
  const site = fakeSite()
  let now = 1e12
  const kit = () => new Aramkit({ folder, fetch: site.fetch, log: () => {}, now: () => now })
  const names = await kit().book('zh-Hans')
  await Promise.all([kit().hero(103, names), kit().hero(103, names)].map((work) => work))
  assert.equal(site.asked.filter((url) => url.endsWith('/103.json')).length, 2, '两个实例各取一次')
  const count = site.asked.length
  const made = await kit().hero(103, await kit().book('zh-Hans'))
  assert.deepEqual([site.asked.length, made.date, made.isOld], [count, '2026-12-31', false], '存过的不再取')
  assert.ok(site.asked.every((url) => url.startsWith('https://data.aramkit.cn/') && !url.includes('/api/') && !url.includes('157')))
  assert.doesNotMatch(fs.readdirSync(folder).map((name) => fs.readFileSync(path.join(folder, name), 'utf8')).join(''), /winRate|sampleCount/)
  now += 7 * 3_600_000
  site.publish('16.24-new', '2027-01-02')
  const fresh = await kit().hero(103, await kit().book('zh-Hans'))
  assert.equal(fresh.date, '2027-01-02')
  assert.equal(fs.readdirSync(folder).filter((name) => name.startsWith('hero-')).length, 1, '新的盖掉旧的')
})

test('装备资料没拿到：海克斯照样翻，歇一会儿再补上出装', async () => {
  const site = Object.assign(fakeSite(), { hasItems: false })
  let now = 1e12
  const { crib: folder } = temporary()
  const turn = async () => { const book = await kit.book('zh-Hans'); return (await kit.hero(103, book)).sheet }
  const kit = new Aramkit({ folder, fetch: site.fetch, log: () => {}, now: () => now })
  const first = await turn()
  assert.deepEqual([first.stages.length, first.builds], [4, null])
  const count = site.asked.length
  site.hasItems = true
  await turn()
  assert.equal(site.asked.length, count, '刚没拿到，先不再问')
  now += 4 * 60_000
  assert.equal((await turn()).builds.length, 2)
  assert.deepEqual(site.asked.slice(count).map((url) => url.split('/').at(-1)), ['items.json', '103.json'], '只补缺的')
})

test('上一版存下来的没有出装：断网时照样能翻，连上了补齐', async () => {
  const site = fakeSite()
  let now = 1e12
  const { crib: folder } = temporary()
  const kit = new Aramkit({ folder, fetch: site.fetch, log: () => {}, now: () => now })
  await kit.hero(103, await kit.book('zh-Hans'))
  const rewrite = (name, change) => { const file = path.join(folder, `${name}.json`); fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8'))))) }
  rewrite('names-zh-Hans', ({ items: _items, ...rest }) => rest)
  rewrite('hero-103', ({ sheet: { builds: _builds, ...sheet }, ...rest }) => ({ ...rest, sheet }))
  site.mode = 'offline'
  now += 7 * 3_600_000
  const old = await kit.hero(103, await kit.book('zh-Hans'))
  assert.deepEqual([old.sheet.stages.length, old.isOld], [4, true])
  site.mode = 'online'
  now += 7 * 3_600_000
  assert.equal((await kit.hero(103, await kit.book('zh-Hans'))).sheet.builds.length, 2)
})

test('旧排法存下来的小抄：连上网重新排，断网时照样能看', async () => {
  const site = fakeSite()
  let now = 1e12
  const { crib: folder } = temporary()
  const kit = new Aramkit({ folder, fetch: site.fetch, log: () => {}, now: () => now })
  const names = await kit.book('zh-Hans')
  await kit.hero(103, names)
  const file = path.join(folder, 'hero-103.json')
  const { rule: _rule, ...old } = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...old, sheet: { ...old.sheet, stages: old.sheet.stages.map((stage) => Object.fromEntries(Object.entries(stage).map(([kind, { good, bad }]) => [kind, { good, bad }]))) } }))
  now += 7 * 3_600_000
  site.mode = 'offline'
  const stale = await kit.hero(103, names)
  assert.deepEqual([stale.isOld, readable(stale.sheet, names.augments).stages[0].gold.more], [true, []])
  assert.ok(unexplained(stale.sheet, names.augments, {}).includes(11))
  site.mode = 'online'
  now += 4 * 60_000
  assert.deepEqual((await kit.hero(103, names)).sheet.stages[0].gold.more, [13, 14, 15])
})

test('同时要同一份只问一次', async () => {
  const site = fakeSite()
  const kit = new Aramkit({ folder: temporary().crib, fetch: site.fetch, log: () => {} })
  await Promise.all([kit.book('zh-Hans'), kit.book('zh-Hans')])
  assert.equal(site.asked.filter((url) => url.endsWith('versions.json')).length, 1)
})

test('断网：翻过的用旧的并说一声，没翻过的说没连上；换了写法另说', async () => {
  const site = fakeSite()
  const { pet } = makePet({ crib: true }, { outsideFetch: site.fetch })
  await pet.openCrib(103)
  assert.deepEqual([pet.view().crib.sheet.name, pet.view().crib.sheet.isOld, pet.view().crib.trouble], ['阿狸', false, null])
  site.mode = 'offline'
  pet.crib.site.now = () => Date.now() + 1e8
  await pet.openCrib(103)
  assert.equal(pet.view().crib.sheet.isOld, true)
  await pet.openCrib(157)
  assert.deepEqual([pet.view().crib.sheet, pet.view().crib.trouble, pet.view().crib.hero.name], [null, 'offline', '亚索'])
  site.mode = 'changed'
  await pet.openCrib(157)
  assert.equal(pet.view().crib.trouble, 'changed')
  pet.stop()
})

test('理由写好就换上，每个版本只写一次；写不成就显示原来的说明', async () => {
  const site = fakeSite()
  const { pet, api } = makePet({ crib: true }, { outsideFetch: site.fetch })
  const why = () => pet.view().crib.sheet.stages[0].gold.good[0].why
  await pet.openCrib(103)
  assert.deepEqual([why(), pet.view().crib.isWriting], ['黄金甲的效果', true], '先显示原说明')
  await settle(() => api.calls.length === 1)
  assert.equal(api.calls[0].tools, undefined, '写理由时不给工具')
  api.calls[0].say('11|技能转得快\n0|挑加伤害的')
  api.calls[0].finish()
  await settle(() => why() === '技能转得快')
  assert.deepEqual([pet.view().crib.sheet.direction, pet.view().crib.isWriting], ['挑加伤害的', false])
  // 还有几个没写到的，下次翻到只补这几个
  await pet.openCrib(103)
  await settle(() => api.calls.length === 2)
  assert.doesNotMatch(api.calls[1].messages[1].content, /^11\|/m)
  pet.stop()
})

test('聊天里说玩谁：小抄放进聊天，她看不到内容；说不清就先问', async () => {
  const site = fakeSite()
  const { pet, api } = makePet({ crib: true }, { outsideFetch: site.fetch })
  pet.openChat()
  const sending = pet.send('这把海克斯大乱斗玩狐狸')
  await settle(() => api.calls.length === 1)
  assert.ok(api.calls[0].tools.some((tool) => tool.function.name === 'open_crib'))
  api.calls[0].use('open_crib', { hero: '阿狸' })
  api.calls[0].finish()
  const chat = () => api.calls.find((call) => call.messages.some((item) => item.role === 'tool'))
  await settle(chat)
  const told = chat().messages.find((item) => item.role === 'tool').content
  assert.match(told, /「阿狸」的小抄已经放在聊天里/)
  assert.doesNotMatch(told, /黄金甲|棱彩/)
  assert.equal(pet.chat.hasOutsideContent, false)
  chat().say('翻好了')
  chat().finish()
  await sending
  assert.deepEqual(pet.history.map((item) => item.crib ?? item.text), ['这把海克斯大乱斗玩狐狸', 103, '翻好了'])
  assert.match((await pet.host.call('open_crib', { hero: '亚' }, pet.host.ticket)).text, /亚托克斯、亚索|亚索、亚托克斯/)
  assert.match((await pet.host.call('open_crib', { hero: '路人甲' }, pet.host.ticket)).text, /没有这个英雄/)
  assert.match((await pet.host.call('open_crib', {}, pet.host.ticket)).text, /缺少参数/)
  pet.stop()
})

test('默认关：没有工具、不看进程、不联网；关掉就收走桌面上的便签', async () => {
  const site = fakeSite()
  let looks = 0
  const { pet, api } = makePet({}, { outsideFetch: site.fetch, lookForMatch: async () => { looks += 1; return true } })
  pet.start()
  const sending = pet.send('这把玩狐狸')
  await settle(() => api.calls.length === 1)
  assert.ok(!api.calls[0].tools.some((tool) => tool.function.name === 'open_crib'))
  api.calls[0].finish()
  await sending
  await pause(1200)
  assert.deepEqual([looks, site.asked.length, pet.match.isPlaying], [0, 0, false])
  pet.openCrib(103)
  assert.deepEqual([pet.bubble.mode, site.asked.length], ['chat', 0])
  pet.update({ crib: true })
  await pet.openCrib(103)
  pet.crib.pin(true)
  assert.equal(pet.noteView().sheet.name, '阿狸')
  pet.update({ crib: false })
  assert.deepEqual([pet.noteView(), pet.bubble.mode], [null, 'hidden'])
  pet.stop()
})

test('对局中：不主动出声、躲到边上、不看屏幕；打完出来提一句', async () => {
  let isPlaying = false
  const { pet, api } = makePet({ crib: true, autoHide: false }, { outsideFetch: fakeSite().fetch, lookForMatch: async () => isPlaying })
  const tick = async () => { pet.match.last = -Infinity; await pet.match.tick(Date.now(), pet.config.crib) }
  await tick()
  assert.equal(pet.isHushed, false)
  isPlaying = true
  await tick()
  assert.deepEqual([pet.isHushed, pet.docked, pet.view().isPlaying], [true, true, true])
  assert.equal(pet.look.isStill, true, '对局里动画停下')
  pet.tasks.emit('needsYou', { id: 'x', title: '写周报', ask: { id: 'y' } })
  assert.equal(pet.bubble.mode, 'hidden')
  pet.openChat()
  await pet.takePeek('window')
  assert.deepEqual([pet.view().peek, pet.view().notice.text], [null, '对局里我不看屏幕，打完再给我看'])
  const sending = pet.send('这三张选哪个')
  await settle(() => api.calls.length === 1)
  assert.match(api.calls[0].messages.at(-1).content, /不替对方挑海克斯/)
  api.calls[0].finish()
  await sending
  pet.closeBubble()
  isPlaying = false
  await tick()
  assert.deepEqual([pet.isHushed, pet.docked, pet.bubble.text], [false, false, '打完啦？刚才攒了几件事，点开看看'])
  assert.equal(pet.look.isStill, false)
  pet.stop()
})

test('小抄关着，对局里一样不看屏幕；定好的提醒照样响', async () => {
  const { pet } = makePet({}, { lookForMatch: async () => true })
  pet.openChat()
  await pet.takePeek('screen')
  assert.equal(pet.view().peek, null)
  pet.stop()
})

test('开局后便签内容不变：理由写好了，打完再换上', async () => {
  let isPlaying = false
  const { pet, api } = makePet({ crib: true }, { outsideFetch: fakeSite().fetch, lookForMatch: async () => isPlaying })
  await pet.openCrib(103)
  pet.crib.pin(true)
  await settle(() => api.calls.length === 1)
  isPlaying = true
  await pet.match.tick(Date.now(), true)
  const before = JSON.stringify(pet.noteView())
  api.calls[0].say('11|技能转得快')
  api.calls[0].finish()
  await settle(() => !pet.crib.writing.size)
  assert.equal(JSON.stringify(pet.noteView()), before)
  isPlaying = false
  pet.match.last = -Infinity
  await pet.match.tick(Date.now(), true)
  await settle(() => pet.noteView().sheet.stages[0].gold.good[0].why === '技能转得快')
  pet.stop()
})

test('连着翻两位，后一位说了算；换语言手上的作废', async () => {
  const { pet } = makePet({ crib: true }, { outsideFetch: fakeSite().fetch })
  await Promise.all([pet.openCrib(103), pet.openCrib(157)])
  assert.equal(pet.view().crib.sheet.name, '亚索')
  await pet.openCrib()
  assert.deepEqual([pet.view().crib.heroes.length, pet.view().crib.recent.includes(157)], [4, true])
  pet.update({ language: 'en' })
  assert.deepEqual([pet.crib.now.sheet, pet.bubble.mode], [null, 'hidden'])
  pet.stop()
})

test('看是不是在打游戏：隔一阵看一次，关了就不算', async () => {
  let looks = 0
  const watch = new MatchWatch({ look: async () => { looks += 1; if (looks === 1) throw new Error('没权限'); return true } })
  await watch.tick(0, true)
  await watch.tick(5000, true)
  assert.deepEqual([looks, watch.isPlaying], [1, false])
  await watch.tick(10_000, true)
  assert.equal(watch.isPlaying, true)
  await watch.tick(11_000, false)
  assert.deepEqual([looks, watch.isPlaying], [2, false])
})

test('对局里偶尔看不了进程，不当成打完；一直看不了才算', async () => {
  let answer = true
  const { pet } = makePet({ crib: true }, { outsideFetch: fakeSite().fetch, lookForMatch: async () => { if (answer === null) throw new Error('超时'); return answer } })
  const tick = async () => { pet.match.last = -Infinity; await pet.match.tick(Date.now(), true) }
  await tick()
  answer = null
  await tick()
  assert.equal(pet.match.isPlaying, true)
  pet.openChat()
  await pet.takePeek('window')
  assert.equal(pet.view().peek, null)
  for (let i = 0; i < 6; i += 1) await tick()
  assert.equal(pet.match.isPlaying, false)
  pet.stop()
})

test('对局里取下再翻同一位，还是开局前那张', async () => {
  let isPlaying = false
  const { pet, api } = makePet({ crib: true }, { outsideFetch: fakeSite().fetch, lookForMatch: async () => isPlaying })
  await pet.openCrib(103)
  const before = JSON.stringify(pet.view().crib.sheet)
  await settle(() => api.calls.length === 1)
  isPlaying = true
  await pet.match.tick(Date.now(), true)
  assert.equal(pet.bubble.mode, 'hidden', '面板收起来，不盖着游戏')
  api.calls[0].say('11|技能转得快')
  api.calls[0].finish()
  await settle(() => !pet.crib.writing.size)
  await pet.openCrib(103)
  assert.equal(JSON.stringify(pet.view().crib.sheet), before)
  pet.stop()
})

test('取到一半关掉：后面的不再联网，也不用模型', async () => {
  const site = fakeSite()
  const { pet, api } = makePet({ crib: true }, { outsideFetch: site.fetch })
  const opening = pet.openCrib(103)
  pet.update({ crib: false })
  await opening
  await pause(20)
  assert.ok(!site.asked.some((url) => url.includes('champion-details')))
  assert.deepEqual([api.calls.length, pet.crib.site.recent, pet.crib.now.sheet], [0, [], null])
  pet.stop()
})

test('对局里关掉开关：不说打完了；面板开着时响提醒，不抢游戏的键盘', async () => {
  const { pet } = makePet({ crib: true }, { outsideFetch: fakeSite().fetch, lookForMatch: async () => true })
  await pet.match.tick(Date.now(), true)
  pet.tasks.emit('needsYou', { id: 'x', title: '写周报', ask: { id: 'y' } })
  assert.equal(pet.isHolding, true)
  await pet.openCrib(103)
  pet.errands.due = () => [{ text: '关火' }]
  pet.start()
  await settle(() => pet.bubble.mode === 'chat')
  assert.equal(pet.bubble.isQuiet, true)
  pet.errands.due = () => []
  pet.closeBubble()
  pet.update({ crib: false })
  await pet.match.tick(Date.now(), false)
  assert.deepEqual([pet.match.isPlaying, pet.bubble.mode, pet.isHolding], [false, 'hidden', false])
  pet.stop()
})

test('网站连不上时歇一会儿，不每翻一位都去问', async () => {
  const site = fakeSite()
  let now = 1e12
  const kit = new Aramkit({ folder: temporary().crib, fetch: site.fetch, log: () => {}, now: () => now })
  await kit.hero(103, await kit.book('zh-Hans'))
  now += 7 * 3_600_000
  site.mode = 'offline'
  const count = site.asked.length
  const made = await kit.hero(103, await kit.book('zh-Hans'))
  assert.deepEqual([site.asked.length - count, made.isOld], [1, true])
  await kit.hero(103, await kit.book('zh-Hans'))
  assert.equal(site.asked.length - count, 1)
  now += 4 * 60_000
  site.mode = 'online'
  assert.equal((await kit.hero(103, await kit.book('zh-Hans'))).isOld, false)
})

test('点了看一眼又马上收起聊天：不拍', async () => {
  const { pet } = makePet({}, { lookForMatch: async () => { await pause(10); return false } })
  pet.openChat()
  const peeking = pet.takePeek('window')
  pet.closeBubble()
  await peeking
  assert.deepEqual([pet.view().peek, pet.chat.desk.isBusy], [null, false])
  pet.stop()
})

test('颜色就这三种', () => assert.deepEqual(KINDS, ['prismatic', 'gold', 'silver']))
