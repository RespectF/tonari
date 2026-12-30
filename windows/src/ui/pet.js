import { OUTFIT_SUBSTITUTES, PEEKS, POSES } from '../core/pose.js'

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

/** 穿着某套衣服时，没画的动作用同一套里相近的；探头只看得见脑袋和手，都用平时的图 */
async function dress({ id, outfit }) {
  loading += 1
  const turn = loading
  const usual = (pose) => loadImage(`/characters/${id}/${pose}.png`)
  const worn = (pose) => loadImage(`/characters/${id}/outfits/${outfit}/${pose}.webp`)
  const drawn = outfit ? ['stand', 'blink', 'talk', 'type', 'cheer', 'shy', 'sleep', 'angry'] : POSES
  const entries = await Promise.all([...drawn.map(async (pose) => [pose, await (outfit ? worn(pose) : usual(pose))]), ...PEEKS.map(async (pose) => [pose, await usual(pose)])])
  if (turn !== loading) return
  const found = Object.fromEntries(entries)
  images = Object.fromEntries([...POSES, ...PEEKS].map((pose) => [pose, found[pose] ?? found[OUTFIT_SUBSTITUTES[pose]] ?? found.stand]))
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

window.desk.on('pet:art', dress)
window.desk.on('pet:look', show)
window.desk.send('pet:ready')
