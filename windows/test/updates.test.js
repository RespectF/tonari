import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { LATEST, isNewer, readRelease } from '../src/core/release.js'
import { isForEveryone, runInstaller } from '../src/main/installer.js'
import { Updates } from '../src/main/updates.js'

const setup = Buffer.from('新版安装包'.repeat(5000))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const release = (version = '0.14.0', more = {}, asset = {}) => ({
  tag_name: `v${version}`, draft: false, prerelease: false,
  assets: [{ name: 'Linzhuo-0.14.0-mac-apple.zip' }, { name: `Linzhuo-${version}-windows-setup.exe`, size: setup.length, digest: `sha256:${sha(setup)}`, browser_download_url: `https://github.com/RespectF/tonari/releases/download/v${version}/Linzhuo-${version}-windows-setup.exe`, ...asset }], ...more,
})

/** 假的 GitHub；`serve` 决定下载时给什么 */
function makeUpdates({ latest = () => Response.json(release()), serve = () => new Response(setup), isOn = true, isFree = true, folder = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-updates-')), version = '0.13.0', install = async () => {}, ...more } = {}) {
  const [asked, ran, logs, seen] = [[], [], [], []]
  const switches = { isOn, isFree }
  const fetch = async (url, options = {}) => { asked.push([url, options.headers]); return url === LATEST ? latest() : serve(options.headers) }
  const updates = new Updates({ version, folder, fetch, isOn: () => switches.isOn, isFree: () => switches.isFree, install: async (file) => { ran.push(file); await install(file) }, log: (text) => logs.push(text), ...more })
  updates.on('change', () => seen.push(updates.state.phase))
  return { updates, asked, ran, logs, seen, switches, folder }
}
const files = (folder) => fs.readdirSync(folder).filter((name) => name.startsWith('Linzhuo')).sort()

test('版本按数字比，看不懂的不算新', () => {
  const cases = [['0.14.0', '0.13.0', true], ['0.13.10', '0.13.9', true], ['1.0.0', '0.99.99', true], ['0.13.0', '0.13.0', false], ['0.9.0', '0.13.0', false], ['0.14.0-beta', '0.13.0', false], ['', '0.13.0', false]]
  for (const [next, now, expected] of cases) assert.equal(isNewer(next, now), expected, `${next} 比 ${now}`)
})

test('只认自己仓库里带校验码的正式安装包', () => {
  assert.deepEqual(readRelease(release()), { version: '0.14.0', url: release().assets[1].browser_download_url, size: setup.length, hash: sha(setup) })
  const wrong = [null, {}, release('0.14.0', { draft: true }), release('0.14.0', { prerelease: true }), release('0.14.0', { assets: [] }), release('0.14.0', {}, { digest: null }), release('0.14.0', {}, { digest: 'sha256:abc' }),
    release('0.14.0', {}, { browser_download_url: 'https://github.com/someone/else/releases/download/x.exe' }), release('0.14.0', {}, { browser_download_url: 'http://github.com/RespectF/tonari/releases/download/x.exe' }), release('0.14.0', {}, { size: 9e9 }), release('../../x')]
  for (const raw of wrong) assert.equal(readRelease(raw), null, JSON.stringify(raw))
})

test('有新版就下好，等你走开了才换上；换之前记下试过这一版', async () => {
  const mine = makeUpdates({ isFree: false })
  const { updates, ran, folder } = mine
  assert.equal(await updates.start(0), false)
  await updates.tick(1000)
  assert.equal(mine.asked.length, 0, '刚打开先不急着看')
  await updates.tick(60_000)
  assert.deepEqual([updates.view().phase, updates.view().version, updates.view().willInstall], ['ready', '0.14.0', true])
  assert.deepEqual([...new Set(mine.seen)], ['checking', 'loading', 'ready'])
  await updates.tick(90_000)
  assert.equal(ran.length, 0, '你还在用电脑')
  mine.switches.isFree = true
  await updates.tick(120_000)
  assert.deepEqual(ran, [path.join(folder, 'Linzhuo-0.14.0-windows-setup.exe')])
  assert.deepEqual(fs.readFileSync(ran[0]), setup)
  updates.stop()

  const next = makeUpdates({ folder, version: '0.14.0' })
  assert.equal(await next.updates.start(0), true, '换好了说一声')
  assert.deepEqual(files(folder), [], '安装包不留着')
  next.updates.stop()
  const later = makeUpdates({ folder, version: '0.14.0' })
  assert.equal(await later.updates.start(0), false, '只说一次')
  later.updates.stop()
})

test('没换成的那一版不再自动试，等你自己点', async () => {
  const first = makeUpdates()
  await first.updates.check()
  await first.updates.install()
  const again = makeUpdates({ folder: first.folder })
  await again.updates.check(0)
  assert.equal(again.asked.length, 1, '下好的不用再下')
  assert.match(again.updates.view().trouble, /上次没更新成/)
  await again.updates.tick(1)
  assert.equal(again.ran.length, 0)
  await again.updates.install()
  assert.equal(again.ran.length, 1)
})

test('关着就不看也不换；自己点「检查更新」照样能用', async () => {
  const { updates, asked, ran, switches } = makeUpdates({ isOn: false })
  await updates.start(0)
  await updates.tick(1e9)
  assert.equal(asked.length, 0)
  await updates.check()
  assert.deepEqual([updates.view().phase, updates.view().willInstall], ['ready', false])
  await updates.tick(2e9)
  assert.equal(ran.length, 0)
  switches.isOn = true
  await updates.tick(3e9)
  assert.equal(ran.length, 1)
  updates.stop()
})

test('已是最新、连不上、GitHub 出错：说清楚，过一阵再看', async () => {
  const same = makeUpdates({ latest: () => Response.json(release('0.13.0')) })
  await same.updates.check(0)
  assert.deepEqual([same.updates.view().phase, same.updates.view().isChecked, same.updates.nextCheck], ['idle', true, 6 * 3_600_000])
  for (const latest of [() => { throw new Error('ECONNRESET') }, () => new Response('', { status: 403 })]) {
    const { updates } = makeUpdates({ latest })
    await updates.check(0)
    assert.deepEqual([updates.view().phase, updates.nextCheck], ['idle', 3_600_000])
    assert.match(updates.view().trouble, /没连上 GitHub/)
  }
})

test('下载的内容不对、比说好的大：不装，也不留着', async () => {
  for (const body of [Buffer.alloc(setup.length, 1), Buffer.concat([setup, setup])]) {
    const { updates, ran, folder } = makeUpdates({ serve: () => new Response(body) })
    await updates.check()
    assert.match(updates.view().trouble, /文件不对/)
    await updates.install()
    assert.equal(ran.length, 0)
    assert.equal(files(folder).filter((name) => name.endsWith('.exe')).length, 0)
  }
})

test('下到一半断了，下次接着下；服务器不肯接就从头来', async () => {
  const half = setup.length / 2
  // 等前一半真的写进文件再断，不靠掐时间
  const broken = (part) => new Response(new ReadableStream({
    start(body) {
      body.enqueue(setup.subarray(0, half))
      const watch = setInterval(() => {
        if ((fs.statSync(part, { throwIfNoEntry: false })?.size ?? 0) < half) return
        clearInterval(watch)
        body.error(new Error('断了'))
      }, 5)
    },
  }))
  for (const canResume of [true, false]) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-updates-'))
    const { updates, asked } = makeUpdates({ folder, serve: (headers) => (asked.length < 3 ? broken(path.join(folder, 'Linzhuo-0.14.0-windows-setup.exe.part')) : headers.range && canResume ? new Response(setup.subarray(Number(/\d+/.exec(headers.range)[0])), { status: 206 }) : new Response(setup)) })
    await updates.check()
    assert.match(updates.view().trouble, /没连上/)
    assert.deepEqual(files(folder), ['Linzhuo-0.14.0-windows-setup.exe.part'])
    await updates.check()
    assert.equal(updates.view().phase, 'ready')
    assert.equal(asked.at(-1)[1].range, `bytes=${half}-`)
    assert.deepEqual(fs.readFileSync(path.join(folder, 'Linzhuo-0.14.0-windows-setup.exe')), setup)
  }
})

