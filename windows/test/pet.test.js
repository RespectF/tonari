import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { OUT, cameOut, isDocked, observe, reachedEdge, tuckedAt } from '../src/core/dock.js'
import { dueFestival, festivalOn, greetedMark } from '../src/core/festival.js'
import { resolveMood } from '../src/core/mood.js'
import { OUTFITS, chosenOutfit, suitedOutfit } from '../src/core/outfit.js'
import { placeBubble } from '../src/core/placement.js'
import { OUTFIT_SUBSTITUTES, PEEKS, POSES, dockedPose, standingPose } from '../src/core/pose.js'
import { RESTED, advanceReminders } from '../src/core/reminders.js'
import { flakesAt, makeScene, streaksAt } from '../src/core/scene.js'
import { CALM, STILL, apologized, feeling, isApology, isShaken, moveMeter, phase, shaken, soothed } from '../src/core/temper.js'

const art = new URL('../../app/Assets/Characters/', import.meta.url)
const MOODS = ['idle', 'working', 'waiting', 'celebrating', 'thinking', 'talking', 'sleeping', 'petted', 'dragged', 'caring', 'dizzy', 'angry', 'sulking', 'writing']

test('每个状态用到的立绘三个角色都有', () => {
  for (const mood of MOODS) for (let tick = 0; tick < 240; tick += 1) {
    assert.ok(POSES.includes(standingPose(mood, tick)), mood)
    assert.ok(PEEKS.includes(dockedPose(mood, tick)), mood)
  }
  for (const id of ['claude', 'chatgpt', 'deepseek']) {
    for (const pose of [...POSES, ...PEEKS]) assert.ok(existsSync(new URL(`${id}/${pose}.webp`, art)), `${id}/${pose}`)
    for (const outfit of Object.keys(OUTFITS)) for (const pose of POSES) {
      assert.ok([pose, OUTFIT_SUBSTITUTES[pose], 'stand'].filter(Boolean).some((name) => existsSync(new URL(`${id}/outfits/${outfit}/${name}.webp`, art))))
    }
  }
})

test('互动优先，赌气时说话也板着脸，闲 5 分钟睡着', () => {
  assert.equal(resolveMood({ isDragged: true, someoneWaiting: true }), 'dragged')
  assert.equal(resolveMood({ isTalking: true, temper: 'angry' }), 'angry')
  assert.equal(resolveMood({ isTalking: true, temper: 'calm' }), 'talking')
  assert.equal(resolveMood({ someoneWaiting: true, isCelebrating: true }), 'waiting')
  assert.equal(resolveMood({ someoneWorking: true, idleSeconds: 900 }), 'working')
  assert.equal(resolveMood({ idleSeconds: 299 }), 'idle')
  assert.equal(resolveMood({ idleSeconds: 300 }), 'sleeping')
})

test('晃晕后要慢慢摸三下，道歉一句就好，不管她 1 分钟消气', () => {
  const upset = shaken(0)
  assert.equal(phase(upset, 1000), 'dizzy')
  assert.equal(phase(upset, 3000), 'angry')
  assert.deepEqual([phase(upset, 59_999), phase(upset, 60_000)], ['angry', 'calm'])
  const first = soothed(upset, 3000)
  assert.equal(first.reaction, 'stillAngry')
  assert.equal(soothed(first.temper, 3500).reaction, null)
  const second = soothed(first.temper, 4100)
  assert.equal(second.reaction, 'softening')
  assert.equal(phase(second.temper, 4200), 'softening')
  assert.deepEqual(soothed(second.temper, 5200), { temper: CALM, reaction: 'forgiven' })
  assert.equal(apologized(upset, 3000).reaction, 'forgiven')
  assert.equal(apologized(CALM, 3000).reaction, null)
  assert.ok(isApology('好啦对不起嘛') && !isApology('今天真忙'))
  assert.match(feeling(upset, 3000), /赌气/)
  assert.equal(feeling(CALM, 0), null)
})

test('生气时你把她拖到边上，照样躲；自己不会主动躲', () => {
  for (const mood of ['angry', 'sulking']) {
    assert.ok(isDocked(observe(tuckedAt('right'), { mood, isEngaged: false, now: 0 }), 0), mood)
    assert.ok(!isDocked(observe(OUT, { mood, isEngaged: false, now: 0 }), 60_000), mood)
  }
  // 刚晃完松手还晕着，晕完就回去躲好
  const dizzy = observe(tuckedAt('right'), { mood: 'dizzy', isEngaged: false, now: 0 })
  assert.ok(!isDocked(dizzy, 2000))
  assert.ok(isDocked(observe(dizzy, { mood: 'angry', isEngaged: false, now: 2500 }), 5500))
})

test('来回甩才算晃，直着拖不算', () => {
  const run = (points) => points.reduce((meter, x, index) => moveMeter(meter, x, 0, index * 60), STILL)
  assert.ok(isShaken(run([0, 80, 0, 80, 0, 80, 0, 80])))
  assert.ok(!isShaken(run([0, 80, 160, 240, 320, 400, 480, 560])))
  assert.ok(!isShaken(run([0, 10, 0, 10, 0, 10, 0, 10])))
})

test('安静 15 秒才躲，亲手塞的马上躲，有话说就出来', () => {
  const quiet = observe(OUT, { mood: 'idle', isEngaged: false, now: 0 })
  assert.ok(!isDocked(quiet, 14_000) && isDocked(quiet, 15_000))
  assert.ok(!isDocked(observe(quiet, { mood: 'waiting', isEngaged: false, now: 20_000 }), 60_000))
  const tucked = observe(tuckedAt('left'), { mood: 'idle', isEngaged: false, now: 0 })
  assert.ok(isDocked(tucked, 0))
  assert.equal(cameOut(tucked).edge, 'left')
  assert.ok(!isDocked(observe(tucked, { mood: 'idle', isEngaged: true, now: 0 }), 9999))
})

