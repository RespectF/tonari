import { answerCalls } from './calls.js'

export function registerUpdates({ updates, settings }) {
  answerCalls({
    'updates:get': () => updates.view(),
    // 不等下完：进度另外通知
    'updates:check': () => { updates.check() },
    'updates:install': () => { updates.install() },
  })
  updates.on('change', () => settings.send('updates:changed'))
}
