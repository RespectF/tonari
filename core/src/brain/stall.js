const STALL_MS = 90_000

/** 你打断了她 */
export class Stopped extends Error {}

/** 一直没有新内容就算卡住 */
export function stallTimer(onStall, limit = STALL_MS) {
  let timer = setTimeout(onStall, limit)
  return { touch() { clearTimeout(timer); timer = setTimeout(onStall, limit) }, clear() { clearTimeout(timer) } }
}
