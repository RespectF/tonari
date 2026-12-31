import path from 'node:path'

/** 不加载用户配置，内置工具（命令行、读写文件等）全部关掉。`toolServer` 是桌宠自己的工具通道，不给就只会聊天；--safe-mode 会连它一起屏蔽，所以给工具时不用 */
export const claudeArguments = (model, system, toolServer = null) => [
  '-p', ...(toolServer ? ['--mcp-config', JSON.stringify({ mcpServers: { desk: toolServer } }), '--allowedTools', 'mcp__desk'] : ['--safe-mode']), '--setting-sources', '', '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands', '--tools', '',
  '--model', model || 'sonnet', '--system-prompt', system, '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose',
]

/** `jpeg` 是图片的 base64 */
export function encodeUserLine(text, jpeg = null) {
  const picture = jpeg ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } }] : []
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [...picture, { type: 'text', text }] } })}\n`
}

/** 一行输出：`{ began }`、`{ delta }`、`{ finished }`、`{ error }` 或 null */
export function parseClaudeLine(line) {
  let root
  try { root = JSON.parse(line) } catch { return null }
  if (root.type === 'stream_event') {
    if (root.event?.type === 'message_start') return { began: true }
    const delta = root.event?.delta
    return delta?.type === 'text_delta' && delta.text ? { delta: delta.text } : null
  }
  if (root.type !== 'result') return null
  const text = root.result ?? ''
  return root.is_error || !text ? { error: text || '没有收到回复' } : { finished: text }
}

/** 资源管理器的「复制文件地址」会带上引号 */
export const typedPath = (raw) => (raw ?? '').trim().replace(/^"(.*)"$/, '$1')

export const isProgram = (file) => /\.exe$/i.test(file)

export const pathFolders = ({ PATH = '', Path = '' }) => (PATH || Path).split(';').map(typedPath).filter(Boolean)

/**
 * Windows 上 claude 可能装在哪。只认真正的程序：npm 生成的 `.cmd` 要经过命令行解释器，
 * 提示词里的引号和换行会被它改掉，所以直接找包里的 `claude.exe`。
 */
export function claudeCandidates({ configured, env }) {
  const { USERPROFILE = '', APPDATA = '', LOCALAPPDATA = '' } = env
  const inPackage = ['node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe']
  const chosen = typedPath(configured)
  // 填了 npm 生成的 `claude.cmd`，用它旁边包里的程序
  if (chosen) return [isProgram(chosen) ? chosen : path.win32.join(path.win32.dirname(chosen), ...inPackage)]
  const fromPath = pathFolders(env).flatMap((folder) => [path.win32.join(folder, 'claude.exe'), path.win32.join(folder, ...inPackage)])
  const known = [
    USERPROFILE && path.win32.join(USERPROFILE, '.local', 'bin', 'claude.exe'),
    APPDATA && path.win32.join(APPDATA, 'npm', ...inPackage),
    LOCALAPPDATA && path.win32.join(LOCALAPPDATA, 'Programs', 'claude', 'claude.exe'),
  ].filter(Boolean)
  return [...new Set([...known, ...fromPath])]
}

const PASSED = [
  'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'SYSTEMROOT', 'SYSTEMDRIVE',
  'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'LANG', 'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH', 'CODEX_HOME', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'HOME',
]

/** 只传必要的环境变量；`DESKPET_CHILD` 让插件忽略桌宠自己的聊天进程；外接工具带回来的内容可能有两万字，超过它默认的上限会被挪进文件，她就读不到了 */
export function childEnvironment(env, plugins) {
  const kept = Object.entries(env).filter(([name]) => PASSED.includes(name.toUpperCase()))
  return { ...Object.fromEntries(kept), DESKPET_CHILD: '1', CLAUDE_CODE_PLUGIN_CACHE_DIR: plugins, MAX_MCP_OUTPUT_TOKENS: '60000' }
}
