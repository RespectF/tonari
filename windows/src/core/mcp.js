import { toolDefinitions } from './tools.js'

/** 聊天进程调用工具时用的协议（MCP，一行一条 JSON-RPC）。通知和读不懂的不用回，返回 null */
export function readRequest(line) {
  let root
  try { root = JSON.parse(line) } catch { return null }
  return root && root.id !== undefined && root.id !== null && typeof root.method === 'string' ? { id: root.id, method: root.method, params: root.params ?? {} } : null
}

const answer = (id, result) => `${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`

/** `call(名字, 参数)` 真正去办事，返回 `{ text, isError }` */
export async function respond({ id, method, params }, call) {
  if (method === 'initialize') return answer(id, { protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'desk', version: '1' } })
  if (method === 'tools/list') return answer(id, { tools: toolDefinitions })
  if (method === 'ping') return answer(id, {})
  if (method !== 'tools/call') return `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `不支持 ${method}` } })}\n`
  const { text, isError } = await call(String(params.name ?? ''), params.arguments)
  return answer(id, { content: [{ type: 'text', text }], isError })
}
