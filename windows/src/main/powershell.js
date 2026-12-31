import { execFile } from 'node:child_process'
import path from 'node:path'
import { ToolError } from '../core/tools.js'

const program = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

/** 跑自带的小脚本，参数原样传过去，不拼成命令；脚本输出一段 JSON */
export const scriptRunner = (folder) => (name, values = [], { timeoutMs = 20_000 } = {}) => new Promise((resolve, reject) => {
  execFile(program, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(folder, name), ...values.map(String)], { encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, output, details) => {
    if (error) { reject(new ToolError(error.killed ? '等太久了，没做完' : `系统没让做：${(details.trim() || error.message).split(/\r?\n/)[0].slice(0, 200)}`)); return }
    try { resolve(JSON.parse(output.replace(/^\uFEFF/, '').trim() || 'null')) } catch { reject(new ToolError('系统返回的内容读不懂')) }
  })
})