test('下好以后被换掉的安装包不运行；安装包跑不起来也不会卡住', async () => {
  const swapped = makeUpdates()
  await swapped.updates.check()
  fs.writeFileSync(path.join(swapped.folder, 'Linzhuo-0.14.0-windows-setup.exe'), '别的东西')
  await swapped.updates.install()
  assert.deepEqual([swapped.ran.length, swapped.updates.view().phase], [0, 'idle'])
  const failing = makeUpdates({ install: async () => { throw new Error('EACCES') } })
  await failing.updates.check()
  await failing.updates.install()
  assert.match(failing.updates.view().trouble, /没更新成/)
})

test('点了两下只看一次', async () => {
  const { updates, asked } = makeUpdates()
  await Promise.all([updates.check(), updates.check()])
  assert.equal(asked.filter(([url]) => url === LATEST).length, 1)
})

test('装在所有用户下的要管理员点头，不自动换；安装包跑不起来时不退出', async () => {
  const env = { ProgramFiles: `${path.sep}Program Files` }
  assert.equal(isForEveryone(path.join(`${path.sep}program files`, 'Linzhuo', 'Linzhuo.exe'), env), true)
  assert.equal(isForEveryone(path.join(`${path.sep}Users`, 'me', 'Linzhuo.exe'), env), false)
  let hasQuit = false
  await assert.rejects(runInstaller(path.join(os.tmpdir(), '没有这个.exe'), () => { hasQuit = true }))
  assert.equal(hasQuit, false)
})

