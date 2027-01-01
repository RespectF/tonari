import { t } from '../words.js'
import { findPlace, forecast } from './weather.js'
import { KEEP_DAYS } from './worklog.js'

const text = (description) => ({ type: 'string', description })
const define = (name, description, properties, required = []) => ({ name, description, inputSchema: { type: 'object', properties, required } })

const WEATHER = define('get_weather', '查一个城市今天起三天的天气', { city: text('城市名。不知道对方在哪个城市就先问'), region: text('这个城市在哪个省、州或国家，例如 浙江，免得查成同名的地方') }, ['city'])
const WORK = define('work_log', '看对方的编程助手（Claude Code、Codex 这些）最近跑完了什么：项目名、次数、时长。没有代码和对话内容', { days: { type: 'number', description: `看几天的：1 是只看今天，7 是最近七天，最多 ${KEEP_DAYS}` } }, ['days'])

/** 只看不改、不用问的两样，核心自己就能办：聊天时、后台办事时都能用 */
export class Looks {
  constructor({ worklog, fetch = globalThis.fetch, now = Date.now }) { Object.assign(this, { worklog, fetch, now }) }

  /** `place` 是定时的事里已经选好的城市，到时候不用再认一遍 */
  definitions({ place = null } = {}) {
    return [place ? define(WEATHER.name, `查${place.label}今天起三天的天气`, {}) : WEATHER, WORK]
  }

  has(name) { return name === WEATHER.name || name === WORK.name }
  activity(name) { return name === WEATHER.name ? t('正在查天气…') : t('正在看编程助手跑完了什么…') }

  async run(name, args, { place = null, signal } = {}) {
    if (name === WORK.name) {
      const days = Math.trunc(Number(args?.days ?? 1))
      if (!(days >= 1 && days <= KEEP_DAYS)) throw new Error(`days 要在 1 到 ${KEEP_DAYS} 之间`)
      return this.worklog.describe(days)
    }
    const tools = { fetch: this.fetch, signal }
    return forecast(tools, place ?? await findPlace(tools, args?.city, args?.region), this.now())
  }
}
