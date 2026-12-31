// 打包前去掉 Electron 自带、桌宠用不上的文件，安装包能小一截
const fs = require('node:fs')
const path = require('node:path')

/** 只有网页用 WebGPU 时才需要；程序里已经把它关掉了，见 src/main/index.js */
const UNUSED = ['dxcompiler.dll', 'dxil.dll']

exports.default = async ({ appOutDir }) => {
  for (const name of UNUSED) fs.rmSync(path.join(appOutDir, name), { force: true })
}
