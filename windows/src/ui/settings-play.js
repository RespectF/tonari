import { origin } from './crib-parts.js'
import { foot, group, option } from './form.js'
import { el } from './icons.js'
import { t } from './i18n.js'

/** 「日常」里的「打游戏时」。默认关；打开后才说风险 */
export function playGroup(config, save, redraw) {
  const crib = el('input', { type: 'checkbox', checked: config.crib, onchange: async () => { await save('crib', crib.checked); redraw() } })
  const follow = el('input', { type: 'checkbox', checked: config.follow, onchange: () => save('follow', follow.checked) })
  const hush = el('input', { type: 'checkbox', checked: config.hush, onchange: () => save('hush', hush.checked) })
  const rows = group(t('打游戏时'), option(t('海克斯小抄'), t('列好你那位英雄的海克斯和出装。游戏要设成「无边框」'), crib), config.crib && option(t('自动认英雄'), t('选好英雄就贴上小抄，打完收走。国服要进了游戏才认得到'), follow), config.crib && option(t('对局中安静'), t('打 LOL 时躲到边上，不主动说话'), hush))
  if (!config.crib) return rows
  return [...rows, foot(t('Riot 和腾讯都没认可第三方工具，不能保证零风险'), ' · ', origin())]
}
