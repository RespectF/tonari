import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { afterEach, test } from 'node:test'
import { installFolder, isMayhemQueue, ownChampion, readLock } from '../src/core/league.js'
import { LeagueClient, askLocal, findClient, lookAtGame } from '../src/main/league.js'
import { HeroScout } from '../src/main/scout.js'
import { fakeSite } from './crib-data.js'
import { finishAll, makePet, pause, temporary } from './helpers.js'

const settle = async (isDone) => { for (let i = 0; i < 400 && !isDone(); i += 1) await pause(5); assert.ok(isDone(), '等太久了') }
const PASSWORD = 'abc_DEF-123456'
const servers = []
afterEach(async () => { servers.splice(0).forEach((server) => { server.closeAllConnections(); server.close() }); await finishAll() })

/** 本机的假接口：`pages` 是地址到内容；要口令的不带就拒绝 */
async function local(pages, password) {
  const asked = []
  const server = http.createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`)
    const isRight = !password || request.headers.authorization === `Basic ${Buffer.from(`riot:${password}`).toString('base64')}`
    const found = pages[request.url]
    response.writeHead(!isRight ? 403 : found === undefined ? 404 : 200).end(JSON.stringify(found ?? {}))
  })
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  servers.push(server)
  const { port } = server.address()
  return { port, asked, ask: (_port, address, options) => askLocal(port, address, { ...options, request: http.request }) }
}
const players = [{ riotId: '我#1', rawChampionName: 'game_character_displayname_Ahri' }, { riotId: '队友#2', rawChampionName: 'game_character_displayname_Yasuo' }]

test('安装信息和口令文件：写得不对的一律不认', () => {
  assert.equal(installFolder('a: 1\nproduct_install_full_path: "D:/Games/League of Legends"\nb: 2'), 'D:/Games/League of Legends')
  for (const bad of ['', 'product_install_full_path: "//evil/share"', 'product_install_full_path: "\\\\evil\\share"', 'product_install_full_path: "C:/a/../b"', 'product_install_full_path: ""']) assert.equal(installFolder(bad), null, bad)
  assert.deepEqual(readLock(`LeagueClient:123:51234:${PASSWORD}:https\n`), { port: 51234, password: PASSWORD })
  for (const bad of ['', 'LeagueClient:1:99999:abcdefgh:https', 'LeagueClient:1:51234:abcdefgh:http', 'LeagueClient:1:51234:a b\r\nX: y:https', 'LeagueClient:1:0x50:abcdefgh:https']) assert.equal(readLock(bad), null, bad)
})

test('找客户端：按安装信息找到口令文件，没开就是没有', async () => {
  const { root } = temporary()
  const folder = path.join(root, 'ProgramData', 'Riot Games', 'Metadata', 'league_of_legends.live')
  fs.mkdirSync(folder, { recursive: true })
  const env = { ProgramData: path.join(root, 'ProgramData') }
  assert.equal(await findClient(env), null)
  fs.writeFileSync(path.join(folder, 'league_of_legends.live.product_settings.yaml'), 'product_install_full_path: "C:/没有这个文件夹"')
  assert.equal(await findClient(env), null)
})

test('只认海克斯大乱斗，经典版和普通大乱斗不算', () => {
  const session = (queue) => ({ gameData: { queue } })
  assert.ok(isMayhemQueue(session({ id: 2400 })) && isMayhemQueue(session({ id: 1, gameMode: 'KIWI' })))
  for (const queue of [{ id: 450, gameMode: 'ARAM' }, { id: 2450, gameMode: 'KIWI_JADE' }, null, undefined, []]) assert.equal(isMayhemQueue(session(queue)), false)
})

test('进了游戏只认自己那一行，对不上就不认', () => {
  assert.equal(ownChampion(players, '我#1'), 'ahri')
  for (const [list, me] of [[players, '别人#3'], [players, ''], [null, '我#1'], [[players[0], players[0]], '我#1'], [[{ riotId: '我#1', rawChampionName: '../../x' }], '我#1']]) assert.equal(ownChampion(list, me), null)
})

test('选人时问客户端：平时只问到哪一步，模式一局只问一次，只读不写', async () => {
  const pages = { '/lol-gameflow/v1/gameflow-phase': 'Lobby', '/lol-gameflow/v1/session': { gameData: { queue: { id: 2400 } } }, '/lol-champ-select/v1/current-champion': 0 }
  const { ask, asked } = await local(pages, PASSWORD)
  const client = new LeagueClient({ find: async () => ({ port: 1, password: PASSWORD }), ask })
  assert.deepEqual(await client.look(), { step: 'idle', isMayhem: false, champion: null })
  assert.deepEqual(asked, ['GET /lol-gameflow/v1/gameflow-phase'])
  pages['/lol-gameflow/v1/gameflow-phase'] = 'ChampSelect'
  assert.equal((await client.look()).champion, null, '还没选')
  pages['/lol-champ-select/v1/current-champion'] = 103
  assert.deepEqual(await client.look(), { step: 'select', isMayhem: true, champion: 103 })
  assert.equal(asked.filter((line) => line.endsWith('/session')).length, 1)
  assert.ok(asked.every((line) => line.startsWith('GET ')))
  const wrong = new LeagueClient({ find: async () => ({ port: 1, password: 'wrong-password' }), ask })
  assert.equal(await wrong.look(), null)
})

test('普通大乱斗：选人时不问英雄', async () => {
  const { ask, asked } = await local({ '/lol-gameflow/v1/gameflow-phase': 'ChampSelect', '/lol-gameflow/v1/session': { gameData: { queue: { id: 450, gameMode: 'ARAM' } } }, '/lol-champ-select/v1/current-champion': 103 })
  const client = new LeagueClient({ find: async () => ({ port: 1, password: PASSWORD }), ask })
  assert.deepEqual(await client.look(), { step: 'select', isMayhem: false, champion: null })
  assert.ok(!asked.some((line) => line.includes('current-champion')))
})

test('问游戏：加载中没回答，别的模式不往下问，回答坏了不出错', async () => {
  const pages = {}
  const { ask, asked } = await local(pages)
  assert.equal(await lookAtGame(ask), null)
  pages['/liveclientdata/gamestats'] = { gameMode: 'CLASSIC' }
  assert.deepEqual(await lookAtGame(ask), { isMayhem: false, champion: null })
  assert.ok(!asked.some((line) => line.includes('playerlist')))
  Object.assign(pages, { '/liveclientdata/gamestats': { gameMode: 'KIWI' }, '/liveclientdata/activeplayername': '我#1', '/liveclientdata/playerlist': players })
  assert.deepEqual(await lookAtGame(ask), { isMayhem: true, champion: 'ahri' })
  assert.equal(await askLocal(1, '/x', { request: http.request }), null, '没开着')
})

/** 一步一步喂给它看到的东西 */
function staged() {
  const seen = { client: null, game: null, gameAsks: 0, resets: 0 }
  const scout = new HeroScout({ client: { look: async () => seen.client, reset() { seen.resets += 1 } }, game: async () => { seen.gameAsks += 1; return seen.game } })
  const events = []
  scout.on('hero', (hero) => events.push(hero.id ?? hero.key))
  scout.on('over', (isOver) => events.push(isOver ? '散了' : '停了'))
  let now = 0
  return { seen, scout, events, look: (isPlaying = false, isOn = true) => { now += 3000; return scout.tick(now, isOn, isPlaying) } }
}
const select = (champion) => ({ step: 'select', isMayhem: true, champion })
const play = { step: 'play', isMayhem: true, champion: null }
const idle = { step: 'idle' }

test('选人时认到、换了跟着换；进游戏核对一次，最后几秒换的也对；散了说一声', async () => {
  const { seen, events, look } = staged()
  for (const client of [select(null), select(103), select(103), select(157), play]) { seen.client = client; await look() }
  assert.deepEqual([events, seen.gameAsks], [[103, 157], 1], '还在加载')
  seen.game = { isMayhem: true, champion: 'ahri' }
  for (const client of [play, play, idle, idle]) { seen.client = client; await look() }
  assert.deepEqual([events, seen.gameAsks], [[103, 157, 'ahri', '散了'], 2])
})

test('别的模式只问一次；认不出哪行是你，问几次就算了', async () => {
  for (const [game, asks] of [[{ isMayhem: false, champion: null }, 1], [{ isMayhem: true, champion: null }, 10]]) {
    const { seen, events, look } = staged()
    Object.assign(seen, { client: play, game })
    for (let i = 0; i < 15; i += 1) await look()
    assert.deepEqual([events, seen.gameAsks], [[], asks])
  }
})

test('找不到客户端：靠看到对局来认；有客户端的一时没连上不算散', async () => {
  const { seen, events, look } = staged()
  await look()
  assert.equal(seen.gameAsks, 0)
  seen.game = { isMayhem: true, champion: 'ahri' }
  await look(true)
  await look()
  assert.deepEqual(events.splice(0), ['ahri', '散了'])
  seen.client = play
  await look()
  seen.client = null
  await look()
  await look()
  assert.deepEqual(events, ['ahri'])
  await look()
  assert.deepEqual(events, ['ahri', '散了'])
})

test('中途关掉再打开：不算散，重新认；真散了再说。连着两局各认各的', async () => {
  const { seen, events, look } = staged()
  seen.client = select(103)
  await look()
  await look(false, false)
  assert.deepEqual([events, seen.resets], [[103, '停了'], 1])
  seen.client = idle
  await look()
  assert.deepEqual(events, [103, '停了', '散了'])
  seen.client = select(103)
  await look()
  assert.equal(events.at(-1), 103)
})

test('海克斯局里停过，下一局是普通大乱斗：重新问模式，不会认错', async () => {
  const pages = { '/lol-gameflow/v1/gameflow-phase': 'ChampSelect', '/lol-gameflow/v1/session': { gameData: { queue: { id: 2400 } } }, '/lol-champ-select/v1/current-champion': 103 }
  const { ask } = await local(pages)
  const client = new LeagueClient({ find: async () => ({ port: 1, password: PASSWORD }), ask })
  assert.equal((await client.look()).champion, 103)
  client.reset()
  pages['/lol-gameflow/v1/session'] = { gameData: { queue: { id: 450 } } }
  assert.equal((await client.look()).champion, null)
})

test('默认关；光开自动认英雄、没开小抄也不问', async () => {
  for (const config of [{}, { crib: true }, { follow: true }]) {
    const { scout, seen } = staged()
    let looks = 0
    scout.client.look = async () => { looks += 1; return seen.client }
    const { pet } = makePet(config, { outsideFetch: fakeSite().fetch, scout })
    pet.start()
    await pause(1100)
    assert.equal(looks, 0, JSON.stringify(config))
    pet.stop()
  }
})

/** 开着自动认英雄的她；等理由、重试的时间都缩短 */
function following(more = {}) {
  const site = fakeSite()
  const made = makePet({ crib: true, follow: true }, { outsideFetch: site.fetch, scout: new HeroScout({ client: { look: async () => null, reset() {} } }), ...more })
  Object.assign(made.pet.crib, { settleMs: 15, retryMs: 5 })
  return { ...made, site, shown: () => made.pet.noteView()?.sheet.name ?? null }
}

test('认出来就贴在桌面上，换英雄只给定下来的那位写理由，散了收走', async () => {
  const { pet, api, shown } = following()
  pet.scout.emit('hero', { id: 157 })
  await settle(() => shown() === '亚索')
  pet.scout.emit('hero', { id: 103 })
  await settle(() => shown() === '阿狸' && api.calls.length === 1)
  assert.match(api.calls[0].messages[1].content, /英雄：阿狸/)
  api.calls[0].say('11|技能转得快')
  api.calls[0].finish()
  await settle(() => pet.noteView().sheet.stages[0].gold.good[0].why === '技能转得快')
  pet.scout.emit('over', true)
  assert.deepEqual([shown(), pet.bubble.mode], [null, 'hidden'])
  pet.stop()
})

test('进了游戏才认出来：照样贴，不写理由；核对是同一位就不动', async () => {
  const { pet, api, shown } = following()
  pet.scout.step = 'play'
  pet.scout.emit('hero', { key: 'yasuo' })
  await settle(() => shown() === '亚索')
  const page = pet.crib.pinned
  pet.scout.emit('hero', { key: 'yasuo' })
  await pause(40)
  assert.deepEqual([api.calls.length, pet.crib.pinned === page], [0, true])
  pet.scout.emit('hero', { key: 'ahri' })
  await settle(() => shown() === '阿狸')
  pet.stop()
})

test('被你取下来，这局不再贴，换语言、关了再开也不贴；下一局照贴', async () => {
  const { pet, shown, api } = following()
  pet.scout.emit('hero', { id: 103 })
  await settle(() => shown() === '阿狸')
  // 正换着英雄时取下旧的那张，也算
  pet.scout.emit('hero', { id: 157 })
  pet.crib.pin(false)
  await pause(40)
  pet.scout.emit('over', false)
  pet.scout.emit('hero', { id: 157 })
  await pause(40)
  assert.deepEqual([shown(), api.calls.length], [null, 0])
  pet.scout.emit('over', true)
  pet.scout.emit('hero', { id: 157 })
  await settle(() => shown() === '亚索')
  pet.stop()
})

test('你自己钉着的：不被换掉，散了也不收', async () => {
  const { pet, shown } = following()
  await pet.openCrib(54)
  pet.crib.pin(true)
  pet.scout.emit('hero', { id: 103 })
  await pause(40)
  assert.equal(shown(), '墨菲特')
  pet.scout.emit('over', true)
  assert.equal(shown(), '墨菲特')
  pet.stop()
})

test('换英雄换到一半散了、没取到：旧的那张都不留在桌上', async () => {
  const { pet, site, shown } = following()
  pet.scout.emit('hero', { id: 103 })
  await settle(() => shown() === '阿狸')
  pet.scout.emit('hero', { id: 157 })
  pet.scout.emit('over', true)
  assert.equal(shown(), null)
  await pause(40)
  assert.equal(shown(), null)
  pet.scout.emit('hero', { id: 103 })
  await settle(() => shown() === '阿狸')
  site.mode = 'offline'
  pet.scout.emit('hero', { id: 54 })
  await settle(() => pet.bubble.mode === 'speech')
  assert.match(pet.bubble.text, /没拿到小抄/)
  assert.equal(shown(), null)
  // 网好了，进游戏核对时补上
  site.mode = 'online'
  pet.scout.emit('hero', { key: 'malphite' })
  await settle(() => shown() === '墨菲特')
  pet.stop()
})

test('理由刚写好就进了加载：客户端说开局了就不换，散了再换', async () => {
  const { pet, api, shown } = following()
  pet.scout.emit('hero', { id: 103 })
  await settle(() => shown() === '阿狸' && api.calls.length === 1)
  pet.scout.step = 'play'
  const before = JSON.stringify(pet.noteView())
  api.calls[0].say('11|技能转得快')
  api.calls[0].finish()
  await settle(() => !pet.crib.writing.size)
  assert.equal(JSON.stringify(pet.noteView()), before)
  pet.scout.step = null
  pet.scout.emit('step')
  assert.equal(pet.noteView().sheet.stages[0].gold.good[0].why, '技能转得快')
  pet.stop()
})

test('换语言后重新认；关掉自动认英雄就收走', async () => {
  let looks = 0
  const client = { look: async () => { looks += 1; return select(103) }, reset() {} }
  const { pet, shown } = following({ scout: new HeroScout({ client }) })
  const tick = (isOn = true) => pet.scout.tick(Date.now() + looks * 1e6 + 1e6, isOn, false)
  await tick()
  await settle(() => shown() === '阿狸')
  pet.update({ language: 'en' })
  assert.equal(shown(), null)
  await tick()
  await settle(() => shown() !== null)
  await tick(false)
  assert.equal(shown(), null)
  pet.update({ language: 'zh-Hans' })
  pet.stop()
})
