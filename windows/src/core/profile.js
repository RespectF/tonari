import { t } from './lang.js'

export const MAX_NAME = 20
export const MAX_ABOUT = 300
const visible = (text) => String(text ?? '').replace(/[\p{Cf}]|(?![\n\t])\p{Cc}/gu, '')
const cut = (text, limit) => [...text].slice(0, limit).join('')

/** 你是谁：设置里填的，几个角色共用。年龄离谱就当没填 */
export function cleanProfile(raw = {}) {
  const age = Number.isInteger(raw.age) && raw.age >= 1 && raw.age <= 120 ? raw.age : null
  return { name: cut(visible(raw.name).split(/\s+/).filter(Boolean).join(' '), MAX_NAME), age, about: cut(visible(raw.about).trim(), MAX_ABOUT) }
}

/** 输入框里的年龄；空着返回 null，填错抛出说明 */
export function parseAge(text) {
  const plain = String(text ?? '').normalize('NFKC').replace(/岁|歲|歳|才/g, '').trim()
  if (!plain) return null
  const age = Number(plain)
  if (!Number.isInteger(age) || age < 1 || age > 120) throw new Error(t('年龄填 1 到 120 的整数，不想说就空着'))
  return age
}

export function profileCard(me) {
  const lines = [
    me.name && `名字：${me.name}`,
    me.age && `年龄：${me.age} 岁${me.age < 18 ? '（未成年：不聊恋爱暧昧、烟酒赌博，像靠谱的大朋友那样相处）' : ''}`,
    me.about && `描述：${me.about}`,
  ].filter(Boolean)
  return lines.length ? `对方是谁（对方在设置里自己填的）：\n${lines.join('\n')}` : null
}
