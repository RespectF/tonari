import fs from 'node:fs'
import path from 'node:path'
import { claudeCandidates } from '../core/claude.js'
import { codexCandidates } from '../core/codex.js'

const firstOf = (files) => files.find((file) => fs.existsSync(file)) ?? null

/** ChatGPT 桌面版每个版本一个文件夹，最近更新的在前 */
function builds({ LOCALAPPDATA }) {
  if (!LOCALAPPDATA) return []
  const folder = path.join(LOCALAPPDATA, 'OpenAI', 'Codex', 'bin')
  const age = (name) => { try { return fs.statSync(path.join(folder, name)).mtimeMs } catch { return 0 } }
  try { return fs.readdirSync(folder).map((name) => [name, age(name)]).sort((one, other) => other[1] - one[1]).map(([name]) => name) } catch { return [] }
}

/** 本机的程序在哪；没装就是 null。`configured` 是你在设置里填的位置 */
export const findClaude = (env, configured = '') => firstOf(claudeCandidates({ configured, env }))
export const findCodex = (env, configured = '') => firstOf(codexCandidates({ configured, env, builds: builds(env) }))
