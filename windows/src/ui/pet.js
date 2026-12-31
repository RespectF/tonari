import { HALF } from '../core/art.js'
import { PEEKS } from '../core/pose.js'
import { acceptDrops } from './drop.js'

const [figure, art, badge] = ['figure', 'art', 'badge'].map((id) => document.getElementById(id))
const BADGES = { waiting: '❗', thinking: '💭', petted: '💗', sleeping: '💤', celebrating: '✨', angry: '💢' }
const MOTIONS = { sleeping: 'sleep', waiting: 'hop', celebrating: 'jump', petted: 'sway', dizzy: 'wobble', angry: 'huff', dragged: 'hang' }
const [STROKE_DISTANCE, STROKE_WINDOW, TOUCH_MARGIN] = [260, 1200, 3]

let look = null
let images = {}
let loading = 0
let isSolid = false
let isPressed = false
let stroke = { since: 0, length: 0 }

// —— 立绘 ——

const loadImage = (source) => new Promise((resolve) => {
  const image = new Image()
  image.onload = () => resolve(image)
  image.onerror = () => resolve(null)
  image.src = source
})

/** 没画探头时，用站姿的左半边 */
function half(image) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.naturalWidth * HALF)
  canvas.height = image.naturalHeight
  canvas.getContext('2d').drawImage(image, 0, 0)
  return loadImage(canvas.toDataURL())
}

/** `sources` 是每个姿势的图片地址，几个姿势可能共用一张 */
async function dress(sources) {
  loading += 1
  const turn = loading
  const files = [...new Set(Object.values(sources).filter(Boolean))]
  const loaded = new Map(await Promise.all(files.map(async (source) => [source, await loadImage(source)])))
  const stand = loaded.get(sources.stand)
  const peek = PEEKS.every((pose) => sources[pose]) || !stand ? stand : await half(stand)
  if (turn !== loading) return
  images = Object.fromEntries(Object.entries(sources).map(([pose, source]) => [pose, loaded.get(source) ?? (PEEKS.includes(pose) ? peek : stand)]))
  if (look) draw()
}

function draw() {
  const image = images[look.pose]
  if (image && art.src !== image.src) art.src = image.src
}

function show(next) {
  const [wasDocked, oldMood] = [look?.docked ?? false, look?.mood]
  look = next
  const { classList, dataset } = document.body
  classList.toggle('docked', next.docked)
  classList.toggle('still', next.isStill)
  classList.toggle('left', next.docked && next.edge === 'left')
  draw()
  if (next.mood === oldMood && next.docked === wasDocked) return
  badge.textContent = !next.docked || ['sleeping', 'waiting'].includes(next.mood) ? (BADGES[next.mood] ?? '') : ''
  if (next.docked === wasDocked) { dataset.motion = motionOf(next); return }
  // 躲进去和走出来都从那一侧的屏幕外滑进画面，滑完再接着呼吸
  delete dataset.motion
  classList.add(`slide-${next.edge}`)
  setTimeout(() => {
    classList.remove('slide-left', 'slide-right')
    dataset.motion = motionOf(look)
  }, 350)
}

const motionOf = ({ mood, docked }) => (docked ? 'peek' : (MOTIONS[mood] ?? 'breathe'))

// —— 碰到的是不是她 ——

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
probe.canvas.width = probe.canvas.height = 8

/** 这个位置有没有画东西；周围 3 个像素内都算，免得在发丝缝里来回变 */
function touches(x, y) {
  const image = images[look?.pose]
  if (!image) return false
  const box = figure.getBoundingClientRect()
  const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight)
  const [width, height] = [image.naturalWidth * scale, image.naturalHeight * scale]
  const left = box.left + (box.width - width) / 2
  const across = (x - left) / width
  const [imageX, imageY] = [(look.docked && look.edge === 'left' ? 1 - across : across) * image.naturalWidth, ((y - (box.bottom - height)) / height) * image.naturalHeight]
  const reach = TOUCH_MARGIN / scale
  probe.clearRect(0, 0, 8, 8)
  probe.drawImage(image, imageX - reach, imageY - reach, reach * 2, reach * 2, 0, 0, 8, 8)
  return probe.getImageData(0, 0, 8, 8).data.some((value, index) => index % 4 === 3 && value > 40)
}

function setSolid(next) {
  if (next === isSolid) return
  isSolid = next
  document.body.style.cursor = next ? 'pointer' : 'default'
  document.body.classList.toggle('hover', next)
  window.desk.send('pet:solid', next)
  window.desk.send('pet:hover', next)
}

// —— 鼠标 ——

window.addEventListener('pointermove', (event) => {
  if (isPressed) return
  setSolid(touches(event.clientX, event.clientY))
  // 躲在边上时不算抚摸，免得拖滚动条时把她叫出来
  if (look?.docked || !isSolid) return
  const now = performance.now()
  const base = now - stroke.since > STROKE_WINDOW ? { since: now, length: 0 } : stroke
  stroke = { ...base, length: base.length + Math.hypot(event.movementX, event.movementY) }
  if (stroke.length < STROKE_DISTANCE) return
  stroke = { since: 0, length: 0 }
  window.desk.send('pet:petted')
})
document.addEventListener('pointerleave', () => { if (!isPressed) setSolid(false) })
window.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  isPressed = true
  document.body.setPointerCapture(event.pointerId)
  window.desk.send('pet:down')
})

function release() {
  if (!isPressed) return
  isPressed = false
  window.desk.send('pet:up')
}
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) window.addEventListener(name, release)
window.addEventListener('contextmenu', (event) => { event.preventDefault(); window.desk.send('pet:menu') })

// 拖着文件经过她时，松开鼠标前也算碰到她
acceptDrops(document.documentElement, { onLeave: () => setSolid(false) })

window.desk.on('pet:art', dress)
window.desk.on('pet:look', show)
window.desk.on('pet:point', (point) => { if (!isPressed) setSolid(point !== null && touches(point.x, point.y)) })
window.desk.send('pet:ready')
