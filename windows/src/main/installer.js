import { spawn } from 'node:child_process'
import path from 'node:path'

/** 装在「所有用户」下的，换新版要管理员点头，不能趁你不在时弹出来 */
export const isForEveryone = (program, env = process.env) => [env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean).some((folder) => program.toLowerCase().startsWith(`${folder.toLowerCase()}${path.sep}`))

/** 安静地装，装完自己重新打开。等安装包真的跑起来了再退出 */
export const runInstaller = (file, quit) => new Promise((resolve, reject) => {
  const installer = spawn(file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' })
  installer.once('error', reject)
  installer.once('spawn', () => { installer.unref(); quit(); resolve() })
})
