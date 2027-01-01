import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { after, test } from 'node:test'
import { openSession } from '../../core/src/brain/session.js'
import { parseSSE } from '../../core/src/brain/api.js'
import { addUsage, summarizeUsage, tidyUsage } from '../src/core/usage.js'
import { UsageBook } from '../src/main/usage.js'

const at = (month, day, hour = 12) => new Date(2027, month - 1, day, hour).getTime()
const used = (model, input, output, cached = 0) => ({ service: 'api.deepseek.com', model, input, output, cached })
const servers = []
after(() => servers.forEach((server) => { server.close(); server.closeAllConnections() }))

/** 假接口：`reply(请求内容, 第几次)` 返回 `[状态码, 几行数据]` */
async function fakeAPI(reply) {
  const seen = []
  const server = http.createServer(async (request, response) => {
    seen.push(JSON.parse(Buffer.concat(await request.toArray()).toString('utf8')))
    const [status, rows, isHeld = false] = reply(seen.at(-1), seen.length)
    response.writeHead(status)
    response.write(status === 200 ? rows.map((row) => `data: ${typeof row === 'string' ? row : JSON.stringify(row)}\n\n`).join('') : rows)
    if (!isHeld) response.end()
  })
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const records = []
  const open = (more = {}) => openSession({ brain: { kind: 'api', model: 'm', baseURL: `http://127.0.0.1:${server.address().port}/v1` }, system: '你是小克', fetch, onUsage: (record) => records.push(record), ...more })
  return { seen, records, open, service: `127.0.0.1:${server.address().port}` }
}
const says = (content, more = {}) => ({ choices: [{ delta: { content } }], ...more })
const usage = { prompt_tokens: 100, completion_tokens: 20 }

test('各家报用量的写法都认得；写坏的当没说', () => {
  const read = (root) => parseSSE(`data: ${JSON.stringify(root)}`)
  assert.deepEqual(read({ choices: [], usage }), { usage: { input: 100, output: 20, cached: 0 } })
  assert.equal(read({ choices: [], usage: { ...usage, prompt_tokens_details: { cached_tokens: 60 } } }).usage.cached, 60)
  assert.equal(read({ choices: [], usage: { ...usage, prompt_cache_hit_tokens: 50 } }).usage.cached, 50)
  assert.deepEqual(read({ choices: [{ delta: {}, usage: { ...usage, cached_tokens: 40 } }] }), { usage: { input: 100, output: 20, cached: 40 } })
  assert.deepEqual(read(says('好', { usage })), { delta: '好', usage: { input: 100, output: 20, cached: 0 } })
  for (const broken of [null, {}, { prompt_tokens: '100', completion_tokens: 20 }, { prompt_tokens: -1, completion_tokens: 2 }]) assert.equal(read({ choices: [], usage: broken }), null)
})

test('每次请求记一笔；边说边报的只算最后那次', async () => {
  const { seen, records, open, service } = await fakeAPI(() => [200, [says('你', { usage: { prompt_tokens: 100, completion_tokens: 1 } }), says('好'), { choices: [], usage }, '[DONE]']])
  const session = open()
  assert.equal(await session.send('嗨'), '你好')
  await session.send('再说')
  assert.deepEqual(seen[0].stream_options, { include_usage: true })
  assert.deepEqual(records, Array(2).fill({ service, model: 'm', input: 100, output: 20, cached: 0 }))
})

test('接口不认「报用量」这一项：去掉再试，照样能聊，记成没拿到', async () => {
  const { seen, records, open } = await fakeAPI((body) => (body.stream_options ? [400, 'Extra inputs are not permitted'] : [200, [says('好'), '[DONE]']]))
  const session = open()
  assert.equal(await session.send('嗨'), '好')
  await session.send('再说')
  assert.deepEqual(seen.map((body) => 'stream_options' in body), [true, false, false])
  assert.deepEqual(records.map(({ input }) => input), [null, null])
})

test('没连通的不记；说到一半喊停的记成没拿到', async () => {
  const refused = await fakeAPI(() => [401, 'bad key'])
  await assert.rejects(refused.open().send('嗨'), /密钥不对/)
  assert.equal(refused.records.length, 0)
  const long = await fakeAPI(() => [200, [says('从前')], true])
  const session = long.open()
  await assert.rejects(session.send('讲故事', () => session.close()))
  assert.deepEqual(long.records.map(({ input }) => input), [null])
})

test('按天、按模型合在一起；今天、近 7 天、本月各算各的', () => {
  const rows = [[used('a', 1, 1), at(1, 31)], [used('a', 10, 0), at(2, 1)], [used('b', 500, 0), at(2, 3)], [used('a', 100, 20, 30), at(2, 7)], [used('a', 100, 20, 999), at(2, 7, 23)], [{ service: 'api.deepseek.com', model: 'a' }, at(2, 7)]]
    .reduce((list, [record, now]) => addUsage(list, record, now), [])
  assert.equal(rows.length, 4)
  const view = summarizeUsage(rows, at(2, 7))
  assert.deepEqual(view.today, { input: 200, output: 40, cached: 130, calls: 3, missed: 1 })
  assert.deepEqual([view.week.input, view.month.input], [710, 710])
  assert.deepEqual(view.models.map(({ model, input, calls }) => [model, input, calls]), [['b', 500, 1], ['a', 210, 4]])
  assert.equal(summarizeUsage(rows, at(2, 6)).today.calls, 0)
  assert.equal(summarizeUsage(rows, at(2, 6)).week.input, 511, '跨月的 7 天也算上个月的')
  assert.deepEqual(summarizeUsage(addUsage(rows, used('a', 1, 1), at(2, 7) + 500 * 86_400_000), at(2, 7)).models, [], '一年多以前的不留')
})

test('账本：存下来、重开还在，写坏的那行不要，存不上也不报错', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-usage-')), 'usage.json')
  const logs = []
  const book = new UsageBook({ file, log: (text) => logs.push(text), now: () => at(2, 7) })
  let changes = 0
  book.on('change', () => { changes += 1 })
  book.add(used('a', 100, 20))
  assert.equal(changes, 1)
  fs.writeFileSync(file, JSON.stringify([...JSON.parse(fs.readFileSync(file, 'utf8')), { day: '昨天' }, null]))
  assert.equal(new UsageBook({ file, now: () => at(2, 7) }).view().today.input, 100)
  assert.equal(tidyUsage({ day: '2027-02-07', service: 's', model: 'm', input: -5, calls: 'x' }).input, 0)
  const nowhere = new UsageBook({ file: path.join(file, 'x', 'usage.json'), log: (text) => logs.push(text) })
  nowhere.add(used('a', 1, 1))
  assert.match(logs.at(-1), /用量没存上/)
})

test('报错里抄回了整个请求、也提到工具：只去掉「报用量」，工具留着', async () => {
  const { seen, open } = await fakeAPI((body) => (body.stream_options ? [400, `unknown field stream_options in ${JSON.stringify(body)}`] : [200, [says('好'), '[DONE]']]))
  const tools = { definitions: [{ name: 'find_files', description: '找文件', inputSchema: {} }], call: async () => ({ text: '' }) }
  assert.equal(await open({ tools }).send('嗨'), '好')
  assert.deepEqual(seen.map((body) => [Boolean(body.stream_options), body.tools.length]), [[true, 1], [false, 1]])
})
