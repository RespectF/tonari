import { flakesAt, makeScene, streaksAt } from '../core/scene.js'

const canvas = document.getElementById('sky')
const context = canvas.getContext('2d')

function paint(scene, time) {
  const [width, height] = [canvas.width, canvas.height]
  context.clearRect(0, 0, width, height)
  context.lineCap = 'round'
  for (const streak of streaksAt(scene, time)) {
    // 先描一层宽而淡的光晕，再描亮芯
    for (const [spread, alpha, light] of [[3.2, 0.22, 55], [1, 1, 65]]) {
      context.strokeStyle = `hsl(${streak.hue * 360} 100% ${light}% / ${streak.alpha * alpha})`
      context.lineWidth = streak.width * height * spread
      context.beginPath()
      context.moveTo(streak.from[0] * width, (1 - streak.from[1]) * height)
      context.lineTo(streak.to[0] * width, (1 - streak.to[1]) * height)
      context.stroke()
    }
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (const flake of flakesAt(scene, time)) {
    context.save()
    context.globalAlpha = flake.alpha
    context.translate(flake.x * width, (1 - flake.y) * height)
    context.rotate(-flake.angle)
    context.font = `${flake.size * height * 0.78}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`
    context.fillText(flake.symbol, 0, 0)
    context.restore()
  }
}

window.desk.on('festival:play', ({ show, seed }) => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { window.desk.send('festival:over'); return }
  canvas.width = innerWidth * devicePixelRatio
  canvas.height = innerHeight * devicePixelRatio
  const scene = makeScene(show, seed)
  const start = performance.now()
  const tick = () => {
    const time = (performance.now() - start) / 1000
    if (time > scene.duration + 0.2) { window.desk.send('festival:over'); return }
    paint(scene, time)
    requestAnimationFrame(tick)
  }
  tick()
})
