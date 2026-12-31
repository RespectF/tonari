const PATHS = {
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5V4.5Z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/>',
  more: '<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>', send: '<path d="M12 19V5M6 11l6-6 6 6"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', chat: '<path d="M4 5h16v11H11l-4.5 4v-4H4V5Z"/>',
  folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z"/>', left: '<path d="m14 6-6 6 6 6"/>', right: '<path d="m10 6 6 6-6 6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>', clip: '<path d="m20 11.5-8.2 8.2a5 5 0 0 1-7-7l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.2v.1"/>', clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  hand: '<path d="M8 12V5.8a1.4 1.4 0 0 1 2.8 0V11m0-6.2a1.4 1.4 0 0 1 2.8 0V11m0-4.7a1.4 1.4 0 0 1 2.8 0V13m0-3.7a1.4 1.4 0 0 1 2.8 0v5.2c0 3.8-2.4 6.5-6 6.5-3 0-4.4-1.2-6-3.9l-2.4-4a1.4 1.4 0 0 1 2.3-1.6L8 14"/>',
  file: '<path d="M6.5 3H14l5 5v13H6.5V3Z"/><path d="M14 3v5h5M9.5 13h6M9.5 16.5h6"/>', screen: '<rect x="3" y="4.5" width="18" height="12" rx="1.8"/><path d="M9 20h6M12 16.5V20"/>', plus: '<path d="M12 5v14M5 12h14"/>', pin: '<path d="M9 3.5h6l-.8 6 3.3 3.5h-11l3.3-3.5-.8-6ZM12 13v7.5"/>',
  shirt: '<path d="M8.5 4 3.5 7l2 4 2-1v10h9V10l2 1 2-4-5-3a3.5 3.5 0 0 1-7 0Z"/>', size: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2"/>',
  leave: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
  fold: '<path d="M6 12h12"/>',
  spark: '<path d="M11 3.5 12.9 9l5.6 2-5.6 2L11 18.5 9.1 13l-5.6-2 5.6-2L11 3.5ZM18.5 15.5v5M16 18h5"/>',
  person: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5"/>', card: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.6 1.7-2 3-2s2.4.4 3 2M15 10h3M15 14h3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16ZM10 20.5h4"/>', trash: '<path d="M5 7h14M10 4h4M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
}

/** 线条小图标；`name` 只来自代码里写死的名字 */
export function icon(name) {
  const holder = document.createElement('template')
  holder.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`
  return holder.content.firstChild
}

/** 小工具：建一个元素。文字一律当纯文本，不会被当成网页代码 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key in node && key !== 'list') node[key] = value
    else node.setAttribute(key, value)
  }
  node.append(...children.filter((child) => child !== null && child !== undefined && child !== false))
  return node
}

export const iconButton = (name, label, onclick, props = {}) => el('button', { class: 'icon', title: label, 'aria-label': label, onclick, ...props }, icon(name))

/** 头像取立绘上部一方块；`portrait` 是站姿图的地址 */
export function avatar({ portrait }, side) {
  const scale = side / 0.38
  return el('span', { class: 'avatar', style: `width:${side}px;height:${side}px;background:url("${portrait}") 50% ${-0.045 * scale}px / auto ${scale}px no-repeat, color-mix(in srgb, var(--accent) 22%, var(--cream))` })
}
