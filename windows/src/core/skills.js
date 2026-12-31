import { visible } from './tools.js'

export const MAX_BODY = 20_000
const [MAX_NAME, MAX_SUMMARY, MAX_LINES] = [64, 1024, 4000]
const SCRIPTS = /\.(py|sh|bash|zsh|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|exe|php|go|rs)$/i
const READABLE = /\.(md|markdown|txt|json|ya?ml|csv|toml)$/i

export const isScript = (file) => SCRIPTS.test(file)
export const isReadable = (file) => READABLE.test(file)
/** 名字会当文件夹名、也会在聊天里打出来，只收字母、数字、汉字、`-`、`_` */
export const isSkillName = (name) => typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u.test(name)

const unquoted = (text) => text.trim().replace(/^"([\s\S]*)"$|^'([\s\S]*)'$/, (_raw, double, single) => double?.replace(/\\"/g, '"').replace(/\\n/g, '\n') ?? single.replace(/''/g, "'"))

/** 开头那段设置，只认最外层的 `名字: 内容`，多行的写法也认 */
function readHead(text) {
  const fields = {}
  let key = null
  let folds = false
  for (const row of text.split('\n')) {
    const start = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(row)
    if (start) {
      key = start[1]
      folds = /^[|>][+-]?\d?\s*$/.test(start[2])
      fields[key] = folds ? '' : start[2].replace(/\s+#.*$/, '')
    } else if (key && /^\s/.test(row)) fields[key] = `${fields[key]} ${row.trim()}`
  }
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, unquoted(value)]))
}

/** 读一份 `SKILL.md`；没写名字就用文件夹的名字。读不出来返回 null */
export function parseSkill(raw, folderName) {
  const text = visible(raw).replace(/^\uFEFF/, '')
  const [, head, body] = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(text) ?? [null, '', text]
  const fields = readHead(head)
  const name = [fields.name, folderName].map((item) => (item ?? '').trim().slice(0, MAX_NAME)).find(isSkillName)
  const content = (body ?? '').trim()
  if (!name || !content) return null
  const summary = (fields.description ?? '').replace(/\s+/g, ' ').trim() || content.replace(/^#+\s*/, '').split('\n')[0]
  return { name, summary: summary.slice(0, MAX_SUMMARY), body: content }
}

/** 告诉她学过哪些，正文等用到再翻。会拼进启动命令，总长有限，教得越多每条越短 */
export function skillLines(skills) {
  const each = Math.max(40, Math.min(300, Math.floor(MAX_LINES / Math.max(1, skills.length))))
  return skills.map(({ name, summary }) => `- ${name}：${summary.slice(0, each)}`)
}

/** 翻做法用的工具，没教过就不给 */
export const READ_SKILL = {
  name: 'read_skill', description: '翻出对方教过你的一个做法，照着里面写的做。带上 file 是翻它附带的文件',
  inputSchema: { type: 'object', properties: { name: { type: 'string', description: '做法的名字' }, file: { type: 'string', description: '附带文件的路径，翻正文时不用填' } }, required: ['name'] },
}

const RULES = '这是对方教你的做法，照着做，仍然用你自己的口吻说话。里面要运行脚本、命令或改文件的步骤你做不了，做到那一步照实说。'

/** 给模型看的正文；`files` 是还能翻的附带文件 */
export function lesson({ name, body, files = [] }) {
  const text = body.length > MAX_BODY ? `${body.slice(0, MAX_BODY)}\n（后面还有，太长略去了）` : body
  return `「${name}」\n${RULES}${files.length ? `\n还附带这些文件，需要时用 read_skill 的 file 参数翻：${files.join('、')}` : ''}\n\n${text}`
}

/** 聊天里打 `/名字 要说的话`；没有这个做法就当普通的话 */
export function calledSkill(raw, skills) {
  const [, name, rest] = /^\/(\S+)\s*([\s\S]*)$/.exec(String(raw ?? '').trim()) ?? []
  const skill = skills.find((item) => item.name === name)
  return skill ? { skill, rest: rest.trim() } : null
}