test('核对安装包时你回来了：不换，下次再说', async () => {
  const { updates, ran, switches } = makeUpdates()
  await updates.check()
  let looks = 0
  updates.isFree = async () => { looks += 1; return looks === 1 }
  await updates.tick(1)
  assert.deepEqual([ran.length, updates.view().phase, looks], [0, 'ready', 2])
  updates.isFree = async () => switches.isFree
  await updates.tick(2)
  assert.equal(ran.length, 1)
})

test('下好了没换成，又出了更新的版本：改下新的；连不上就留着手上这个', async () => {
  let latest = () => Response.json(release())
  const { updates, ran, folder } = makeUpdates({ latest: () => latest(), canReplace: false })
  await updates.check(0)
  assert.equal(updates.view().willInstall, false, '要管理员点头的不自动换')
  latest = () => { throw new Error('断网') }
  await updates.tick(7 * 3_600_000)
  assert.deepEqual([updates.view().phase, updates.view().version], ['ready', '0.14.0'])
  latest = () => Response.json(release('0.15.0'))
  await updates.tick(14 * 3_600_000)
  assert.deepEqual([updates.view().phase, updates.view().version, ran.length], ['ready', '0.15.0', 0])
  assert.deepEqual(files(folder), ['Linzhuo-0.15.0-windows-setup.exe'])
})

test('没看成你在不在：当你还在，下好的留着，下次再看', async () => {
  let isBroken = true
  const { updates, ran, logs } = makeUpdates()
  await updates.check(0)
  updates.isFree = async () => { if (isBroken) throw new Error('等太久了，没做完'); return true }
  await updates.tick(1)
  assert.deepEqual([ran.length, updates.view().phase, updates.view().trouble], [0, 'ready', null])
  assert.match(logs.at(-1), /没看成/)
  isBroken = false
  await updates.tick(2)
  assert.equal(ran.length, 1)
})