test('拖出去四分之一或鼠标到头才算藏', () => {
  const screen = { left: 0, right: 1000 }
  assert.equal(reachedEdge({ left: 860, right: 1060 }, 950, screen), 'right')
  assert.equal(reachedEdge({ left: 820, right: 1020 }, 950, screen), null)
  assert.equal(reachedEdge({ left: 820, right: 1020 }, 999, screen), 'right')
  assert.equal(reachedEdge({ left: -60, right: 140 }, 50, screen), 'left')
})

test('气泡先放头顶，放不下就挪开，不出屏幕', () => {
  const area = { x: 0, y: 0, width: 1000, height: 800 }
  const pet = { x: 780, y: 530, width: 186, height: 269 }
  const small = placeBubble({ bubble: { width: 300, height: 100 }, pet, area, margin: 20 })
  assert.equal(small.side, 'above')
  assert.ok(small.y + 100 <= pet.y + 40)
  const chat = placeBubble({ bubble: { width: 372, height: 700 }, pet, area, margin: 20 })
  assert.equal(chat.side, 'left')
  assert.ok(chat.x >= -20 && chat.y >= -20)
  const top = placeBubble({ bubble: { width: 300, height: 100 }, pet: { ...pet, y: 0 }, area, margin: 20 })
  assert.equal(top.side, 'below')
})

test('节日按公历和农历认，闰月不算', () => {
  const on = (text) => festivalOn(new Date(`${text}T10:00:00`))
  assert.equal(on('2027-01-01'), 'newYear')
  assert.equal(on('2027-02-05'), 'newYearsEve')
  assert.equal(on('2027-02-06'), 'springFestival')
  assert.equal(on('2027-02-20'), 'lantern')
  assert.equal(on('2027-04-05'), 'qingming')
  assert.equal(on('2027-06-09'), 'dragonBoat')
  assert.equal(on('2027-08-08'), 'qixi')
  assert.equal(on('2027-09-15'), 'midAutumn')
  assert.equal(on('2027-10-01'), 'nationalDay')
  assert.equal(on('2027-03-03'), null)
  assert.equal(on('2030-02-03'), 'springFestival')
  assert.equal(on('2025-02-01'), null)
})

test('祝福一个节一次，元旦零点就送', () => {
  const midnight = new Date('2027-01-01T00:03:00')
  assert.equal(dueFestival(midnight, null), 'newYear')
  assert.equal(dueFestival(midnight, greetedMark('newYear', midnight)), null)
  assert.equal(dueFestival(new Date('2027-01-01T03:00:00'), null), null)
  assert.equal(dueFestival(new Date('2027-10-01T00:03:00'), null), null)
  assert.equal(dueFestival(new Date('2027-10-01T09:00:00'), null), 'nationalDay')
})

test('衣服跟着节日、早晚和季节换', () => {
  const at = (text) => suitedOutfit(new Date(text))
  assert.equal(at('2026-12-31T23:00:00'), 'new-year')
  assert.equal(at('2026-12-30T21:00:00'), 'winter')
  assert.equal(at('2026-12-30T22:00:00'), 'night')
  assert.equal(at('2027-02-05T12:00:00'), 'spring-festival')
  assert.equal(at('2027-02-12T12:00:00'), 'spring-festival')
  assert.equal(at('2027-02-14T12:00:00'), 'winter')
  assert.equal(at('2027-09-15T12:00:00'), 'hanfu')
  assert.equal(at('2027-07-01T12:00:00'), 'summer')
  assert.equal(chosenOutfit('usual', new Date()), null)
  assert.equal(chosenOutfit('hanfu', new Date()), 'hanfu')
})

test('久坐提醒：连续用满时间才提醒，休息过重新算，深夜一晚一次', () => {
  const start = new Date('2026-12-30T10:00:00').getTime()
  const step = (state, minutes, idleSeconds = 0) => advanceReminders(state, { now: start + minutes * 60_000, idleSeconds, breakMinutes: 50 })
  const run = (from, to, state = RESTED) => {
    let current = { state, reminder: null }
    const seen = []
    for (let minute = from; minute <= to; minute += 1) { current = step(current.state, minute); if (current.reminder) seen.push([minute, current.reminder.kind]) }
    return { seen, state: current.state }
  }
  assert.deepEqual(run(0, 101).seen, [[50, 'break'], [100, 'break']])
  const rested = step(run(0, 40).state, 41, 400)
  assert.deepEqual(run(42, 80, rested.state).seen, [])
  const night = new Date('2026-12-31T00:30:00').getTime()
  const late = advanceReminders(RESTED, { now: night, idleSeconds: 0, breakMinutes: 0 })
  assert.equal(late.reminder.kind, 'late')
  assert.equal(advanceReminders(late.state, { now: night + 60_000, idleSeconds: 0, breakMinutes: 0 }).reminder, null)
})

test('特效同一个种子画面一样，放完就空', () => {
  const [a, b] = [1, 1].map(() => makeScene({ fireworks: true, falling: ['🧧'] }, 7))
  assert.deepEqual(streaksAt(a, 1.4), streaksAt(b, 1.4))
  assert.ok(streaksAt(a, 1.4).length > 50 && flakesAt(a, 3).length > 0)
  assert.equal(streaksAt(a, a.duration + 0.1).length + flakesAt(a, a.duration + 0.1).length, 0)
})
