import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { killAll, openLink } from '../src/main/mcp-link.js'

const server = fileURLToPath(new URL('./outside-server.mjs', import.meta.url))
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-link-'))
const children = []
after(() => { children.forEach((child) => child.kill()); fs.rmSync(folder, { recursive: true, force: true }) })

const local = (era, secrets = [], more = {}) => openLink({ how: { command: process.execPath, args: [server, 'stdio', era] }, secrets, folder, fetch, probeMs: 400, ...more })

function serve(era, env = {}) {
  const child = spawn(process.execPath, [server, 'http', era], { env: { ...process.env, ...env } })
  children.push(child)
  return new Promise((resolve) => { child.stdout.once('data', (port) => resolve(Number(port))) })
}
const remote = (port, secrets = [], page = 'mcp') => openLink({ how: { url: `http://127.0.0.1:${port}/${page}` }, secrets, folder, fetch, probeMs: 400 })
const NAMES = ['stock.look', 'stock.add', '盘点', 'fail']

for (const [era, isLegacy] of [['both', false], ['new', false], ['old', true], ['grumpy', true], ['mute', true]]) {
  test(`本机程序：${era} 也能接上，能用，关了就退出`, async () => {
    const log = path.join(folder, `${era}.log`)
    const link = await local(era, [{ name: 'OUTSIDE_KEY', place: 'env', value: 'k-123' }, { name: 'OUTSIDE_LOG', place: 'env', value: log }])
    assert.deepEqual([link.isLegacy, link.tools.map((tool) => tool.name)], [isLegacy, NAMES])
    assert.match((await link.call('stock.look', { item: '茶' })).content[0].text, /^茶还有 42 件/)
    // 服务说好要带的东西没带，事情也已经办了，不能说成没做成
    assert.match((await link.call('stock.add', { item: '茶', count: 2 })).content[0].text, /44 件/)
    assert.equal((await link.call('fail', {})).isError, true)
    assert.equal(JSON.parse(fs.readFileSync(log, 'utf8').split('\n')[0]).key, 'k-123')
    const { pid } = link
    await link.close()
    assert.throws(() => process.kill(pid, 0), /ESRCH/)
  })
}

test('记得是旧版就直接握手；后来升级成只会新版的，也能接上', async () => {
  for (const [era, isLegacy] of [['grumpy', true], ['new', false]]) {
    const link = await local(era, [], { isLegacy: true })
    assert.equal(link.isLegacy, isLegacy)
    await link.close()
  }
})

test('本机程序起不来：说清楚是没找到还是它自己报错；桌宠的环境变量不外传', async () => {
  await assert.rejects(openLink({ how: { command: 'no-such-program', args: [] }, secrets: [], folder, fetch }), (error) => error.trouble === 'missing')
  await assert.rejects(local('broken'), (error) => error.trouble === 'crashed' && /STOCK_API_KEY is required/.test(error.message))
  process.env.LINZHUO_PRIVATE = 'secret'
  const probe = path.join(folder, 'env.mjs')
  fs.writeFileSync(probe, `process.stderr.write(Object.keys(process.env).join(',')); process.exit(1)`)
  await assert.rejects(openLink({ how: { command: process.execPath, args: [probe] }, secrets: [], folder, fetch }), (error) => /PATH/.test(error.message) && !/LINZHUO_PRIVATE/.test(error.message))
})

for (const era of ['both', 'old', 'new']) {
  test(`网址：${era} 接得上，密钥放请求头、放网址里都行`, async () => {
    const port = await serve(era, { OUTSIDE_KEY: 'k-123' })
    for (const secret of [{ name: 'Authorization', place: 'header', value: 'k-123' }, { name: 'Authorization', place: 'header', value: 'Bearer k-123' }, { name: 'X-Key', place: 'header', value: 'k-123' }, { name: 'key', place: 'query', value: 'k-123' }]) {
      const link = await remote(port, [secret])
      assert.deepEqual([link.isLegacy, link.tools.map((tool) => tool.name)], [era === 'old', NAMES])
      assert.match((await link.call('stock.look', { item: '茶' })).content[0].text, /42/)
      await link.close()
    }
  })
}

