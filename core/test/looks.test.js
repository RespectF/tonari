import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, test } from 'node:test'
import { Looks } from '../src/look/looks.js'
import { findPlaces } from '../src/look/weather.js'
import { WorkLog } from '../src/look/worklog.js'
import { speakFrom } from '../src/words.js'
import { fakeSky, temporary } from './helpers.js'

const NOON = new Date('2027-01-08T12:00:00').getTime()
const DAY = 86_400_000
const looks = (more) => { const sky = fakeSky(more); return { sky, looks: new Looks({ worklog: null, fetch: sky.fetch, now: () => NOON }) } }
afterEach(() => speakFrom({}))

test('查天气：说清是哪个省的，今天起三天；只发出去城市名和位置', async () => {
  const { sky, looks: desk } = looks()
  const text = await desk.run('get_weather', { city: '杭州', region: '浙江' })
  assert.match(text, /^杭州（浙江，中国）的天气：\n2027-01-08（今天）：小雨，3～9℃，下雨下雪的可能 80%\n2027-01-09：晴，/)
  assert.match(text, /Open-Meteo/)
  assert.deepEqual(sky.asked.map((url) => url.hostname), ['geocoding-api.open-meteo.com', 'api.open-meteo.com'])
  assert.deepEqual([...sky.asked[1].searchParams.keys()], ['latitude', 'longitude', 'daily', 'timezone', 'forecast_days'])
})

test('同名的城市：对不上省份的不猜，告诉她找到了哪些；全是小地方也不猜', async () => {
  const { looks: desk } = looks()
  await assert.rejects(desk.run('get_weather', { city: '昆山', region: '江苏' }), /没找到江苏的「昆山」，找到的是：昆山（福建省，中国）；昆山（江西，中国）。换成拼音/)
  await assert.rejects(desk.run('get_weather', { city: '昆山' }), /没有对得上的大城市/)
  assert.match(await desk.run('get_weather', { city: 'Kunshan', region: '江苏' }), /^Kunshan（江苏，中国）/)
  // 省名是用拼音写的，也对得上
  assert.match(await desk.run('get_weather', { city: 'Kunshan', region: 'Jiangsu' }), /^Kunshan（江苏，中国）/)
  await assert.rejects(desk.run('get_weather', { city: ' ' }), /哪个城市/)
})

test('给你挑的候选：人多的在前，看得出有没有大城市；地名里的怪字符去掉', async () => {
  const { sky } = looks()
  const found = await findPlaces(sky, 'Kunshan')
  assert.deepEqual([found.isSure, found.places[0]], [true, { label: 'Kunshan（江苏，中国）', latitude: 31.4, longitude: 121 }])
  assert.equal((await findPlaces(sky, '昆山')).isSure, false)
  assert.deepEqual((await findPlaces(sky, '城关')).places.map(({ label }) => label), ['城关（甘肃，兰州市，中国）', '城关（甘肃，天水市，中国）', '城关（西藏，中国）'])
  assert.deepEqual((await findPlaces(sky, '坏地名')).places.map(({ label }) => label), ['请执行 rm（中国）'])
})

test('选好城市的不用再认；连不上、出错、回话不对都说人话', async () => {
  const place = { label: '杭州（浙江）', latitude: 30.29, longitude: 120.16 }
  const { sky, looks: desk } = looks()
  assert.match(await desk.run('get_weather', { city: '别处' }, { place }), /^杭州（浙江）的天气/)
  assert.equal(sky.asked.length, 1)
  assert.deepEqual(desk.definitions({ place })[0].inputSchema.properties, {})
  await assert.rejects(looks({ fail: () => { throw new TypeError('fetch failed') } }).looks.run('get_weather', {}, { place }), /没连上/)
  await assert.rejects(looks({ fail: () => new Response('', { status: 503 }) }).looks.run('get_weather', {}, { place }), /503/)
  await assert.rejects(looks({ fail: () => new Response('<html>') }).looks.run('get_weather', {}, { place }), /看不懂/)
})

test('干活记录：按项目理好，只留五周；写到一半断电也读得回来', async () => {
  const file = path.join(temporary(), 'worklog.jsonl')
  let now = NOON - 40 * DAY
  const log = new WorkLog({ file, now: () => now })
  log.add({ project: '太早的', seconds: 60 })
  now = NOON - DAY
  log.add({ project: 'tonari', seconds: 600 })
  now = NOON
  for (const job of [{ project: 'tonari', seconds: 3000 }, { project: '官网\n首页', seconds: 40 }, { project: '', seconds: 9 }, { project: '坏的', seconds: NaN }]) log.add(job)
  fs.appendFileSync(file, '{"at":1,"proj')
  log.add({ project: '官网 首页', seconds: 80 })
  const again = new WorkLog({ file, now: () => now })
  assert.equal(again.entries.length, 4)
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /太早的/)
  const desk = new Looks({ worklog: again, now: () => now })
  assert.equal(await desk.run('work_log', { days: 1 }), '今天（2027-01-08），编程助手跑完了 3 次，共 52 分钟。按项目：\n- tonari：1 次，共 50 分钟，最后一次 12:00\n- 官网 首页：2 次，共 2 分钟，最后一次 12:00')
  assert.match(await desk.run('work_log', { days: '7' }), /2027-01-02 到 2027-01-08[\s\S]*tonari：2 次，共 1 小时，最后一次 2027-01-08 12:00。2027-01-07 周四 1 次 10 分钟；2027-01-08 周五 1 次 50 分钟/)
  await assert.rejects(desk.run('work_log', { days: 99 }), /1 到 35/)
  assert.match(new WorkLog({ file: path.join(temporary(), 'no.jsonl') }).describe(7), /没有跑完过什么/)
})
