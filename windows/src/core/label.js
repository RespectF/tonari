import { t } from './lang.js'

const LABEL = /^（看(文件|一眼)：([^\n]*)）(?:\n|$)/

/** 聊天记录里只留这行，文件内容和截图都不保存。存的时候一律用这个写法，换了语言也认得出 */
export const sharedNote = ({ label, scope }, text) => `（${scope ? '看一眼' : '看文件'}：${label}）\n${text}`
export const isSharedNote = (item) => item.role === 'user' && LABEL.test(item.text)
/** 去掉那行：文件名和窗口名是别人起的，不是你说的话 */
export const ownWords = (text) => text.replace(LABEL, '')
/** 显示时那行换成界面的语言 */
export const shownText = (text) => text.replace(LABEL, (_raw, kind, label) => `${kind === '文件' ? t('（看文件：{label}）', { label }) : t('（看一眼：{label}）', { label })}\n`)
