/** 只看连到哪一家：填没填模型名不影响读列表 */
export const addressOf = ({ brain: { kind, baseURL }, key }) => JSON.stringify([kind, baseURL, key])
const everything = ({ brain, key }) => JSON.stringify([brain, key])

/** 等结果的时候又改了地址、密钥或接法，问到的就不算了：返回 null，报错也不提 */
export async function whileSame(form, work, watched = everything) {
  const before = watched(form)
  try {
    const result = await work()
    return watched(form) === before ? result : null
  } catch (error) {
    if (watched(form) !== before) return null
    throw error
  }
}
