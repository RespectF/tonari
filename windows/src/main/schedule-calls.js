import { answerCalls } from './calls.js'

const PLANS = ['save', 'remove', 'turn', 'run', 'timing', 'places']

/** 「定时」那一页来问的事。参数在共用核心里再检查 */
export function registerSchedule({ controller, settings }) {
  const { tasks } = controller
  answerCalls({
    'schedule:get': () => ({ schedule: tasks.schedule, canAct: controller.config.tools }),
    'schedule:do': (order) => { if (!PLANS.includes(order?.action)) throw new Error('没有这个操作'); return tasks.arrange(order) },
  })
  controller.on('schedule', () => settings.send('schedule:changed'))
}
