import path from 'node:path'
import { isProgram, pathFolders, typedPath } from './claude.js'
import { t } from './lang.js'
import { toolDefinitions } from './tools.js'

export const CODEX_ARGUMENTS = ['app-server']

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

const ID = { hello: 0, config: 1, models: 2, start: 3, tools: 4, account: 5, firstTurn: 10 }

/** 只留调用我们自己工具所需的部分，其余能动电脑、上网、派生代理的都关掉 */
const DISABLED = [
  'apps', 'plugins', 'computer_use', 'browser_use', 'browser_use_external', 'hooks', 'goals', 'image_generation',
  'memories', 'multi_agent', 'multi_agent_v2', 'shell_tool', 'unified_exec', 'remote_control', 'js_repl',
]
/** 纯聊天只会出现这些；冒出别的，说明它带着我们不认识的本事 */
const EXPECTED = ['userMessage', 'agentMessage', 'reasoning', 'dynamicToolCall', 'contextCompaction']

const line = (message) => `${JSON.stringify(message)}\n`
const nothing = () => ({ lines: [] })
const refuse = (reason) => ({ lines: [], refused: reason })
const unsafe = () => refuse(t('这个版本的 Codex 关不掉它自带的工具，为安全起见没有接上。更新 ChatGPT 桌面版或 Codex 后再试，也可以在设置里改用自己的模型 API。'))
const failure = (reason) => refuse(t('Codex 没接上：{reason}', { reason: String(reason).slice(0, 200) }))
const isEmpty = (tools) => Boolean(tools) && typeof tools === 'object' && Object.keys(tools).length === 0

/**
 * 和 `codex app-server` 对话的状态机（一行一条 JSON-RPC），和 Mac 版的 `CodexSession` 同一套规则。
 *
 * Codex 本来是编程工具，会带上命令行和你装的其他工具。这里只要它聊天，所以先关掉这些，
 * 再向它核实确实关干净了；核实不了就不发任何消息。
 * 每读一行得到 `{ lines: 要写回去的, event?, call?, refused?: 不能再聊的原因 }`。
 */
export class CodexTalk {
  constructor({ model, system, folder, hasTools }) {
    Object.assign(this, { model: model.trim(), system, folder, hasTools, servers: null, chosen: null, thread: null, isReady: false, waiting: null, turn: ID.firstTurn, said: '' })
  }

  opening() {
    return [
      line({ method: 'initialize', id: ID.hello, params: { clientInfo: { name: 'desk_pet', title: 'Desk Pet', version: '1.0.0' }, capabilities: { experimentalApi: true } } }),
      line({ method: 'initialized', params: {} }), line({ method: 'account/read', id: ID.account, params: {} }),
      line({ method: 'config/read', id: ID.config, params: {} }), line({ method: 'model/list', id: ID.models, params: {} }),
    ]
  }

  /** 还没核实完就先攒着，核实完再发。`jpeg` 是图片的 base64 */
  asking(text, jpeg = null) {
    const input = [...(jpeg ? [{ type: 'image', url: `data:image/jpeg;base64,${jpeg}` }] : []), { type: 'text', text }]
    this.said = ''
    if (this.isReady) return [this.#startTurn(input)]
    this.waiting = input
    return []
  }

  #startTurn(input) {
    this.turn += 1
    return line({ method: 'turn/start', id: this.turn, params: { threadId: this.thread, input } })
  }

  toolReply({ id }, { text, isError }) { return line({ id, result: { success: !isError, contentItems: [{ type: 'inputText', text }] } }) }

  reading(raw) {
    let root
    try { root = JSON.parse(raw) } catch { return nothing() }
    if (!root || typeof root !== 'object') return nothing()
    const { method, id, params } = root
    if (typeof method !== 'string') return this.#readReply(root)
    if (id === undefined) return this.#readNotice(method, params ?? {})
    if (method === 'item/tool/call') return { lines: [], call: { id, name: String(params?.tool ?? ''), values: params?.arguments ?? {} } }
    // 申请执行命令、改文件之类，一律不答应
    return { lines: [line({ id, error: { code: -32601, message: 'not supported' } })] }
  }

