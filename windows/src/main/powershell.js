import { execFile, spawn } from 'node:child_process'
import path from 'node:path'
import { ToolError } from '../core/tools.js'
import { t } from '../core/lang.js'

export const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

/** 一直开着的小脚本，隔一会儿写一行；看完由外面关掉 */
export const scriptWatcher = (folder) => (name, values = []) => spawn(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(folder, name), ...values.map(String)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })

/** 跑自带的小脚本，参数原样传过去，不拼成命令；脚本输出一段 JSON */
export const scriptRunner = (folder) => (name, values = [], { timeoutMs = 20_000 } = {}) => new Promise((resolve, reject) => {
  execFile(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(folder, name), ...values.map(String)], { encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, output, details) => {
    if (error) { reject(new ToolError(error.killed ? t('等太久了，没做完') : t('系统没让做：{reason}', { reason: (details.trim() || error.message).split(/\r?\n/)[0].slice(0, 200) }))); return }
    try { resolve(JSON.parse(output.replace(/^\uFEFF/, '').trim() || 'null')) } catch { reject(new ToolError(t('系统返回的内容读不懂'))) }
  })
})