test('网址连不上：分清要登录、密钥不对、没有这个服务、没开', async () => {
  const port = await serve('both', { OUTSIDE_KEY: 'k-123' })
  await assert.rejects(remote(port), (error) => error.trouble === 'locked')
  await assert.rejects(remote(port, [{ name: 'X-Key', place: 'header', value: 'wrong-key-1' }]), (error) => error.trouble === 'locked' && !/wrong-key-1/.test(error.message))
  await assert.rejects(remote(port, [], 'other'), (error) => error.trouble === 'nothing')
  await assert.rejects(remote(1), (error) => error.trouble === 'unreachable')
})

test('跳到别的网站时不跟过去，密钥留在原地', async () => {
  const away = await serve('both')
  const port = await serve('both', { OUTSIDE_AWAY: String(away) })
  await assert.rejects(remote(port, [{ name: 'X-Key', place: 'header', value: 'k-123' }], 'away'), (error) => error.trouble !== undefined)
})

test('等太久、中途喊停、对方中途退出都会停下，不会一直挂着', async () => {
  const link = await local('both')
  const stop = new AbortController()
  const slow = link.call('盘点', { ms: 60_000 }, { signal: stop.signal })
  setTimeout(() => stop.abort(), 20)
  await assert.rejects(slow)
  await assert.rejects(link.call('盘点', { ms: 60_000 }, { timeoutMs: 50 }), (error) => error.trouble === 'slow')
  const gone = new Promise((resolve) => { link.onClosed = resolve })
  const pending = assert.rejects(link.call('盘点', { ms: 60_000 }))
  process.kill(link.pid)
  await Promise.all([gone, pending])
})

test('连到一半喊停：马上断开，不等它回话', async () => {
  let open = 0
  const hanging = http.createServer((_request, response) => { open += 1; response.on('close', () => { open -= 1 }); response.writeHead(200, { 'content-type': 'text/event-stream' }).write(': 等着\n\n') })
  after(() => { hanging.closeAllConnections(); hanging.close() })
  await new Promise((resolve) => { hanging.listen(0, '127.0.0.1', resolve) })
  for (const how of [{ url: `http://127.0.0.1:${hanging.address().port}/` }, { command: process.execPath, args: [server, 'stdio', 'mute'] }]) {
    const [stop, start] = [new AbortController(), Date.now()]
    setTimeout(() => stop.abort(), 400)
    await assert.rejects(openLink({ how, secrets: [], folder, fetch, signal: stop.signal }))
    assert.ok(Date.now() - start < 4000, `${Date.now() - start} 毫秒`)
  }
  await new Promise((resolve) => { setTimeout(resolve, 200) })
  assert.equal(open, 0)
  await assert.rejects(openLink({ how: { command: process.execPath, args: [server, 'stdio', 'both'] }, secrets: [], folder, fetch, signal: AbortSignal.abort() }))
})

test('退出时还在连的也当场关掉；连不上的不留下程序', async () => {
  const note = path.join(folder, 'pid')
  const probe = path.join(folder, 'stuck.mjs')
  fs.writeFileSync(probe, `import fs from 'node:fs'; fs.appendFileSync(process.argv[2], process.pid + '\\n'); setInterval(() => {}, 1000)`)
  const pids = () => (fs.existsSync(note) ? fs.readFileSync(note, 'utf8').trim().split('\n').map(Number) : [])
  const isGone = (pid) => { try { process.kill(pid, 0); return false } catch { return true } }
  const settled = async () => { for (let left = 100; left && !pids().every(isGone); left -= 1) await new Promise((resolve) => { setTimeout(resolve, 100) }); assert.ok(pids().every(isGone)) }
  const opening = assert.rejects(openLink({ how: { command: process.execPath, args: [probe, note] }, secrets: [], folder, fetch, isLegacy: true, connectMs: 1500 }))
  while (!pids().length) await new Promise((resolve) => { setTimeout(resolve, 20) })
  killAll()
  await opening
  await settled()
  await assert.rejects(openLink({ how: { command: process.execPath, args: [probe, note] }, secrets: [], folder, fetch, probeMs: 200, connectMs: 300 }))
  assert.ok(pids().length >= 2)
  await settled()
})
