/**
 * 一件交代的事从头到尾发生了什么，一条一条只往后加。现在到哪了，永远是从这些记录里算出来的，
 * 所以什么时候断电、被强行结束，重新读一遍就知道该从哪接着办。
 *
 * - `created` 交代了。定时的事多几样：`uses` 只能用哪些工具（null 是都行），`canNote` 写笔记不用再问，`place` 查天气的城市，`lateFrom` 是补办的，本来该几点
 * - `started` 开始办（断了再接也算一次）；`waiting` 要你点头；`answered` 你点了
 * - `paused` 正常放下的（退出、关了开关、换了角色），不算断过
 * - `doing` 马上要动手；`did` 做完了，带着结果。有 `doing` 没有 `did`，就是正好断在动手那一下
 * - `finished`、`failed`、`stopped` 收尾；`told` 已经告诉你了；`retried` 没办成的让她再试；`dismissed` 你看过、收起来了
 */
const START = Object.freeze({ id: '', title: '', brief: '', createdAt: 0, state: 'queued', isTainted: false, owner: null, uses: null, canNote: false, place: null, lateFrom: null, steps: [], pending: null, broken: null, starts: 0, text: '', isTold: false, isDismissed: false })

/** 没有新进展就反复重来的次数 */
const progress = (task) => ({ ...task, starts: 0 })

/** 已经收尾的事，除了「再试」不再接着办 */
export const isOver = ({ state }) => ['done', 'failed', 'stopped'].includes(state)

const HANDLERS = {
  created: (task, { id, title, brief, isTainted, owner = null, uses = null, canNote = false, place = null, lateFrom = null, at }) => ({ ...task, id, title, brief, isTainted: isTainted === true, owner, uses, canNote: canNote === true, place, lateFrom, createdAt: at }),
  started: (task) => ({ ...task, state: 'running', starts: task.starts + 1 }),
  paused: (task) => ({ ...task, state: task.state === 'running' ? 'queued' : task.state, starts: Math.max(0, task.starts - 1) }),
  waiting: (task, { call, isAgain = false }) => ({ ...task, state: 'waiting', pending: { ...call, isAgain, answer: null }, broken: null }),
  answered: (task, { answer }) => progress({ ...task, state: 'queued', pending: task.pending && { ...task.pending, answer } }),
  doing: (task, { call }) => ({ ...task, state: 'running', pending: null, broken: call }),
  did: (task, { call, text, label, isError = false, isOutside = false, at }) => progress({
    ...task, state: isOver(task) ? task.state : 'running', pending: null, broken: null, isTainted: task.isTainted || isOutside, steps: [...task.steps, { name: call.name, args: call.args, text, label, isError, at }],
  }),
  finished: (task, { text }) => ({ ...task, state: 'done', text, isTold: false }),
  failed: (task, { text }) => ({ ...task, state: 'failed', text, isTold: false }),
  stopped: (task) => ({ ...task, state: 'stopped', pending: null, isTold: true, isDismissed: true }),
  told: (task) => ({ ...task, isTold: true }),
  retried: (task) => progress({ ...task, state: 'queued', text: '' }),
  dismissed: (task) => ({ ...task, isDismissed: true }),
}

/** 加一条记录之后的样子。你喊停之后才做完的那一步不再算数；不认识的记录跳过，以后的版本加了新种类也读得了 */
export const after = (task, event) => (task.state !== 'stopped' && Object.hasOwn(HANDLERS, event?.kind) ? HANDLERS[event.kind](task, event) : task)

/** 从头算一遍。连是什么事都没记下来的，返回 null */
export function replay(events) {
  const task = events.reduce(after, START)
  return task.id ? task : null
}
