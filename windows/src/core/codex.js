import path from 'node:path'
import { isProgram, pathFolders, typedPath } from './claude.js'

const PLATFORMS = [['codex-win32-x64', 'x86_64-pc-windows-msvc'], ['codex-win32-arm64', 'aarch64-pc-windows-msvc']]

/**
 * Windows 上 codex 可能装在哪，只认真正的程序。`builds` 是 ChatGPT 桌面版放在 `OpenAI\Codex\bin` 下的各个版本，新的在前。
 * 商店安装目录（WindowsApps）里那份别的程序跑不了，跳过。
 */
export function codexCandidates({ configured, env, builds = [] }) {
  const { APPDATA = '', LOCALAPPDATA = '' } = env
  const inPackages = (modules) => PLATFORMS.flatMap(([name, target]) => [[modules, '@openai', 'codex', 'node_modules'], [modules]].map((parts) => path.win32.join(...parts, '@openai', name, 'vendor', target, 'bin', 'codex.exe')))
  const chosen = typedPath(configured)
  // 填了 npm 生成的 `codex.cmd`，用它旁边包里的程序
  if (chosen) return isProgram(chosen) ? [chosen] : inPackages(path.win32.join(path.win32.dirname(chosen), 'node_modules'))
  const known = [
    ...(LOCALAPPDATA ? [path.win32.join(LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'), ...builds.map((build) => path.win32.join(LOCALAPPDATA, 'OpenAI', 'Codex', 'bin', build, 'codex.exe'))] : []),
    ...(APPDATA ? inPackages(path.win32.join(APPDATA, 'npm', 'node_modules')) : []),
  ]
  const onPath = pathFolders(env).filter((folder) => !/[\\/]WindowsApps([\\/]|$)/i.test(folder))
  return [...new Set([...known, ...onPath.flatMap((folder) => [path.win32.join(folder, 'codex.exe'), ...inPackages(path.win32.join(folder, 'node_modules'))])])]
}
