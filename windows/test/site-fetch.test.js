import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import http from 'node:http'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { openLink } from '../src/main/mcp-link.js'
import { siteFetch } from '../src/main/site-fetch.js'

/** 学 Electron 的样子：遇到跳转先问一声，没有马上说跟过去，就当取消 */
const net = {
  request({ url, method }) {
    const [mine, headers] = [new EventEmitter(), {}]
    let [body, inner] = [undefined, null]
    const go = (address) => {
      inner = http.request(address, { method, headers }, (message) => {
        const { statusCode, headers: got } = message
        if (statusCode < 300 || statusCode > 399 || !got.location) { mine.emit('response', message); return }
        message.resume()
        const target = new URL(got.location, address).href
        let isFollowed = false
        mine.followRedirect = () => { isFollowed = true }
        mine.emit('redirect', statusCode, method, target, got)
        if (isFollowed) go(target); else mine.emit('error', new Error('Redirect was cancelled'))
      })
      inner.on('error', (error) => mine.emit('error', error))
      inner.end(body)
    }
    return Object.assign(mine, { setHeader: (name, value) => { headers[name] = value }, abort: () => inner?.destroy(), end: (content) => { body = content; go(url) } })
  },
}
const children = []
after(() => children.forEach((child) => child.kill()))
function serve(era, env = {}) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./outside-server.mjs', import.meta.url)), 'http', era], { env: { ...process.env, ...env } })
  children.push(child)
  return new Promise((resolve) => { child.stdout.once('data', (port) => resolve(Number(port))) })
}

for (const era of ['old', 'new']) {
  test(`同一个网站里跳转的跟过去，密钥照样带着；跳去别处的不跟（${era}）`, async () => {
    const away = await serve(era)
    const port = await serve(era, { OUTSIDE_KEY: 'k-123', OUTSIDE_AWAY: String(away) })
    const open = (page) => openLink({ how: { url: `http://127.0.0.1:${port}/${page}` }, secrets: [{ name: 'X-Key', place: 'header', value: 'k-123' }], fetch: siteFetch(net) })
    const link = await open('moved')
    assert.match((await link.call('stock.look', { item: '茶' })).content[0].text, /42/)
    const stop = new AbortController()
    const slow = link.call('盘点', { ms: 60_000 }, { signal: stop.signal })
    setTimeout(() => stop.abort(), 30)
    await assert.rejects(slow)
    await link.close()
    await assert.rejects(open('away'))
  })
}

test('连不上、已经喊停的，都马上报错', async () => {
  await assert.rejects(siteFetch(net)('http://127.0.0.1:1/'), /ECONNREFUSED/)
  await assert.rejects(siteFetch(net)('http://127.0.0.1:1/', { signal: AbortSignal.abort(new Error('不要了')) }), /不要了/)
})

test('回来的状态码不成样子，算连不上，不会把程序带崩', async () => {
  const server = http.createServer((_request, response) => { response.writeHead(999); response.end('x') }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  await assert.rejects(siteFetch(net)(`http://127.0.0.1:${server.address().port}/`), RangeError)
  server.close()
})

test('正文收到一半喊停，马上断开，不会一直等', async () => {
  const server = http.createServer((_request, response) => { response.writeHead(200); response.write('开头') }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const stop = new AbortController()
  const reader = (await siteFetch(net)(`http://127.0.0.1:${server.address().port}/`, { signal: stop.signal })).body.getReader()
  await reader.read()
  const rest = reader.read()
  stop.abort(new Error('不要了'))
  await assert.rejects(rest, /不要了/)
  server.close()
})
