import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readJSON } from '../src/main/files.js'
import { Connectors } from '../src/main/connectors.js'
import { powershell } from '../src/main/powershell.js'
import { makePet } from './helpers.js'

const script = fileURLToPath(new URL('../plugin/scripts/connect.ps1', import.meta.url))
const onlyWindows = { skip: process.platform !== 'win32' && '只能在 Windows 上跑' }
const place = () => fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-home-'))
const make = (home, code = 0, said = '') => {
  const seen = []
  const logs = []
  return { seen, logs, connectors: new Connectors({ script, home, env: { USERPROFILE: home, DSH_HOME: path.join(home, '.dsh') }, log: (text) => logs.push(text), launch: async (_script, values) => { seen.push(values); return { code, said } } }) }
}

test('第一次打开才要引导；以前就在用的不打扰；走完了不再弹', () => {
  assert.equal(makePet().pet.config.guided, true, '有设置文件就是以前在用的')
  const { pet, paths } = makePet(null)
  assert.equal(pet.config.guided, false)
  pet.update({ outfit: 'winter' })
  assert.equal(readJSON(paths.config).guided, false, '没走完就退出，下次接着引导')
  pet.update({ guided: true })
  assert.equal(readJSON(paths.config).guided, true)
})

test('引导走完打个招呼，知道名字就叫名字', () => {
  const { pet } = makePet({ me: { name: '阿远' } })
  pet.settleIn()
  assert.match(pet.bubble.text, /阿远/)
  pet.update({ me: { name: '' } })
  pet.settleIn()
  assert.match(pet.bubble.text, /安顿好了，以后/)
})

test('看得出编程助手装没装、接没接', () => {
  const home = place()
  assert.deepEqual(make(home).connectors.look().map((app) => [app.id, app.isInstalled, app.isConnected]), [['claude', false, false], ['codex', false, false], ['deepseek', false, false]])
  fs.mkdirSync(path.join(home, '.dsh'))
  fs.mkdirSync(path.join(home, '.claude', 'plugins'), { recursive: true })
  fs.writeFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'desk-pet@opc-local': [{}] } }))
  fs.writeFileSync(path.join(home, '.dsh', 'cordis.patch.yml'), "- insert:\n    - {id: desk-pet-status, name: 'C:\\a.mjs'}\n")
  fs.mkdirSync(path.join(home, '.codex', 'plugins', 'cache', 'opc-local', 'desk-pet'), { recursive: true })
  assert.deepEqual(make(home).connectors.look().map((app) => [app.isInstalled, app.isConnected]), [[false, true], [false, true], [true, true]])
  fs.writeFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), '坏了')
  assert.equal(make(home).connectors.look()[0].isConnected, false)
})

test('接不上时说清楚原因，不认识的名字不会去跑', async () => {
  const home = place()
  await assert.rejects(make(home, 3).connectors.join('claude'), /没找到 Claude Code/)
  await assert.rejects(make(home, 3).connectors.join('codex'), /没找到 Codex/)
  await assert.rejects(make(home, 5).connectors.join('deepseek'), /DeepSeek Harness 的设置文件和预期不同/)
  const { connectors, logs } = make(home, 4, '乱码\uFFFD abc\nMarketplace is blocked by policy\n\u6CA1\u88C5\u4E0A')
  await assert.rejects(connectors.join('claude'), /没接上：Marketplace is blocked by policy/)
  assert.equal(logs.length, 1)
  const { connectors: other, seen } = make(home)
  await assert.rejects(other.join('codex; calc.exe'), /没有这个编程助手/)
  assert.deepEqual(seen, [])
  await other.join('deepseek')
  assert.deepEqual(seen, [['deepseek']])
})

test('接 Harness：只在末尾加三行，留备份，重复运行不多加，换了位置会更新，看不懂就不动', onlyWindows, () => {
  const home = place()
  const patch = path.join(home, 'cordis.patch.yml')
  const connect = (folder = home) => {
    const { status, stdout, stderr, error } = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, 'deepseek'], { env: { ...process.env, DSH_HOME: folder }, encoding: 'utf8' })
    // 脚本自己只会给这几个退出码，别的是 PowerShell 出错，把原话带出来
    assert.ok([0, 2, 3, 4, 5].includes(status), `PowerShell 出错（${status}）：${error ?? ''}${stdout}${stderr}`)
    return status
  }
  assert.equal(connect(path.join(home, '没有')), 3)
  assert.equal(connect(), 0)
  const plugin = fileURLToPath(new URL('../../integrations/deepseek-harness/desk-pet-status.mjs', import.meta.url))
  const added = `# 桌宠「邻桌」：显示 Harness 的工作状态，不想要就删掉这三行\n- insert:\n    - {id: desk-pet-status, name: '${plugin}'}\n`
  assert.equal(fs.readFileSync(patch, 'utf8'), added)
  assert.equal(connect(), 0)
  assert.equal(fs.readFileSync(patch, 'utf8'), added)
  fs.writeFileSync(patch, `- insert:\n    - {id: 我的插件, name: 'C:\\我的.mjs'}`)
  assert.equal(connect(), 0)
  assert.equal(fs.readFileSync(patch, 'utf8'), `- insert:\n    - {id: 我的插件, name: 'C:\\我的.mjs'}\n${added}`)
  assert.equal(fs.readFileSync(`${patch}.before-desk-pet`, 'utf8'), `- insert:\n    - {id: 我的插件, name: 'C:\\我的.mjs'}`)
  fs.writeFileSync(patch, added.replace(plugin, 'D:\\旧位置\\desk-pet-status.mjs'))
  assert.equal(connect(), 0)
  assert.equal(fs.readFileSync(patch, 'utf8'), added)
  const isLeftAlone = (content) => {
    fs.writeFileSync(patch, content)
    const code = connect()
    assert.deepEqual(fs.readFileSync(patch), Buffer.from(content))
    return code
  }
  assert.equal(isLeftAlone('plugins: {}\n'), 5)
  assert.equal(isLeftAlone("- insert:\n    - id: desk-pet-status\n      name: 'D:\\别处.mjs'\n"), 5)
  assert.equal(isLeftAlone(`- insert:\n    - id: desk-pet-status\n      name: '${plugin}'\n`), 0, '写成几行的，位置对就算接过了')
  assert.equal(isLeftAlone(Buffer.from([0x23, 0xCE, 0xD2, 0xB5, 0xC4, 0x0A, 0x2D, 0x20, 0x61, 0x0A])), 5, '国标编码的不动')
  fs.writeFileSync(patch, "# - {id: desk-pet-status, name: '旧的'}\n")
  assert.equal(connect(), 0)
  assert.equal(fs.readFileSync(patch, 'utf8'), `# - {id: desk-pet-status, name: '旧的'}\n${added}`)
  fs.writeFileSync(patch, '- {id: 别的}\n')
  fs.chmodSync(patch, 0o444)
  assert.equal(connect(), 4, '只读的写不进去，要说没接上')
  fs.chmodSync(patch, 0o666)
})
