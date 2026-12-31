import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { cleanApps, pickApp } from '../src/core/finder.js'
import { scriptRunner } from '../src/main/powershell.js'

const script = scriptRunner(fileURLToPath(new URL('../tools/', import.meta.url)))
const onlyWindows = { skip: process.platform !== 'win32' && '只能在 Windows 上跑' }

test('列得出开始菜单里的应用，编号不对打不开', onlyWindows, async () => {
  const apps = cleanApps(await script('apps.ps1'))
  assert.ok(apps.length > 5, `只有 ${apps.length} 个`)
  assert.ok(pickApp('notepad', apps).id)
  await assert.rejects(script('apps.ps1', ['-Open', 'no such app; calc.exe']), /系统没让做/)
})

test('前面的窗口：返回位置和名字，或者没有', onlyWindows, async () => {
  const front = await script('front-window.ps1', [process.pid])
  assert.ok(front === null || (front.app && front.width >= 100 && front.height >= 100), JSON.stringify(front))
})

test('音量：超出范围不收；没有扬声器返回 -1', onlyWindows, async () => {
  await assert.rejects(script('volume.ps1', [101]), /系统没让做/)
  const { volume } = await script('volume.ps1', [20])
  assert.ok(volume === -1 || Math.abs(volume - 20) <= 1, `${volume}`)
})
