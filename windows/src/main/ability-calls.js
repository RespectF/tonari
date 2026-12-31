import { dialog } from 'electron'
import { t } from '../core/lang.js'
import { answerCalls } from './calls.js'

/** 「本事」那一页来问的事。参数在各自的类里再检查 */
export function registerAbilities({ controller, settings }) {
  const { abilities } = controller
  const { outside, shelf } = abilities
  answerCalls({
    'abilities:get': () => ({ ...abilities.view(), canAct: controller.config.tools }),
    'abilities:try': (form) => outside.tryOut(form ?? {}), 'abilities:keep': (choices) => outside.keep(choices), 'abilities:drop': () => outside.drop(),
    'abilities:change': ({ id, on, tools } = {}) => outside.change(id, { on, tools }), 'abilities:remove': (id) => outside.remove(id), 'abilities:retry': (id) => outside.retry(id),
    'skills:find': () => shelf.candidates(), 'skills:teach': (names) => abilities.teach(names), 'skills:body': (name) => shelf.body(name),
    'skills:change': ({ name, on } = {}) => abilities.changeSkill(name, { on }), 'skills:remove': (name) => abilities.forgetSkill(name),
    'skills:folder': async () => {
      const { filePaths: [folder] } = await dialog.showOpenDialog(settings.window, { title: t('选一个带 SKILL.md 的文件夹'), properties: ['openDirectory'] })
      return folder ? abilities.teachFolder(folder) : null
    },
  })
  controller.on('abilities', () => settings.refresh())
}
