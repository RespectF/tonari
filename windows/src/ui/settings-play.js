import { origin } from './crib-parts.js'
import { foot, group, option } from './form.js'
import { el, icon } from './icons.js'
import { t } from './i18n.js'

/** 「日常」里的「打游戏时」。默认关；打开后才说风险和对局中的样子 */
export function playGroup(config, save, redraw) {
  const crib = el('input', { type: 'checkbox', checked: config.crib, onchange: async () => { await save('crib', crib.checked); redraw() } })
  const follow = el('input', { type: 'checkbox', checked: config.follow, onchange: async () => { await save('follow', follow.checked); redraw() } })
  const hush = el('input', { type: 'checkbox', checked: config.hush, onchange: () => save('hush', hush.checked) })
  const rows = group(t('打游戏时'), option(t('海克斯小抄'), t('LOL 海克斯大乱斗开局前，按你玩的英雄列好四次选择各优先拿什么、绕开什么'), crib), config.crib && option(t('自动认英雄'), t('选好英雄就把小抄贴在桌面上，换了跟着换，打完自己收走。选人时没认到，进了游戏再补上'), follow), config.crib && option(t('对局中安静'), t('打 LOL 时她躲到屏幕边上，不主动说话，打完再提。你定的提醒到点还是会响'), hush))
  if (!config.crib) return rows
  const about = config.follow ? foot(t('只在海克斯大乱斗里认。每 3 秒问一次本机的 LOL 客户端到哪一步了，只留下模式和你用的英雄，不改任何东西，也不往外发。你自己钉着小抄时不会换掉它。选人时用的接口 Riot 不正式支持；国服选人时认不到，要等进了游戏。')) : null
  return [...rows, about, el('div', { class: 'risk' }, icon('alert'), el('span', {}, t('小抄只列开局前就能查到的资料：不读游戏内存、不认牌、不替你选，对局里她也不看屏幕。但 Riot 和腾讯都没给第三方工具开白名单，没人能保证零风险；介意的话，开局前看完就收起来。'))),
    foot(t('跟她说「这把玩狐狸」，或者右键点她选「海克斯小抄」。第一次翻某位英雄要联网，还会用一次模型写理由，之后存在本机。'), ' ', origin())].filter(Boolean)
}