  // —— 对方的回复 ——

  #readReply({ id, error, result }) {
    // 旧版问不出登录情况，照常往下走
    if (id === ID.account) return result?.requiresOpenaiAuth === true && !result.account ? refuse(t('Codex 还没登录。打开 ChatGPT 桌面版，或在终端运行一次 codex，登录好再试')) : nothing()
    if (error) return failure(error.message ?? t('未知原因'))
    if (id === ID.config) {
      this.servers = Object.keys(result?.config?.mcp_servers ?? {})
      return this.#startThread()
    }
    if (id === ID.models) {
      const models = Array.isArray(result?.data) ? result.data : []
      this.chosen = this.model || (models.find((item) => item.isDefault === true) ?? models[0])?.id
      return this.chosen ? this.#startThread() : refuse(t('Codex 没有可用的模型，先在终端运行 codex login 看看'))
    }
    if (id === ID.start) return this.#checkThread(result ?? {})
    if (id === ID.tools) return this.#checkTools(result ?? {})
    return nothing()
  }

  #startThread() {
    const { servers, chosen: model, folder: cwd, system: baseInstructions } = this
    if (!servers || !model) return nothing()
    const config = {
      web_search: 'disabled', project_doc_max_bytes: 0, model_reasoning_effort: 'low',
      features: Object.fromEntries(DISABLED.map((name) => [name, false])), mcp_servers: Object.fromEntries(servers.map((name) => [name, { enabled: false }])),
    }
    return { lines: [line({ method: 'thread/start', id: ID.start, params: {
      model, cwd, approvalPolicy: 'never', sandbox: 'read-only', ephemeral: true, environments: [], isolatedDynamicTools: true, config,
      baseInstructions, developerInstructions: '只用声明给你的工具，不写代码，不提你是编程助手。',
      dynamicTools: this.hasTools ? toolDefinitions.map((tool) => ({ type: 'function', ...tool })) : [],
    } })] }
  }

  /** 只读、不联网、没有执行环境，三样缺一不可 */
  #checkThread({ thread, approvalPolicy, sandbox }) {
    if (typeof thread?.id !== 'string') return failure(t('没有返回会话'))
    const isSafe = approvalPolicy === 'never' && sandbox?.type === 'readOnly' && sandbox.networkAccess !== true && Array.isArray(thread.environments) && !thread.environments.length
    if (!isSafe) return unsafe()
    this.thread = thread.id
    return { lines: [line({ method: 'mcpServerStatus/list', id: ID.tools, params: { threadId: thread.id } })] }
  }

  /** 你装的其他工具必须一个都不剩；没说清有没有，也当有 */
  #checkTools({ data, nextCursor }) {
    if (!this.thread || !Array.isArray(data) || nextCursor || !data.every((server) => isEmpty(server?.tools))) return unsafe()
    this.isReady = true
    const { waiting } = this
    this.waiting = null
    return { lines: waiting ? [this.#startTurn(waiting)] : [] }
  }

  // —— 对方的通知 ——

  #readNotice(method, { item, status, delta, turn }) {
    // 本该全关掉的工具又启动了
    if (method === 'mcpServer/startupStatus/updated') return ['starting', 'ready'].includes(status) ? unsafe() : nothing()
    if (method === 'item/started') {
      if (!EXPECTED.includes(item?.type)) return unsafe()
      return item.type === 'agentMessage' ? { lines: [], event: { began: true } } : nothing()
    }
    if (method === 'item/agentMessage/delta') return typeof delta === 'string' && delta ? { lines: [], event: { delta } } : nothing()
    if (method === 'item/completed' && item?.type === 'agentMessage' && item.text) this.said = item.text
    if (method !== 'turn/completed') return nothing()
    if (turn?.status === 'completed' && this.said) return { lines: [], event: { finished: this.said } }
    const reason = turn?.error?.message
    return { lines: [], event: { error: reason ? `Codex：${String(reason).slice(0, 200)}` : t('没有收到回复') } }
  }
}
