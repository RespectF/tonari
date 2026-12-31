// 由 Claude Code 启动，只负责把它的输入输出接到桌宠主程序，自己不做任何事：relay.cjs <通道>
const net = require('node:net')

const socket = net.connect(process.argv[2])
socket.on('connect', () => {
  socket.write(`${process.env.LINZHUO_TOKEN}\n`)
  process.stdin.pipe(socket)
  socket.pipe(process.stdout)
})
socket.on('error', (error) => {
  process.stderr.write(`${error.message}\n`)
  process.exit(1)
})
socket.on('close', () => process.exit(0))
