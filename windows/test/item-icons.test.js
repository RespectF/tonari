import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, test } from 'node:test'
import { setLanguage } from '../src/core/lang.js'
import { ItemIcons } from '../src/main/item-icons.js'
import { fakeSite, png } from './crib-data.js'
import { finishAll, makePet, pause, temporary } from './helpers.js'

afterEach(async () => { setLanguage('zh-Hans'); await finishAll() })
const settle = async (isDone) => { for (let i = 0; i < 400 && !isDone(); i += 1) await pause(5); assert.ok(isDone(), '等太久了') }
const picture = `data:image/png;base64,${png.toString('base64')}`

function make(answer = () => new Response(png)) {
  const { crib: folder } = temporary()
  const asked = []
  const clock = { now: 1e12 }
  const fetch = async (url) => { asked.push(url); return answer(url) }
  return { folder, asked, clock, kit: () => new ItemIcons({ folder, fetch, log: () => {}, now: () => clock.now }) }
}

test('只从 Riot 素材库取用得到的图标，存在本机，同一版不重复取', async () => {
  const { kit, asked, folder } = make()
  const icons = kit()
  const [first] = await Promise.all([icons.load([3031, 3006], '16.24'), icons.load([3031], '16.24')])
  assert.deepEqual(first, { 3031: picture, 3006: picture })
  assert.deepEqual(asked.sort(), [3006, 3031].map((id) => `https://ddragon.leagueoflegends.com/cdn/16.24.1/img/item/${id}.png`))
  assert.deepEqual(await kit().load([3031], '16.24'), { 3031: picture })
  assert.equal(asked.length, 2, '重开后用存着的')
  await kit().load([3031], '17.1')
  assert.deepEqual(fs.readdirSync(folder), ['icons-17.1'], '旧版的删掉')
})

test('没取到、不是图片、编号或版本不对：当没有，歇一会儿再试', async () => {
  let isBroken = true
  const { kit, asked, clock, folder } = make((url) => (url.endsWith('/1.png') ? new Response('', { status: 404 }) : isBroken ? new Response('<html>') : new Response(png)))
  const icons = kit()
  assert.deepEqual(await icons.load([1, 2, -3, '../x'], '16.24'), {})
  assert.deepEqual([asked.length, fs.existsSync(path.join(folder, 'icons-16.24'))], [2, false])
  isBroken = false
  assert.deepEqual([await icons.load([2], '16.24'), asked.length], [{}, 2])
  clock.now += 4 * 60_000
  assert.deepEqual(await icons.load([2], '16.24'), { 2: picture })
  for (const version of ['../..', '', undefined]) assert.deepEqual(await icons.load([2], version), {})
})

test('小抄先出字，图标拿到再补上；便签上也有', async () => {
  const site = Object.assign(fakeSite(), { hasIcons: true })
  const { pet } = makePet({ crib: true }, { outsideFetch: site.fetch })
  await pet.openCrib(103)
  await settle(() => pet.view().crib.pictures[3031])
  pet.crib.pin(true)
  const { sheet, pictures } = pet.noteView()
  const shown = sheet.builds.flatMap((build) => Object.values(build).flat()).map(({ id }) => String(id))
  assert.deepEqual(Object.keys(pictures).sort(), [...new Set(shown)].sort())
  pet.update({ crib: false })
  assert.deepEqual(pet.crib.pictures, {})
  pet.stop()
})

test('取到一半换了版本：两版互不混；用旧版时不删新版的', async () => {
  const gates = []
  const { kit, asked, folder } = make((url) => (url.includes('/16.23.1/') ? new Promise((resolve) => { gates.push(() => resolve(new Response(png))) }) : new Response(png)))
  const icons = kit()
  const old = icons.load([1, 2, 3, 4, 5], '16.23')
  await settle(() => gates.length === 4)
  await icons.load([1], '16.24')
  gates.splice(0).forEach((open) => open())
  await settle(() => gates.length === 1)
  gates[0]()
  await old
  await icons.load([5], '16.24')
  assert.ok(asked.some((url) => url.endsWith('/16.24.1/img/item/5.png')), '新版的要重新取')
  await kit().load([1], '16.23')
  assert.ok(fs.existsSync(path.join(folder, 'icons-16.24', '5.png')))
  assert.deepEqual(fs.readdirSync(path.join(folder, 'icons-16.24')).sort(), ['1.png', '5.png'], '不留半截文件')
})

test('大得不对劲的不要', async () => {
  const { kit, folder } = make(() => new Response(Buffer.concat([png, Buffer.alloc(300_000)])))
  assert.deepEqual(await kit().load([1], '16.24'), {})
  assert.equal(fs.existsSync(path.join(folder, 'icons-16.24')), false)
})

test('图标取到一半关掉小抄：不再补上', async () => {
  const site = fakeSite()
  const { pet } = makePet({ crib: true }, { outsideFetch: site.fetch })
  let open
  pet.crib.icons.load = () => new Promise((resolve) => { open = resolve })
  await pet.openCrib(103)
  pet.update({ crib: false })
  open({ 3031: picture })
  await pause(10)
  assert.deepEqual(pet.crib.pictures, {})
  pet.stop()
})

test('开局前没取到图标：对局里再翻同一位会补上，字不变', async () => {
  let isPlaying = false
  const site = fakeSite()
  const { pet } = makePet({ crib: true }, { outsideFetch: site.fetch, lookForMatch: async () => isPlaying })
  await pet.openCrib(103)
  await settle(() => pet.crib.icons.missed.size > 0 && pet.crib.icons.asking.size === 0)
  const before = JSON.stringify(pet.view().crib.sheet)
  isPlaying = true
  await pet.match.tick(Date.now(), true)
  site.hasIcons = true
  pet.crib.icons.now = () => Date.now() + 1e6
  await pet.openCrib(103)
  await settle(() => pet.view().crib.pictures[3031])
  assert.equal(JSON.stringify(pet.view().crib.sheet), before)
  pet.stop()
})
