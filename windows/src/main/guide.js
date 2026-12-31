import { ipcMain } from 'electron'
import { answerCalls } from './calls.js'

/** 新人引导和一键接上：页面要的几样事。其余的（试一句、存模型）和设置窗口用同一套 */
export function registerGuide({ controller, guide, connectors, isQuitting }) {
  answerCalls({
    'connect:look': () => connectors.look(),
    'connect:join': (id) => connectors.join(String(id)),
    'guide:pick': (id) => controller.switchTo(String(id)),
  })
  ipcMain.on('guide:open', () => guide.show())
  ipcMain.on('guide:over', () => guide.close())
  ipcMain.on('guide:done', () => { guide.close(); controller.settleIn() })
  // 走完、跳过、直接关窗，都不再自动弹出来；开着引导就退出程序的，下次接着来
  guide.on('closed', () => { if (!isQuitting()) controller.update({ guided: true }) })
  controller.on('people', () => guide.refresh())
}
