import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { afterEach, test } from 'node:test'
import { due, nextAfter, spokenWhen, tidyWhen, timing } from '../src/schedule/when.js'
import { speakFrom } from '../src/words.js'

const T = (text) => new Date(text).getTime()
const show = (at) => at && new Date(at).toLocaleString('sv')
const morning = { repeat: 'weekly', days: [1, 2, 3, 4, 5], time: '09:00' }
afterEach(() => speakFrom({}))

test('下一次：周五过后跳到周一；没有 31 号的月份放在最后一天；只一次的办过就没有了', () => {
  assert.equal(show(nextAfter(morning, T('2027-01-01T09:00:00'))), '2027-01-04 09:00:00')
  assert.equal(show(nextAfter({ repeat: 'weekly', days: [7], time: '09:00' }, T('2027-01-04T00:00:00'))), '2027-01-10 09:00:00')
  assert.equal(show(nextAfter({ repeat: 'monthly', date: 31, time: '18:00' }, T('2027-02-01T00:00:00'))), '2027-02-28 18:00:00')
  assert.equal(nextAfter({ repeat: 'once', day: '2027-01-02', time: '15:00' }, T('2027-01-02T15:00:00')), null)
})

test('错过的：当天补最近一次并标明晚了，隔天的不补；办过了时钟往回拨也不重复', () => {
  const start = T('2027-01-04T08:00:00')
  assert.deepEqual(due(morning, start, T('2027-01-04T09:00:20')), { run: T('2027-01-04T09:00:00'), isLate: false })
  assert.deepEqual(due(morning, start, T('2027-01-04T10:42:00')), { run: T('2027-01-04T09:00:00'), isLate: true })
  assert.deepEqual(due(morning, start, T('2027-01-07T11:00:00')), { run: T('2027-01-07T09:00:00'), isLate: true })
  assert.deepEqual(due(morning, T('2027-01-07T10:00:00'), T('2027-01-09T10:00:00')), { skipped: T('2027-01-08T09:00:00') })
  assert.equal(due(morning, T('2027-01-04T09:00:00'), T('2027-01-04T08:59:00')), null)
})

test('夏令时跳过的钟点也只办一次', async () => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import { nextAfter, due } from '${new URL('../src/schedule/when.js', import.meta.url).href}'
    const when = { repeat: 'daily', time: '02:30' }, first = nextAfter(when, new Date('2027-03-14T00:00:00').getTime())
    console.log(new Date(first).toLocaleString('sv'), '|', new Date(nextAfter(when, first)).toLocaleString('sv'), '|', due(when, first, first + 60_000))`], { env: { ...process.env, TZ: 'America/New_York' } })
  let text = ''
  child.stdout.on('data', (chunk) => { text += chunk })
  await once(child, 'close')
  assert.match(text, /2027-03-14 03:30:00 \| 2027-03-15 02:30:00 \| null/)
})

test('收拾写法：全角冒号、不补零、重复的都认；写错的说清楚哪里不对', () => {
  assert.deepEqual(tidyWhen({ repeat: 'weekly', days: [5, '1', 5], time: '9：05', more: 1 }), { repeat: 'weekly', days: [1, 5], time: '09:05' })
  assert.deepEqual(tidyWhen({ repeat: 'once', day: '2027-1-8', time: '15:00' }), { repeat: 'once', day: '2027-01-08', time: '15:00' })
  const wrong = [[{ repeat: 'hourly', time: '09:00' }, /多久一次/], [{ repeat: 'daily', time: '25:00' }, /几点/], [{ repeat: 'daily', time: '早上' }, /几点/], [{ repeat: 'weekly', days: [0, 8], time: '09:00' }, /周几/], [{ repeat: 'monthly', date: 32, time: '09:00' }, /1 到 31/], [{ repeat: 'once', day: '2027-02-30', time: '09:00' }, /日期/], [null, /多久一次/]]
  for (const [when, reason] of wrong) assert.throws(() => tidyWhen(when), reason)
})

test('怎么说：中文、英文、日文各按自己的习惯', () => {
  const says = () => [morning, { repeat: 'weekly', days: [6, 7], time: '10:00' }, { repeat: 'weekly', days: [1, 3], time: '10:00' }, { repeat: 'weekly', days: [1, 2, 3, 4, 5, 6, 7], time: '10:00' }, { repeat: 'monthly', date: 31, time: '20:00' }, { repeat: 'once', day: '2027-01-08', time: '15:00' }].map(spokenWhen)
  assert.deepEqual(says(), ['周一到周五 09:00', '周六和周日 10:00', '每周一、周三 10:00', '每天 10:00', '每月 31 号 20:00', '1 月 8 日 周五 15:00，只一次'])
  speakFrom({ '每{days} {time}': 'Every {days} at {time}', '{day} {time}，只一次': '{day} at {time}, once' }, 'en')
  assert.deepEqual([says()[2], says()[5]], ['Every Mon, Wed at 10:00', 'Fri, Jan 8 at 15:00, once'])
})

test('边改边看：下次是哪天，或者哪里不对', () => {
  const now = T('2027-01-04T10:00:00')
  assert.deepEqual(timing(morning, now), { isRight: true, timing: '周一到周五 09:00', next: '下次 1 月 5 日 周二' })
  assert.deepEqual(timing({ repeat: 'weekly', days: [], time: '09:00' }, now), { isRight: false, timing: '', next: '还没选周几' })
  assert.deepEqual([timing({ repeat: 'once', day: '2027-01-04', time: '09:00' }, now).next, timing({ repeat: 'once', day: '2029-01-04', time: '09:00' }, now).next], ['这个时间已经过了', '只能定一年以内的'])
})
