import { openSession as open } from '../../../core/src/brain/session.js'
import { childEnvironment } from '../core/claude.js'
import { t } from '../core/lang.js'
import { findClaude, findCodex } from './programs.js'

/** 这种模型要用的本机程序在哪 */
function programFor(brain, env = process.env) {
  const program = brain.kind === 'codex' ? findCodex(env, brain.path) : findClaude(env, brain.path)
  if (!program) throw new Error(brain.kind === 'codex' ? t('没找到 codex.exe。先装好 Codex，或在设置里填它的位置') : t('没找到 claude.exe。先装好 Claude Code，或在设置里填它的位置'))
  return program
}

/** 接口要密钥，命令行工具要程序位置、启动它的空文件夹和环境变量 */
export const settingFor = (brain, { vault, paths }) => (brain.kind === 'api' ? { key: vault.read(brain.baseURL) }
  : { program: programFor(brain), folder: paths.chatHome, environment: childEnvironment(process.env, paths.chatPlugins) })

/** `usage` 是用量账本 */
export const openSession = ({ vault, paths, usage, ...options }) => open({ ...options, onUsage: (used) => usage?.add(used), ...settingFor(options.brain, { vault, paths }) })

/** 问一次就走，写日记和整理记忆用 */
export async function askOnce(options, text) {
  const session = openSession(options)
  try { return await session.send(text) } finally { session.close() }
}
