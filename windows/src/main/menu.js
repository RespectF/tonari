import { Menu, app } from 'electron'
import { SIZES, sheetWith } from '../core/config.js'
import { FESTIVALS, festivalOn } from '../core/festival.js'
import { OUTFITS } from '../core/outfit.js'
import { t } from '../core/lang.js'

/** 右键和托盘共用：只放随手要用的，其余的在设置里 */
export function buildMenu(controller, openSettings) {
  const { config, people } = controller
  const closet = people.closet(config.character)
  const festival = festivalOn(new Date())
  const pick = (label, isOn, click) => ({ label, type: 'radio', checked: isOn, click })
  const toggle = (label, key) => ({ label, type: 'checkbox', checked: config[key], click: () => controller.update({ [key]: !controller.config[key] }) })
  return Menu.buildFromTemplate([
    ...(festival ? [{ label: t('再过一次{festival}', { festival: t(FESTIVALS[festival].name) }), click: () => controller.celebrate(festival) }, { type: 'separator' }] : []),
    { label: t('聊天'), click: () => controller.openChat() },
    { label: controller.diary.unread?.character === config.character ? t('看她的日记（有新的一篇）') : t('看她的日记'), click: () => controller.openDiary() },
    ...(config.crib ? [{ label: t('海克斯小抄'), click: () => controller.openCrib() }] : []),
    { type: 'separator' },
    { label: t('换人'), submenu: people.ids.map((id) => pick(sheetWith(people.presets[id], config.changes[id]).name, id === config.character, () => controller.switchTo(id))) },
    ...(closet.length ? [{
      label: t('换装'),
      submenu: [
        pick(t('自动（跟着节日、早晚和季节）'), config.outfit === 'auto', () => controller.update({ outfit: 'auto' })), pick(t('平时那身'), config.outfit === 'usual', () => controller.update({ outfit: 'usual' })),
        ...closet.map((id) => pick(t(OUTFITS[id]), config.outfit === id, () => controller.update({ outfit: id }))),
      ],
    }] : []),
    { label: t('大小'), submenu: SIZES.map(([title, height]) => pick(t(title), config.height === height, () => controller.update({ height }))) },
    { type: 'separator' },
    toggle(t('安静一会儿（不主动说话）'), 'quiet'),
    toggle(t('没事时躲到屏幕边上'), 'autoHide'),
    { type: 'separator' },
    { label: t('设置…'), click: openSettings },
    { label: t('退出邻桌'), click: () => app.quit() },
  ])
}
