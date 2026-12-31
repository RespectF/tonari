import { dateKey } from '../days.js'
import { t, tongue } from '../words.js'

/** 免密钥、只限非商业用途的公开接口；数据照 CC BY 4.0 署名。发出去的只有城市名和位置 */
const PLACES = 'https://geocoding-api.open-meteo.com/v1/search'
const FORECAST = 'https://api.open-meteo.com/v1/forecast'
/** 最多连着问三次，加起来要比桌宠那边等得短 */
const WAIT_MS = 8_000
const [MAX_NAME, MAX_FOUND, DAYS] = [40, 5, 3]
const TONGUES = { en: 'en', ja: 'ja' }

/** 天气代号怎么说（WMO 4677 里它会给的那些） */
const SKY = [
  [[0], '晴'], [[1], '大致晴'], [[2], '多云'], [[3], '阴'], [[45, 48], '有雾'], [[51, 53, 55], '毛毛雨'], [[56, 57, 66, 67], '冻雨'], [[61, 80], '小雨'], [[63, 81], '中雨'], [[65, 82], '大雨'],
  [[71, 85], '小雪'], [[73], '中雪'], [[75, 86], '大雪'], [[77], '米雪'], [[95], '雷雨'], [[96, 99], '雷雨带冰雹'],
]
const skyOf = (code) => SKY.find(([codes]) => codes.includes(code))?.[1] ?? '天气不明'

/** 地名是别人能改的数据，只留字母、空格这些，免得藏着话 */
const plain = (value) => String(value ?? '').replace(/\s+/g, ' ').replace(/[^\p{L}\p{M}\p{N} .'’()-]/gu, '').trim().slice(0, MAX_NAME)
const isNear = (value, limit) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit

async function read(fetch, address, query, signal) {
  const stop = AbortSignal.timeout(WAIT_MS)
  let response
  try {
    response = await fetch(`${address}?${new URLSearchParams(query)}`, { redirect: 'error', signal: signal ? AbortSignal.any([signal, stop]) : stop })
  } catch { throw new Error(t('天气那边没连上，过一会儿再试')) }
  if (!response.ok) throw new Error(t('天气那边出错了（{status}），过一会儿再试', { status: response.status }))
  return response.json().catch(() => { throw new Error(t('天气那边的回话看不懂，过一会儿再试')) })
}

/** `isClose` 时连哪个市也写上 */
function placeOf(found, isClose = false) {
  const [name, area, county, country] = [found.name, found.admin1, isClose ? found.admin2 : '', found.country].map(plain)
  if (!name || !isNear(found.latitude, 90) || !isNear(found.longitude, 180)) return null
  const where = [...new Set([area, county, country])].filter((part) => part && part !== name)
  return { label: where.length ? t('{city}（{area}）', { city: name, area: where.join(t('，')) }) : name, latitude: found.latitude, longitude: found.longitude, isBig: found.population > 0, id: found.id, words: [found.admin1, found.admin2, found.country] }
}

/** 找城市，人多的排前面。同名的很多，要给人看清是哪个省的 */
async function search({ fetch, signal }, name, language) {
  const { results } = await read(fetch, PLACES, { name, count: 10, language, format: 'json' }, signal)
  const found = (Array.isArray(results) ? results : []).toSorted((one, other) => (other.population ?? 0) - (one.population ?? 0))
  const labels = found.map((one) => placeOf(one)?.label)
  // 同一个省里还有同名的，写到市才分得清
  return found.map((one, index) => placeOf(one, labels.indexOf(labels[index]) !== labels.lastIndexOf(labels[index]))).filter(Boolean)
}

const asCity = (value) => {
  const name = String(value ?? '').trim()
  if (!name) throw new Error(t('还没写哪个城市'))
  if ([...name].length > MAX_NAME || /[\n\r]/.test(name)) throw new Error(t('城市名太长了'))
  return name
}
const trimmed = ({ label, latitude, longitude }) => ({ label, latitude, longitude })

/** 给你挑的几个候选 */
export async function findPlaces(tools, city) {
  const found = await search(tools, asCity(city), TONGUES[tongue()] ?? 'zh')
  return { places: found.slice(0, MAX_FOUND).map(trimmed), isSure: found.some((place) => place.isBig) }
}

const matches = (place, region) => place.words.some((word) => { const [one, other] = [String(word ?? ''), region].map((text) => text.toLowerCase()); return one !== '' && (one.includes(other) || other.includes(one)) })

/** 她说的那个城市。对不上省份的不猜，把找到的告诉她，让她换个写法 */
export async function findPlace(tools, city, region = '') {
  const [name, area] = [asCity(city), String(region ?? '').trim().slice(0, MAX_NAME)]
  const found = await search(tools, name, TONGUES[tongue()] ?? 'zh')
  if (!area && found.some((place) => place.isBig)) return trimmed(found[0])
  const right = area && found.find((place) => matches(place, area))
  if (right) return trimmed(right)
  // 省名可能是用另一种语言写的，按编号对回来
  const abroad = area && (await search(tools, name, 'en')).find((place) => matches(place, area))
  if (abroad) return trimmed(found.find(({ id }) => id === abroad.id) ?? abroad)
  const others = found.slice(0, MAX_FOUND).map(({ label }) => label).join('；')
  throw new Error(`${area ? `没找到${area}的「${name}」` : `「${name}」没有对得上的大城市`}${others ? `，找到的是：${others}` : ''}。换成拼音或英文名，并写上省份再查一次`)
}

/** 今天起三天的天气，给模型看的 */
export async function forecast(tools, { label, latitude, longitude }, now) {
  const { daily } = await read(tools.fetch, FORECAST, { latitude, longitude, daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', timezone: 'auto', forecast_days: DAYS }, tools.signal)
  if (!Array.isArray(daily?.time) || !daily.time.length) throw new Error(t('天气那边的回话看不懂，过一会儿再试'))
  const today = dateKey(new Date(now))
  const lines = daily.time.slice(0, DAYS).map((day, index) => {
    const [low, high, wet] = [daily.temperature_2m_min, daily.temperature_2m_max, daily.precipitation_probability_max].map((list) => Number(list?.[index]))
    const rain = Number.isFinite(wet) ? `，下雨下雪的可能 ${Math.round(wet)}%` : ''
    return `${plain(day)}${day === today ? '（今天）' : ''}：${skyOf(daily.weather_code?.[index])}，${Math.round(low)}～${Math.round(high)}℃${rain}`
  })
  return [`${label}的天气：`, ...lines, '（数据来自 Open-Meteo）'].join('\n')
}

/** 存着的位置，收拾一遍再用 */
export function tidyPlace(raw) {
  if (!raw || typeof raw.label !== 'string' || !isNear(raw.latitude, 90) || !isNear(raw.longitude, 180)) return null
  return { label: raw.label.replace(/\s+/g, ' ').trim().slice(0, 120), latitude: raw.latitude, longitude: raw.longitude }
}
