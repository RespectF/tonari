import { msg, t } from '../words.js'
import { spokenWhen } from './when.js'

const text = (description, choices) => ({ type: 'string', description, ...(choices ? { enum: choices } : {}) })

/**
 * 到点去办的时候能给她用的，两端都有的几样。`isAsking` 是每次先弹卡片的，`canSkip` 是可以设成不用再问的，`isChange` 是会改东西的。
 * 日历、外接的工具由桌宠报上来（`extras`），写法一样
 */
const BASE = [
  { name: 'get_weather', label: msg('查天气'), detail: msg('发出去的只有城市的位置。数据来自 Open-Meteo') },
  { name: 'work_log', label: msg('看编程助手跑完了什么'), detail: msg('项目名、次数和时长，没有代码和对话') },
  { name: 'find_files', label: msg('找文件'), detail: msg('只看文件名，不看内容') },
  { name: 'read_file', label: msg('看文件'), detail: msg('看哪个文件，每次都先问你'), isAsking: true },
  { name: 'add_note', label: msg('写笔记'), detail: msg('只能新写一篇，不改旧的'), isAsking: true, canSkip: true },
  { name: 'add_todo', label: msg('加待办'), detail: msg('加之前都先问你'), isAsking: true },
]

const isOutside = ({ name }) => name.includes('__')
/** 全部能挑的：日历在最前，外接的在最后 */
export const choicesWith = (extras) => [
  ...extras.filter(({ name }) => name === 'read_calendar'), ...BASE.map((one) => ({ ...one, label: t(one.label), detail: t(one.detail) })), ...extras.filter(({ name }) => name !== 'read_calendar'),
].map(({ name, label, detail = '', isAsking = false, canSkip = false, isChange = false }) => ({ name, label, detail, isAsking, canSkip, isChange }))

/** 聊天时她多出来的三样：定下来（改也是它）、看定了哪些、不要了 */
export function scheduleTools(extras) {
  const names = choicesWith(extras).filter((one) => !isOutside(one)).map(({ name, label }) => `${name} ${label}`).join('；')
  return [
    {
      name: 'set_schedule',
      description: '对方要你以后到点去办一件事，或者定期做一件事时，用它定下来，会先弹卡片让对方确认。对方说了“每天”“每周一”“每个工作日”“以后都”“明天下午三点帮我……”都用它。kind：到点只是叫对方一声、说句话的填 remind；要你去查、去看、去写的填 task。只是“多少分钟后叫我”用 set_timer；现在就办的用 start_task。',
      inputSchema: {
        type: 'object', required: ['kind', 'title', 'brief', 'repeat', 'time'],
        properties: {
          kind: text('remind 或 task', ['remind', 'task']), title: text('一句话，不超过 12 字'), brief: text('remind 填到点要说的话，用你自己的口吻；task 填要办成什么样，到时候看不到你们的聊天，要写清楚'),
          repeat: text('daily 每天；weekly 每周的某几天；monthly 每月某一天，没有这一天的月份会放在最后一天；once 只一次', ['daily', 'weekly', 'monthly', 'once']),
          days: text('weekly 时填，1 是周一，7 是周日，逗号隔开，例如 1,2,3,4,5'), date: text('monthly 时填几号；once 时填 2027-01-08 这样的日期'), time: text('24 小时制，例如 09:00。对方没说几点，就先问，别自己定'),
          uses: text(`task 填到时候要用到的工具，逗号隔开，只填用得上的，没填的到时候用不了。办完的结果本来就会在聊天里说给对方，对方没说要写下来、记下来，就别填 add_note。可选：${names}。对方自己接的外面的工具也能填，写它的完整名字（带 __ 的）`),
          city: text('用到 get_weather 时必填：城市名。不知道对方在哪个城市就先问'), region: text('这个城市在哪个省、州或国家，例如 浙江，免得查成同名的地方'),
          id: text('改已经定好的，填 list_schedules 里的编号，其余的也要重新写全；新定的不填'),
        },
      },
    },
    { name: 'list_schedules', description: '看定好了哪些到点要办的事、到点要说的话。对方问起、要改、要停的时候用', inputSchema: { type: 'object', properties: {}, required: [] } },
    { name: 'stop_schedule', description: '对方说以后不用了，就去掉一件定好的', inputSchema: { type: 'object', properties: { id: text('list_schedules 里的编号') }, required: ['id'] } },
  ]
}
export const isScheduleTool = (name) => ['set_schedule', 'list_schedules', 'stop_schedule'].includes(name)

const STARTERS = [
  { title: msg('早报'), detail: msg('今天的日程和天气，挑要紧的说三句'), brief: msg('看今天的日程和天气，挑要紧的说三句。'), when: { repeat: 'weekly', days: [1, 2, 3, 4, 5], time: '09:00' }, uses: ['read_calendar', 'get_weather'] },
  { title: msg('早报'), detail: msg('今天的天气，和昨天跑完了什么'), brief: msg('看今天的天气，再看昨天编程助手跑完了什么，挑要紧的说三句。'), when: { repeat: 'weekly', days: [1, 2, 3, 4, 5], time: '09:00' }, uses: ['get_weather', 'work_log'] },
  { title: msg('收工小结'), detail: msg('今天编程助手跑完了什么，按项目理一理'), brief: msg('看今天编程助手跑完了什么，按项目理一理，说三句。'), when: { repeat: 'weekly', days: [1, 2, 3, 4, 5], time: '18:30' }, uses: ['work_log'] },
  { title: msg('每周回顾'), detail: msg('这一周做了什么，写成一篇笔记'), brief: msg('把这一周编程助手跑完的事，按项目理成一篇笔记，写清做了什么、花了多久。'), when: { repeat: 'weekly', days: [5], time: '18:00' }, uses: ['work_log', 'add_note'] },
]

/** 现成的几样，点了就填好。用得上的工具这台电脑没有，就换下一种；已经定过同名的不再给 */
export function startersFor(choices, taken) {
  const names = choices.map(({ name }) => name)
  const fitting = STARTERS.filter(({ uses }) => uses.every((name) => names.includes(name))).map((one) => ({ ...one, title: t(one.title), detail: t(one.detail), brief: t(one.brief), timing: spokenWhen(one.when) }))
  return fitting.filter((one, index) => !taken.includes(one.title) && fitting.findIndex(({ title }) => title === one.title) === index)
}
