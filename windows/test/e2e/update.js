// 对着装好的程序真的更新一次：LINZHUO_EXE=<Linzhuo.exe> node test/e2e/update.js <安装包>
// 假的 GitHub 说有新版，给的是同一个安装包：看它下载、核对、静默安装，再自己打开。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import { runner, shots, until } from './tools.js'

const executablePath = process.env.LINZHUO_EXE
const [, , setup] = process.argv
if (!executablePath || !setup) throw new Error('先用 LINZHUO_EXE 指明程序位置，再给出安装包')
const bytes = fs.readFileSync(setup)
const hash = createHash('sha256').update(bytes).digest('hex')
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-update-'))
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ language: 'zh-Hans', autoHide: false, festivals: false }))
const state = path.join(home, 'updates', 'state.json')
const running = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', "@(Get-Process Linzhuo -ErrorAction SilentlyContinue | ForEach-Object { \"$($_.Id)\" }) -join ','"], { encoding: 'utf8' }).trim().split(',').filter(Boolean)
const { step, finish } = runner()
const env = { ...process.env, LINZHUO_E2E: '1', DESKPET_HOME: home }
const launch = () => _electron.launch({ executablePath, env, timeout: 60_000 })
// 测试机偶尔连不上刚启动的程序；留下日志再试一次
const app = await launch().catch((error) => {
  const log = path.join(home, 'linzhuo.log')
  console.log(`没启动起来：${error.message.split('\n')[0]}\n${fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '（没有日志）'}`)
  return launch()
})
const main = (work, value) => app.evaluate((_electron, [source, input]) => (0, eval)(source)(globalThis.linzhuo, input), [work.toString(), value])
const before = running()
const installedAt = fs.statSync(executablePath).ctimeMs

await step('查到新版就下好，界面上看得见', async () => {
  await main(({ updates }, { file, size, digest }) => {
    const { createReadStream } = process.getBuiltinModule('node:fs')
    const { Readable } = process.getBuiltinModule('node:stream')
    const url = 'https://github.com/RespectF/tonari/releases/download/v99.0.0/Linzhuo-99.0.0-windows-setup.exe'
    updates.fetch = async (address) => (address === url ? new Response(Readable.toWeb(createReadStream(file))) : Response.json({ tag_name: 'v99.0.0', assets: [{ name: 'Linzhuo-99.0.0-windows-setup.exe', size, digest: `sha256:${digest}`, browser_download_url: url }] }))
  }, { file: setup, size: bytes.length, digest: hash })
  await main(({ settings }) => settings.show())
  const page = await until('设置打开', () => app.windows().find((window) => window.url().endsWith('/ui/settings.html')))
  await page.getByRole('button', { name: '日常' }).click()
  await page.getByRole('button', { name: '检查更新' }).click()
  await page.getByText('99.0.0 已下好，等你不用电脑时换上').waitFor({ timeout: 60_000 })
  await page.getByRole('button', { name: '现在更新' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: path.join(shots, '50-更新.png') })
  await page.close()
})

await step('你走开了就自己换上，装完自己打开', async () => {
  const gone = new Promise((resolve) => { app.process().once('exit', resolve) })
  await main(({ controller, updates }) => { controller.closeBubble(); controller.readIdle = () => 999; controller.idle = 999; setTimeout(() => updates.tick(Date.now()), 100) })
  await gone
  assert.deepEqual(JSON.parse(fs.readFileSync(state, 'utf8')), { tried: '99.0.0' })
  const after = await until('又打开了', () => { const now = running().filter((id) => !before.includes(id)); return now.length > 0 && now }, { timeout: 120_000 })
  assert.ok(fs.statSync(executablePath).ctimeMs > installedAt, '文件没有换过')
  console.log(`      换好重开了，进程 ${after.length} 个`)
})

// 重开的那个用的是真的数据目录，关掉它再卸载
execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep 3; Get-Process Linzhuo -ErrorAction SilentlyContinue | Stop-Process -Force'])
finish()
process.exit()
