import { ToolError } from './tools.js'

/** 只有这些类型会直接打开；脚本、程序、安装包、快捷方式、可能带宏的旧版 Office 文档等只在资源管理器里显示，由用户自己决定 */
const OPENABLE = [
  'pdf', 'txt', 'md', 'csv', 'rtf', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'jpeg', 'heic', 'gif', 'webp', 'bmp', 'mp4', 'mov', 'mkv', 'mp3', 'm4a', 'wav', 'flac',
]
export const canOpen = (file) => OPENABLE.includes(/\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase())

/** 不进去找的文件夹：系统的、隐藏的、依赖包 */
export const isSkippedFolder = (name) => /^[.$]/.test(name) || ['appdata', 'node_modules', '__pycache__', 'venv', 'site-packages'].includes(name.toLowerCase())

const plain = (name) => name.toLowerCase().normalize('NFKC').replace(/\s+/g, '')
export const matches = (name, wanted) => plain(name).includes(plain(wanted))

const NOT_APPS = /^https?:|\.(bat|cmd|ps1|vbs|vbe|jse?|ws[fh]|hta|reg|scr|msi|url|html?|txt|chm|pdf|rtf|docx?|md)$/i

/** 开始菜单里的应用。卸载程序、脚本、网页和说明文档不算 */
export function cleanApps(raw) {
  const isText = (value) => typeof value === 'string' && value !== ''
  return (Array.isArray(raw) ? raw : []).filter((app) => isText(app?.name) && isText(app.id) && !NOT_APPS.test(app.id) && !/uninstall|卸载/i.test(`${app.name} ${app.id}`))
}

/** 显示名跟着系统语言走，所以程序文件名也算：「记事本」和 notepad 都能找到 */
const namesOf = ({ name, id }) => [name, /([^\\/]+)\.exe$/i.exec(id)?.[1]].filter(Boolean).map(plain)

/** 完全同名优先，其次唯一的部分匹配；有多个就让对方挑 */
export function pickApp(wanted, apps) {
  const key = plain(wanted).replace(/\.exe$/, '')
  if (!key) throw new ToolError('没说要打开哪个应用')
  const exact = apps.find((app) => namesOf(app).includes(key))
  if (exact) return exact
  const partial = apps.filter((app) => namesOf(app).some((name) => name.includes(key)))
  if (partial.length === 1) return partial[0]
  if (!partial.length) throw new ToolError(`没找到叫「${wanted}」的应用`)
  throw new ToolError(`有好几个：${[...new Set(partial.map((app) => app.name))].slice(0, 6).join('、')}，要哪个？`)
}
