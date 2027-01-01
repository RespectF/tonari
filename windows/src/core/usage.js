/** 用自己的模型 API 花了多少 token。按「哪天、哪家、哪个模型」各记一行，只有数字，没有聊天内容 */

const KEEP_DAYS = 400
const COUNTS = ['input', 'output', 'cached', 'calls', 'missed']
const NOTHING = Object.freeze(Object.fromEntries(COUNTS.map((key) => [key, 0])))

const two = (value) => String(value).padStart(2, '0')
/** `2027-01-08`，往前数 `back` 天 */
function dayKey(now, back = 0) {
  const date = new Date(now)
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() - back)
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`
}
const whole = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0)
const plus = (one, more) => Object.fromEntries(COUNTS.map((key) => [key, one[key] + more[key]]))
const total = (rows) => rows.reduce(plus, NOTHING)
const isSame = (one, other) => ['day', 'service', 'model'].every((key) => one[key] === other[key])

/** 存着的一行，看不懂返回 null */
export function tidyUsage(row) {
  if (!/^\d{4}-\d\d-\d\d$/.test(row?.day) || typeof row.service !== 'string' || typeof row.model !== 'string') return null
  return { day: row.day, service: row.service, model: row.model, ...Object.fromEntries(COUNTS.map((key) => [key, whole(row[key])])) }
}

/** 记一次请求；`input` 是 null 的，接口没说用了多少 */
export function addUsage(rows, { service, model, input = null, output = null, cached = 0 }, now) {
  const isMissed = input === null
  const fresh = { day: dayKey(now), service, model, input: whole(input), output: whole(output), cached: Math.min(whole(cached), whole(input)), calls: 1, missed: isMissed ? 1 : 0 }
  const old = rows.find((row) => isSame(row, fresh))
  const kept = rows.filter((row) => row !== old && row.day >= dayKey(now, KEEP_DAYS))
  return [...kept, { ...fresh, ...(old ? plus(old, fresh) : {}) }]
}

/** 设置里显示的：今天、近 7 天、这个月，和这个月各个模型的，用得多的在前 */
export function summarizeUsage(rows, now) {
  const today = dayKey(now)
  const past = rows.filter(({ day }) => day <= today)
  const month = past.filter(({ day }) => day.startsWith(today.slice(0, 7)))
  const models = month.reduce((list, row) => {
    const at = list.findIndex(({ service, model }) => service === row.service && model === row.model)
    return at < 0 ? [...list, { service: row.service, model: row.model, ...total([row]) }] : list.with(at, { ...list[at], ...plus(list[at], row) })
  }, [])
  return {
    today: total(past.filter(({ day }) => day === today)), week: total(past.filter(({ day }) => day >= dayKey(now, 6))), month: total(month),
    models: models.sort((a, b) => b.input + b.output - a.input - a.output),
  }
}
