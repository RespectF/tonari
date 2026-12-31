import { ipcMain } from 'electron'

/** 页面来问、要等结果的事。出错时把原因交给界面显示，不让它变成看不懂的英文 */
export function answerCalls(calls) {
  for (const [name, handler] of Object.entries(calls)) {
    ipcMain.handle(name, async (_event, value) => {
      try { return { value: await handler(value) } } catch (error) { return { error: error.message } }
    })
  }
}
