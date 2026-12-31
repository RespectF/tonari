import { roomy, t } from './lang.js'
import { MAX_NOTE } from './memory.js'

/** 给模型看的原因，也会显示给用户 */
export class ToolError extends Error {}

export const MAX_FOLLOW_UP = 60
const WEEK_MINUTES = 7 * 24 * 60
const YEAR_MINUTES = 366 * 24 * 60
/** 笔记放在「文档」里的哪个文件夹，跟着语言走 */
export const notesFolder = () => t('邻桌笔记')

const text = (description, limit = 4000) => ({ kind: 'text', description, limit })
const line = (description, limit) => ({ kind: 'line', description, limit })
const number = (description, low, high) => ({ kind: 'number', description, low, high })
const whole = (description, low, high) => ({ ...number(description, low, high), isWhole: true })
const optional = (param) => ({ ...param, isOptional: true })

/**
 * 桌宠自带的全部本事。没列在这里的，除非你自己接了外面的工具，否则一律做不了：不能执行命令、改删文件、替人发消息、模拟点击。
 * 有 `question` 的会先弹卡片问用户，卡片内容必须和实际执行的一字不差。
 */
const TOOLS = {
  open_app: { summary: '打开或切换到本机的一个应用', params: { name: line('应用名字，中英文都行，例如 微信', 100) }, activity: ({ name }) => t('正在打开「{name}」…', { name }) },
  find_files: { summary: '按文件名在对方的个人文件夹里找文件，返回路径和修改时间，不读内容', params: { name: line('文件名里的关键词', 100) }, activity: ({ name }) => t('正在找「{name}」…', { name }) },
  open_file: {
    summary: '打开 find_files 找到的一个文件，会先问对方', params: { path: line('find_files 返回的完整路径', 1000) }, activity: () => t('正在打开文件…'),
    question: ({ path }) => ({ title: t('打开文件 {name}', { name: path.split(/[\\/]/).at(-1) }), detail: path }),
  },
  open_website: {
    summary: '在默认浏览器打开网页，会先问对方', params: { url: { ...line('完整网址', 300), read: webAddress } }, activity: () => t('正在打开网页…'),
    question: ({ url }) => ({ title: t('打开网页 {host}', { host: new URL(url).hostname }), detail: url }),
  },
  set_timer: {
    summary: '过一会儿由你弹气泡提醒对方，适合喝水、关火、开会这类短提醒', activity: () => t('正在定提醒…'),
    params: { text: text('到点时你要说的话，用你自己的口吻', 100), minutes: number('多少分钟后', 0.1, WEEK_MINUTES) },
  },
  list_timers: { summary: '看还有哪些没到点的提醒', params: {}, activity: () => t('正在看提醒…') },
  cancel_timer: { summary: '取消一个提醒', params: { id: whole('list_timers 里的编号', 1, 1e6) }, activity: () => t('正在看提醒…') },
  remember: {
    summary: '把关于对方、以后还用得上的一件事记进长期记忆，对方让你记住时用；不记密码、证件号这类东西', activity: () => t('正在翻小本子…'),
    params: { text: line('一句话，主语用“对方”，日期写具体年月日', MAX_NOTE) },
  },
  forget: { summary: '对方让你忘掉时，删掉一条长期记忆', params: { id: whole('记忆前面的编号', 1, 1e5) }, activity: () => t('正在翻小本子…') },
  follow_up: {
    summary: '对方随口提到以后几天有件大事时记下，到时候由你主动问一句结果。不是闹钟，对方要你准点提醒就用 set_timer 或 add_todo', activity: () => t('正在翻小本子…'),
    params: {
      about: line('一句话说清是什么事，不超过 40 字', MAX_FOLLOW_UP), day: line('哪天问，写成 2027-01-08 这样，一般是事情结束的当天或第二天', 10),
      hour: whole('几点以后问，9 到 21，挑事情结束后的钟点', 0, 23),
    },
  },
  drop_follow_up: { summary: '对方说不用问了，就从惦记清单里去掉一件', params: { id: whole('清单前面的编号', 1, 1e5) }, activity: () => t('正在翻小本子…') },
  add_note: {
    summary: '写一篇笔记，存成「文档」里笔记文件夹下的文本文件，会先问对方', params: { title: line('标题', 100), content: text('正文，纯文本') }, activity: () => t('正在写笔记…'),
    question: ({ title, content }) => ({ title: t('写一篇笔记：{title}', { title }), detail: content }),
  },
  add_todo: {
    summary: '往「文档」里笔记文件夹下的待办文件加一条待办，会先问对方', activity: () => t('正在加待办…'),
    params: { title: line('待办内容', 100), minutes_from_now: optional(number('多少分钟后提醒，不需要就不填', 0.1, YEAR_MINUTES)) },
    question: ({ title, minutes_from_now: minutes }) => ({ title: t('加一条待办'), detail: `${title}${minutes === undefined ? '' : `\n${t('{time}后提醒', { time: spoken(minutes) })}`}` }),
  },
  set_volume: { summary: '调系统音量', params: { percent: whole('0 到 100，0 是静音', 0, 100) }, activity: () => t('正在调音量…') },
}

