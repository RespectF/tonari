import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, test } from 'node:test'
import { GameScreen, isOccupied } from '../src/main/game-screen.js'
import { finishAll, makePet, pause } from './helpers.js'

afterEach(finishAll)

function fakeWatcher() {
  const watcher = Object.assign(new EventEmitter(), { stdout: new PassThrough(), isKilled: false, kill() { watcher.isKilled = true } })
  return Object.assign(watcher, { say: async (text) => { watcher.stdout.write(text); await pause() } })
}

test('独占全屏时不让弹，让出来才让；每次看完没独占都说一声', async () => {
  const watcher = fakeWatcher()
  const screen = new GameScreen({ open: () => watcher })
  let clears = 0
  screen.on('clear', () => { clears += 1 })
  screen.start()
  screen.start()
  assert.deepEqual([screen.isClear, screen.isExclusive], [false, false], '还没看到结果，先别弹')
  await watcher.say('3\r\n')
  assert.deepEqual([screen.isClear, screen.isExclusive, clears], [false, true, 0])
  await watcher.say('2')
  assert.equal(screen.isClear, false, '半行不算')
  await watcher.say('\r\n')
  await watcher.say('2\r\n')
  assert.deepEqual([screen.isClear, clears], [true, 2])
  screen.stop()
  assert.deepEqual([watcher.isKilled, screen.isClear], [true, true])
  await watcher.say('3\r\n')
  assert.equal(screen.isClear, true, '停了以后说的不算')
})

test('看不了就照常弹，不会一直憋着', async () => {
  for (const end of [(watcher) => watcher.emit('exit', 1), (watcher) => watcher.emit('error', new Error('ENOENT'))]) {
    const [watcher, logs] = [fakeWatcher(), []]
    const screen = new GameScreen({ open: () => watcher, log: (text) => logs.push(text) })
    screen.start()
    end(watcher)
    assert.deepEqual([screen.isClear, logs.length], [true, 1])
    screen.stop()
  }
})

test('对局里游戏独占全屏：什么都不弹，攒着打完再提；小抄贴不上去的说一次怎么改', async () => {
  const watcher = fakeWatcher()
  let isPlaying = true
  const { pet } = makePet({ crib: true, hush: false, autoHide: false }, { gameScreen: new GameScreen({ open: () => watcher }), lookForMatch: async () => isPlaying })
  const tick = async () => { pet.match.last = -Infinity; await pet.match.tick(Date.now(), true) }
  pet.closeBubble()
  await tick()
  await watcher.say('3\n')
  assert.equal(pet.isCovered, true)
  pet.speak('该起来走走了')
  assert.equal(pet.bubble.mode, 'hidden')
  pet.crib.pinned = { id: 103, name: '阿狸' }
  pet.crib.emit('change')
  await watcher.say('5\n')
  assert.deepEqual([pet.isCovered, pet.bubble.mode], [false, 'speech'])
  assert.match(pet.bubble.text, /无边框/)
  pet.closeBubble()
  await watcher.say('3\n')
  await watcher.say('5\n')
  assert.equal(pet.bubble.mode, 'hidden', '只说一次')
  isPlaying = false
  await tick()
  assert.match(pet.bubble.text, /攒了几件事/)
  assert.equal(watcher.isKilled, true)
  pet.stop()
})

test('无边框时照常弹', async () => {
  const watcher = fakeWatcher()
  const { pet } = makePet({ crib: true, hush: false }, { gameScreen: new GameScreen({ open: () => watcher }), lookForMatch: async () => true })
  pet.closeBubble()
  await pet.match.tick(Date.now(), true)
  await watcher.say('2\n')
  pet.speak('该起来走走了')
  assert.equal(pet.bubble.mode, 'speech')
  pet.stop()
})

test('你走开了、她手上没事，才能关掉重开', () => {
  let idle = 0
  const { pet } = makePet({}, { idleSeconds: () => idle })
  pet.closeBubble()
  assert.equal(pet.canLeave, false)
  idle = pet.idle = 300
  assert.equal(pet.canLeave, true)
  pet.crib.pinned = { id: 1 }
  assert.equal(pet.canLeave, false, '桌上钉着小抄')
  pet.crib.pinned = null
  pet.openChat()
  assert.equal(pet.canLeave, false)
  pet.stop()
})

test('中途断了，过一会儿自己再看；停了就不再试', async () => {
  const watchers = []
  const screen = new GameScreen({ open: () => { watchers.push(fakeWatcher()); return watchers.at(-1) }, retryMs: 5 })
  screen.start()
  watchers[0].emit('exit', 1)
  await pause(20)
  assert.equal(watchers.length, 2)
  await watchers[1].say('3\n')
  assert.equal(screen.isExclusive, true)
  watchers[1].emit('exit', 1)
  screen.stop()
  await pause(20)
  assert.equal(watchers.length, 2)
})

test('看片、打游戏、投影都算屏幕被占着', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, null].map(isOccupied), [false, true, true, true, false, false, false])
})

test('独占全屏时到点的提醒、等你点头的卡片：先憋着，让出来马上补上，安静模式也补', async () => {
  const watcher = fakeWatcher()
  const { pet } = makePet({ crib: true, quiet: true }, { gameScreen: new GameScreen({ open: () => watcher }), lookForMatch: async () => true })
  pet.closeBubble()
  await pet.match.tick(Date.now(), true)
  await watcher.say('3\n')
  pet.errands.due = () => [{ text: '开会' }]
  pet.start()
  await pause(1300)
  pet.errands.due = () => []
  assert.equal(pet.bubble.mode, 'hidden')
  await watcher.say('5\n')
  assert.match(pet.bubble.text, /开会/)
  pet.closeBubble()
  await watcher.say('3\n')
  pet.host.onAsk({ id: 'x', question: '要记一条吗' })
  assert.equal(pet.bubble.mode, 'hidden')
  await watcher.say('5\n')
  assert.equal(pet.bubble.mode, 'chat')
  pet.stop()
})

test('客户端先说开局了，就提前开始看', () => {
  const watcher = fakeWatcher()
  const { pet } = makePet({ crib: true }, { gameScreen: new GameScreen({ open: () => watcher }) })
  pet.scout.step = 'play'
  pet.scout.emit('step')
  assert.equal(pet.isCovered, true)
  pet.scout.step = null
  pet.scout.emit('step')
  assert.deepEqual([pet.isCovered, watcher.isKilled], [false, true])
  pet.stop()
})
