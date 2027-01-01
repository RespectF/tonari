const { classList, style } = document.documentElement

/** 玻璃底是一张糊好的壁纸，按窗口在屏幕上的位置对齐 */
window.desk.on('glass:image', (image) => {
  classList.toggle('glassy', image !== null)
  if (image) style.setProperty('--glass', `url("${image}")`); else style.removeProperty('--glass')
})
window.desk.on('glass:place', ({ x, y, width, height }) => {
  for (const [name, value] of [['--glass-x', -x], ['--glass-y', -y], ['--glass-w', width], ['--glass-h', height]]) style.setProperty(name, `${value}px`)
})