/** 只在后台办事时有；聊天里要她看文件，是你自己拖给她 */
const TASK_TOOLS = {
  read_file: {
    summary: '看一个文件里写了什么，会先问对方。图片看不了；PDF、Word 和纯文本都行，最多看前两万字', params: { path: { ...line('find_files 返回的完整路径', 1000), read: fullPath } }, activity: () => t('正在看文件…'),
    question: ({ path }) => ({ title: t('看文件 {name}', { name: path.split(/[\\/]/).at(-1) }), detail: path }),
  },
}
const ALL = { ...TOOLS, ...TASK_TOOLS }

export const TOOL_NAMES = Object.keys(TOOLS)

/** MCP 的写法 */
const define = (tools) => Object.entries(tools).map(([name, { summary, params }]) => ({
  name, description: summary,
  inputSchema: {
    type: 'object', properties: Object.fromEntries(Object.entries(params).map(([key, param]) => [key, { type: param.kind === 'number' ? 'number' : 'string', description: param.description }])),
    required: Object.keys(params).filter((key) => !params[key].isOptional),
  },
}))
export const toolDefinitions = define(TOOLS)
/** 在后台办事时能用的，具体给哪些由共用核心挑 */
export const taskDefinitions = define(ALL)

/** 没在拼表情、也没在拼印度那边文字的连接符：别处用不上，出现就是在藏东西 */
const STRAY = /(?<![\p{Emoji}--\p{ASCII}])\uFE0F(?!\u20E3)|(?<![\p{Emoji}--\p{ASCII}]\uFE0F?|[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA])\u200D|(?<![\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA])\u200D(?![\p{Emoji}--\p{ASCII}])/gv
/** 换行、制表和拼字用的连接符留着，其余看不见的字去掉，免得有人把话藏在里面，你看到的和实际内容不一样 */
export const visible = (raw) => String(raw ?? '').replace(/\r\n/g, '\n').replace(/(?![\n\t\u200D\uFE0F])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu, '').replace(STRAY, '')

/** 只放行普通网址，挡掉 file:、javascript: 和会唤起其他程序的自定义协议 */
function webAddress(raw) {
  let url
  try { url = new URL(raw.includes('://') ? raw : `https://${raw}`) } catch { url = null }
  const isPlain = url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && (url.hostname.includes('.') || url.hostname === 'localhost')
  if (!isPlain) throw new ToolError('网址不对，只能打开 http 或 https 开头的网页')
  return url.href
}

/** 卡片上要看得出是哪个文件，所以只收完整路径。网络上的地址不收：光是去看一眼，就会把登录信息报给对方的电脑 */
function fullPath(raw) {
  if (!/^([a-z]:[\\/]|\/(?![\\/]))/i.test(raw) || raw.split(/[\\/]/).includes('..')) throw new ToolError('path 要写本机的完整路径，先用 find_files 找')
  return raw
}

function readText(key, param, raw) {
  const plain = visible(typeof raw === 'string' ? raw : '').trim()
  const value = param.kind === 'line' ? plain.split(/\n+/).join(' ') : plain
  if (!value) throw new ToolError(`缺少参数 ${key}`)
  const limit = roomy(param.limit)
  if ([...value].length > limit) throw new ToolError(`参数 ${key} 太长，最多 ${limit} 字`)
  return param.read ? param.read(value) : value
}

function readNumber(key, param, raw) {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN
  if (!Number.isFinite(value)) throw new ToolError(`缺少参数 ${key}`)
  if (value < param.low || value > param.high) throw new ToolError(`参数 ${key} 要在 ${param.low} 到 ${param.high} 之间`)
  return param.isWhole ? Math.trunc(value) : value
}

/** 校验模型给的参数，返回 `{ name, input }`；不对就抛出说明。`isOnTask` 是在后台办事 */
export function parseCall(name, args, { isOnTask = false } = {}) {
  const tools = isOnTask ? ALL : TOOLS
  const tool = Object.hasOwn(tools, name) ? tools[name] : null
  if (!tool) throw new ToolError(`没有「${name}」这个工具`)
  const given = args && typeof args === 'object' ? args : {}
  const present = Object.entries(tool.params).filter(([key, param]) => !param.isOptional || (given[key] !== undefined && given[key] !== null))
  return { name, input: Object.fromEntries(present.map(([key, param]) => [key, param.kind === 'number' ? readNumber(key, param, given[key]) : readText(key, param, given[key])])) }
}

export const questionFor = ({ name, input }) => ALL[name].question?.(input) ?? null
export const activityOf = ({ name, input }) => ALL[name].activity(input)
/** 带回来的内容是别人写的，文件名也算 */
export const bringsOutside = ({ name }) => ['find_files', 'read_file'].includes(name)

export function spoken(minutes) {
  if (minutes < 1) return t('{count} 秒', { count: Math.round(minutes * 60) })
  if (minutes < 60) return t('{count} 分钟', { count: Math.round(minutes) })
  const [hours, rest] = [Math.floor(minutes / 60), Math.floor(minutes) % 60]
  return rest ? t('{hours} 小时 {minutes} 分', { hours, minutes: rest }) : t('{count} 小时', { count: hours })
}
