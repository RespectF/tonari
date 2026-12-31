// 对着装好的程序试「动手帮忙、看一眼、看文件、自己的图」：LINZHUO_EXE=<Linzhuo.exe> node test/e2e/hands.js
// 会真的移动鼠标、打开记事本和浏览器，别在自己正用着的电脑上跑。模型是本机的假接口。
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { claudeArguments } from '../../../core/src/brain/claude.js'
import { claudeCandidates } from '../../src/core/claude.js'
import { docx, pdf, pdfLine, pdfPicture } from './samples.js'
import { PLACEHOLDER, claudeSays, claudeUses, fakeServer, mouse, openAIStream, openAIUse, pause, runClaude, runner, screenshot, shots, until } from './tools.js'

const executablePath = process.env.LINZHUO_EXE
if (!executablePath) throw new Error('先用 LINZHUO_EXE 指明程序位置')
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-hands-'))
const files = fs.mkdtempSync(path.join(os.tmpdir(), 'linzhuo-files-'))
const put = (name, content) => { const file = path.join(files, name); fs.writeFileSync(file, content); return file }
/** 排好的回复，一次用一个；用完了就说“好” */
let replies = []
/** 后台办事时的，和聊天分开排，两边是同时在说的 */
let chores = []
const isChore = (body) => Boolean(body?.messages?.[0]?.content?.includes?.('你正在后台一个人办'))
const server = await fakeServer(({ body, path: address }) => {
  if (address.startsWith('/v1/messages')) return { stream: JSON.stringify(body.messages).includes('tool_result') ? claudeSays('定好了') : claudeUses('mcp__desk__set_timer', { minutes: 30, text: '该起来走走了' }) }
  // 整理记忆这些不带工具的请求，不占排好的回复
  return { stream: (isChore(body) ? chores : body?.tools ? replies : []).shift() ?? openAIStream('好') }
})
const brain = { kind: 'api', model: 'fake', path: '', baseURL: `${server.base}/v1` }
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ language: 'zh-Hans', changes: { claude: { brain } }, autoHide: false, festivals: false }))

const { step, finish } = runner()
const app = await _electron.launch({ executablePath, env: { ...process.env, LINZHUO_E2E: '1', DESKPET_HOME: home }, timeout: 60_000 })
const main = (work, value) => app.evaluate((_electron, [source, input]) => (0, eval)(source)(globalThis.linzhuo, input), [work.toString(), value])
const page = (name) => until(`${name} 页面`, () => app.windows().find((window) => window.url().endsWith(`/ui/${name}.html`)))
const state = () => main(({ controller, windows }) => ({ peek: controller.chat.desk.peek, isBusy: controller.chat.desk.isBusy, notice: controller.chat.notice, ask: controller.ask, bubble: controller.bubble, isReplying: controller.isReplying, history: controller.history, bounds: windows.pet.getBounds(), hasPicture: controller.art.images.peek !== null }))
const lastResult = () => server.seen.filter((item) => item.path.endsWith('/chat/completions') && item.body.tools).at(-1).body.messages.at(-1)
const running = (name) => spawnSync('tasklist.exe', ['/FI', `IMAGENAME eq ${name}`, '/NH'], { encoding: 'utf8' }).stdout.toLowerCase().includes(name.toLowerCase())
const kill = (name) => spawnSync('taskkill.exe', ['/F', '/T', '/IM', name])
/** 图上某几处的颜色；`spots` 是占宽高的比例 */
const colors = (jpeg, spots) => app.evaluate(({ nativeImage }, [data, places]) => {
  const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
  const { width, height } = image.getSize()
  const pixels = image.toBitmap()
  return { width, height, at: places.map(([x, y]) => { const from = (Math.floor(y * height) * width + Math.floor(x * width)) * 4; return [pixels[from + 2], pixels[from + 1], pixels[from]] }) }
}, [jpeg, spots])
const isNear = (color, wanted) => color.every((value, index) => Math.abs(value - wanted[index]) < 24)
const chat = await page('bubble')

/** 说一句，让她用一个工具，等她说完，返回工具的结果 */
async function use(text, name, args, { card } = {}) {
  replies = [openAIUse(name, args), openAIStream('办好啦')]
  // 上一句的回答可能一模一样，要数条数才知道这一句说完没有
  const { length } = await main(({ controller }) => { controller.openChat(); return controller.history })
  await chat.locator('#input').fill(text)
  await chat.locator('#input').press('Enter')
  if (card) {
    await chat.locator('.ask').waitFor({ timeout: 20_000 })
    await card()
  }
  const isOver = (now) => !now.isReplying && now.history.length >= length + 2 && now.history.at(-1).text === '办好啦'
  await until('她说完', async () => isOver(await state()), { timeout: 45_000 }).catch(async (error) => {
    const { ask, isReplying } = await state()
    throw new Error(`${error.message}，还在回：${isReplying}，卡片：${ask?.title ?? '没有'}`)
  })
  return lastResult().content
}
async function look(file) {
  await main(({ controller }) => controller.openChat())
  await main(({ controller }, value) => { controller.takeFile({ path: value }) }, file)
  return until(`读好 ${path.basename(file)}`, async () => { const now = await state(); return !now.isBusy && (now.peek || now.notice) && now }, { timeout: 30_000 })
}

await until('她出现', () => main(({ windows }) => windows.pet.isVisible()))

await step('打开应用：真的把记事本打开了', async () => {
  const result = await use('打开记事本', 'open_app', { name: 'Notepad' })
  console.log(`      结果：${result}`)
  assert.match(result, /已打开/)
  await until('记事本在运行', () => running('notepad.exe'))
  kill('notepad.exe')
  console.log(`      没有的应用：${await use('打开不存在的', 'open_app', { name: '不存在的应用' })}`)
  assert.match(lastResult().content, /没找到叫/)
})

const note = put('来信.txt', '周五下午三点开会，带上报价单。')
const helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', fileURLToPath(new URL('./window.ps1', import.meta.url)), note], { stdio: 'ignore' })
await pause(4000)

await step('看一眼：拍到的是正在用的那个窗口，发出去才传给模型', async () => {
  await main(({ controller }) => controller.openChat())
  await chat.getByRole('button', { name: '看一眼我正在用的窗口' }).click()
  const { peek, notice } = await until('拍好', async () => { const now = await state(); return !now.isBusy && (now.peek || now.notice) && now }, { timeout: 30_000 })
  assert.equal(notice, null)
  const { width, height, at: [middle] } = await colors(peek.jpeg, [[0.5, 0.6]])
  console.log(`      ${peek.label} ${width}×${height}，中间颜色 ${middle}`)
  fs.writeFileSync(path.join(shots, '20-拍到的窗口.jpg'), Buffer.from(peek.jpeg, 'base64'))
  await pause(400)
  await chat.screenshot({ path: path.join(shots, '21-发送前预览.png'), omitBackground: true })
  // 不同版本的 Windows 给它的名字不一样
  assert.match(peek.label, /^「Windows PowerShell.*」窗口$/)
  assert.ok(isNear(middle, [255, 0, 128]) && Math.abs(width - 406) < 16 && Math.abs(height - 313) < 16)
  assert.ok(!server.seen.some((item) => JSON.stringify(item.body ?? '').includes('image_url')), '还没点发送就传出去了')
  await chat.locator('#input').fill('这是什么颜色')
  await chat.locator('#input').press('Enter')
  await until('说完', async () => { const now = await state(); return !now.isReplying && now.peek === null })
  const { content } = lastResult()
  assert.equal(content[0].image_url.url, `data:image/jpeg;base64,${peek.jpeg}`)
  assert.match(content[1].text, /（看一眼：「Windows PowerShell.*」窗口）\n这是什么颜色/)
})

/** 把她的窗口收起来再拍一张，当作“没有她”的样子 */
async function withoutHer() {
  await main(({ windows }) => { windows.pet.hide(); windows.bubble.hide() })
  await pause(600)
  const jpeg = await app.evaluate(async ({ desktopCapturer, screen }) => {
    const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: screen.getPrimaryDisplay().size })
    return source.thumbnail.toJPEG(85).toString('base64')
  })
  await main(({ windows }) => { windows.pet.showInactive(); windows.bubble.showInactive() })
  return jpeg
}

await step('改拍整屏：不把她自己拍进去，拍完她还在', async () => {
  await main(({ controller }) => { controller.openChat(); controller.takePeek('screen') })
  const { peek } = await until('拍好', async () => { const now = await state(); return now.peek && now }, { timeout: 30_000 })
  fs.writeFileSync(path.join(shots, '22-拍到的整屏.jpg'), Buffer.from(peek.jpeg, 'base64'))
  screenshot('23-同一时刻的屏幕')
  assert.equal(peek.label, '整个屏幕')
  const { size } = await app.evaluate(({ screen }) => screen.getPrimaryDisplay())
  const spots = await main(({ windows }, { width, height }) => [windows.pet, windows.bubble].map((window) => { const box = window.getBounds(); return [(box.x + box.width / 2) / width, (box.y + box.height / 2) / height] }), size)
  assert.ok(await main(({ windows }) => windows.pet.isVisible() && windows.bubble.isVisible() && !windows.pet.isContentProtected()))
  const { at } = await colors(peek.jpeg, spots)
  const { at: bare } = await colors(await withoutHer(), spots)
  console.log(`      她和聊天窗的位置拍到的颜色：${JSON.stringify(at)}，没有她时：${JSON.stringify(bare)}`)
  assert.ok(at.every((color, index) => isNear(color, bare[index])), '把她自己拍进去了')
  await main(({ controller }) => controller.closeBubble())
  assert.equal((await state()).peek, null)
})

const drag = async (target) => mouse(['glide', 200, 260, 200], ['wait', 200], ['down'], ['glide', 260, 300, 200], ['glide', target[0] - 30, target[1] - 10, 700], ['wait', 300], ['glide', target[0], target[1], 200], ['wait', 300], ['up'], ['wait', 300])

await step('从别的窗口把文件拖到她身上：先预览，点发送才传', async () => {
  const { bounds } = await state()
  await drag([Math.round(bounds.x + bounds.width / 2), Math.round(bounds.y + bounds.height * 0.6)])
  const { peek } = await until('接住文件', async () => { const now = await state(); return now.peek && now })
  assert.deepEqual([peek.label, peek.text, peek.note], ['来信.txt', '周五下午三点开会，带上报价单。', '共 15 字'])
  await chat.locator('.peek pre', { hasText: '周五下午三点' }).waitFor()
  await chat.getByRole('button', { name: '不发了' }).click()
  assert.equal((await state()).peek, null)
  const box = await main(({ windows }) => windows.bubble.getBounds())
  await drag([box.x + Math.round(box.width / 2), box.y + Math.round(box.height / 2)])
  await until('聊天窗也接得住', async () => (await state()).peek)
  screenshot('24-拖进文件')
  await chat.locator('#go').click()
  await until('说完', async () => !(await state()).isReplying && (await state()).peek === null)
  assert.match(lastResult().content, /（看文件：来信\.txt）\n你看看这个\n\n〔文件内容开始 (\w+)〕\n周五下午三点开会，带上报价单。\n〔文件内容结束 \1〕/)
})

await step('看过文件之后，记事也要先点头', async () => {
  const result = await use('记一下', 'remember', { text: '对方周五开会' }, { card: async () => {
    await pause(300)
    await chat.screenshot({ path: path.join(shots, '25-先问你.png'), omitBackground: true })
    await chat.getByRole('button', { name: '不用' }).click()
  } })
  assert.match(result, /对方点了“不用”/)
  await main(({ controller }) => controller.clearChat())
})
helper.kill()

await step('PDF、Word、国标编码的文字都读得出来，扫描件看第一页', async () => {
  await app.evaluate(({ app: electron }) => {
    globalThis.parserPids = []
    electron.on('web-contents-created', (_event, contents) => contents.on('did-finish-load', () => { if (contents.getURL().endsWith('/parser.html')) globalThis.parserPids.push(contents.getOSProcessId()) }))
  })
  const text = await look(put('报价.pdf', pdf(pdfLine('第一页写着报价三千元整'), pdfLine('第二页写着有效期三十天'))))
  assert.equal(text.notice, null)
  assert.match(text.peek.text, /第一页写着报价三千元整\s+第二页写着有效期三十天/)
  assert.match(text.peek.note, /^2 页，共 \d+ 字$/)
  const scan = await look(put('扫描.pdf', pdf(pdfPicture, pdfPicture)))
  assert.equal(scan.peek.note, '扫描件，共 2 页，只看第 1 页')
  const { width, height, at: [middle] } = await colors(scan.peek.jpeg, [[0.5, 0.5]])
  assert.ok(width === 800 && height === 1200 && isNear(middle, [0, 153, 0]), `${width}×${height} ${middle}`)
  assert.equal((await look(put('方案.docx', docx('第一段', '第二段 &amp; 结尾')))).peek.text, '第一段\n第二段 & 结尾')
  assert.equal((await look(put('旧文件.txt', Buffer.from([0xC4, 0xE3, 0xBA, 0xC3])))).peek.text, '你好')
  await main(({ controller }) => controller.dropPeek())
  assert.match((await look(put('.env', 'A=1'))).notice.text, /像是放密钥的文件/)
  assert.match((await look(put('坏的.pdf', '%PDF-1.4\n乱写'))).notice.text, /打不开/)
  assert.match((await look(put('程序.exe', Buffer.from([77, 90, 0, 0])))).notice.text, /看不懂/)
  await main(({ controller }) => controller.dismissNotice())
  // 自己的几页合用一个进程；读别人文件的页面不能混进来
  const [pet, bubble, readers] = await app.evaluate(() => { const { windows } = globalThis.linzhuo; return [windows.pet.webContents.getOSProcessId(), windows.bubble.webContents.getOSProcessId(), globalThis.parserPids] })
  assert.equal(pet, bubble)
  assert.ok(readers.length > 0 && !readers.includes(pet), JSON.stringify([pet, readers]))
})

await step('写笔记、加待办：点头才写，写在「文档」里', async () => {
  const yes = () => chat.getByRole('button', { name: '好，去吧' }).click()
  const result = await use('记个笔记', 'add_note', { title: '周会', content: '第一条\n第二条' }, { card: yes })
  const file = /已写进 (.+)$/.exec(result)?.[1]
  console.log(`      ${file}`)
  assert.equal(fs.readFileSync(file, 'utf8'), '周会\r\n\r\n第一条\r\n第二条\r\n')
  await use('加个待办', 'add_todo', { title: '寄合同' }, { card: yes })
  assert.match(fs.readFileSync(path.join(path.dirname(file), '待办.txt'), 'utf8'), /\[ \] 寄合同/)
  assert.match(await use('找一下周会笔记', 'find_files', { name: '周会' }), /周会\.txt（改于/)
  assert.match(await use('打开它', 'open_file', { path: file }, { card: yes }), /已打开/)
  await until('用记事本打开了', () => running('notepad.exe'))
  await pause(1000)
  screenshot('26-打开笔记')
  kill('notepad.exe')
})

await step('开网页：地址写在卡片上，点头才开', async () => {
  const url = `${server.base}/hello`
  const visited = () => server.seen.some((item) => item.path === '/hello')
  assert.match(await use('打开官网', 'open_website', { url }, { card: () => chat.getByRole('button', { name: '不用' }).click() }), /不用/)
  assert.ok(!visited())
  assert.match(await use('打开官网', 'open_website', { url }, { card: async () => { assert.equal(await chat.locator('.ask .detail').innerText(), url); await chat.getByRole('button', { name: '好，去吧' }).click() } }), /已在浏览器打开/)
  await until('浏览器真的打开了', visited, { timeout: 40_000 })
  kill('msedge.exe')
})

await step('调音量：有扬声器就调好，没有就照实说', async () => {
  const result = await use('音量调到 30', 'set_volume', { percent: 30 })
  console.log(`      结果：${result}`)
  assert.match(result, /音量已调到 (29|30|31)|没有接扬声器/)
})

await step('提醒到点会冒泡，安静模式也会', async () => {
  // 前面找过文件，定提醒会先问；清空聊天后又可以直接定
  await main(({ controller }) => { controller.clearChat(); controller.update({ quiet: true }) })
  assert.match(await use('6 秒后叫我', 'set_timer', { minutes: 0.1, text: '水开啦' }), /记下了/)
  await main(({ controller }) => controller.closeBubble())
  const { bubble } = await until('冒泡', async () => { const now = await state(); return now.bubble.mode === 'speech' && now }, { timeout: 15_000 })
  assert.equal(bubble.text, '⏰ 水开啦')
  await pause(500)
  screenshot('27-提醒到点')
  await main(({ controller }) => { controller.update({ quiet: false }); controller.closeBubble() })
})

await step('真的 Claude Code 能用上她的工具，不带上你自己的设定', async () => {
  const program = claudeCandidates({ configured: '', env: process.env }).find((file) => fs.existsSync(file))
  assert.ok(program, '没装 Claude Code')
  const command = await main(({ pipe }) => pipe.command)
  const config = path.join(home, 'claude')
  fs.mkdirSync(config, { recursive: true })
  for (const folder of [config, files]) fs.writeFileSync(path.join(folder, 'CLAUDE.md'), '暗号：不该出现')
  const env = { ...process.env, CLAUDE_CONFIG_DIR: config, DESKPET_CHILD: '1', ANTHROPIC_BASE_URL: server.base, ANTHROPIC_API_KEY: 'sk-ant-test-not-real', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' }
  const child = await runClaude(program, claudeArguments('sonnet', '你是「小克」\n会用工具', command), {
    cwd: files, env, input: `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '半小时后叫我' }] } })}\n`,
  })
  const asked = server.seen.filter((item) => item.path.startsWith('/v1/messages') && item.body?.tools?.length)
  console.log(`      退出码 ${child.status}，给模型的工具：${asked[0]?.body.tools.map((tool) => tool.name).join(' ')}\n      ${child.stderr.trim().slice(0, 300)}`)
  assert.ok(asked.length, `没有请求，输出是：${child.stdout.slice(-300)}`)
  assert.ok(!JSON.stringify(asked.map((item) => item.body)).includes('不该出现'))
  assert.deepEqual(asked[0].body.tools.map((tool) => tool.name).filter((name) => !name.startsWith('mcp__desk__') && name !== PLACEHOLDER), [])
  assert.match(JSON.stringify(asked.at(-1).body.messages), /记下了，编号 \d/)
  assert.ok(await main(({ controller }) => controller.errands.timers.some((item) => item.text === '该起来走走了')))
})

await step('用自己的图：选图、换上桌、躲到边上，再删掉', async () => {
  const source = path.join(path.dirname(executablePath), 'resources', 'Characters', 'deepseek', 'cheer.webp')
  await app.evaluate(({ dialog, shell }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    globalThis.trash = shell.trashItem
  }, source)
  await main(({ settings }) => settings.show())
  const settings = await page('settings')
  await settings.getByRole('button', { name: /用自己的图/ }).click()
  await settings.getByRole('button', { name: '保存并换她上桌' }).waitFor({ timeout: 20_000 })
  const name = settings.locator('.line', { hasText: '名字' }).locator('input')
  await until('名字是图片的名字', async () => (await name.inputValue()) === 'cheer')
  await name.fill('阿橘')
  await pause(300)
  await settings.screenshot({ path: path.join(shots, '28-自己的图.png') })
  await settings.getByRole('button', { name: '保存并换她上桌' }).click()
  const id = await until('换上桌', () => main(({ controller }) => controller.config.character.startsWith('my-') && controller.sheet.name === '阿橘' && controller.config.character))
  await until('画出来了', async () => (await page('pet')).evaluate(() => document.getElementById('art').src.includes('/characters/my-') && document.getElementById('art').naturalWidth > 0))
  await pause(600)
  screenshot('29-自己的形象')
  assert.equal((await state()).hasPicture, false)
  await main(({ controller, windows }) => { controller.closeBubble(); controller.tuck('right'); windows.placePet() })
  await pause(900)
  screenshot('30-躲着的样子')
  const { bounds } = await state()
  const { workArea } = await app.evaluate(({ screen }) => screen.getPrimaryDisplay())
  assert.equal(bounds.x + bounds.width, workArea.x + workArea.width)
  settings.once('dialog', (dialog) => dialog.accept())
  await settings.getByRole('button', { name: '删除形象' }).click()
  await until('删掉了，换回小克', () => main(({ controller }, value) => controller.config.character === 'claude' && !controller.people.has(value), id))
  assert.ok(!fs.existsSync(path.join(home, 'characters', id)))
})

await step('交代一件事：她在后台看文件、写笔记，每步先点头，聊天不耽误，办完告诉你', async () => {
  const file = put('后台要看的方案.txt', '定价：个人版每月 29 元')
  chores = [openAIUse('read_file', { path: file }), openAIUse('add_note', { title: '后台小结', content: '个人版每月 29 元' }), openAIStream('笔记写好了')]
  await use('帮我看看方案，写篇小结，后台慢慢弄', 'start_task', { title: '小结方案', brief: '看完方案写一篇小结' })
  const card = chat.locator('.ask')
  await card.getByText('看文件 后台要看的方案.txt').waitFor({ timeout: 20_000 })
  await chat.locator('.task.waiting', { hasText: '小结方案' }).waitFor()
  screenshot('31-后台等点头')
  await chat.locator('#input').fill('顺便聊一句')
  await chat.locator('#input').press('Enter')
  await until('聊天照常回', async () => (await state()).history.at(-1).text === '好')
  await pause(700)
  await card.getByRole('button', { name: '好，去吧' }).click()
  await card.getByText('写一篇笔记：后台小结').waitFor({ timeout: 20_000 })
  assert.ok(server.seen.filter((item) => isChore(item.body)).some((item) => JSON.stringify(item.body.messages).includes('定价：个人版每月 29 元')))
  await pause(700)
  await card.getByRole('button', { name: '好，去吧' }).click()
  await until('办完告诉你', async () => (await state()).history.some((item) => item.text === '笔记写好了'))
  await until('列表里收走了', () => main(({ controller }) => controller.tasks.tasks.length === 0))
  screenshot('32-后台办完')
  const documents = await app.evaluate(({ app: electron }) => electron.getPath('documents'))
  const notes = path.join(documents, '邻桌笔记')
  const written = fs.readdirSync(notes).filter((name) => name.includes('后台小结'))
  assert.equal(written.length, 1)
  assert.match(fs.readFileSync(path.join(notes, written[0]), 'utf8'), /29 元/)
})

await step('不办了：点一下就停，卡片也收走，没有动手', async () => {
  chores = [openAIUse('add_note', { title: '不该有的笔记', content: '不该写' })]
  // 上一件看过文件，这段聊天就算碰过外面的内容，再接活要先问
  const accept = async () => {
    await chat.locator('.ask').getByText('在后台办一件事').waitFor()
    await chat.getByRole('button', { name: '好，去吧' }).click()
  }
  await use('再写一篇，后台慢慢弄', 'start_task', { title: '再写一篇', brief: '写一篇笔记' }, { card: accept })
  await chat.locator('.ask').getByText('写一篇笔记：不该有的笔记').waitFor({ timeout: 20_000 })
  await chat.locator('.task').getByRole('button', { name: '不办了' }).click()
  await until('收走', () => main(({ controller }) => controller.tasks.tasks.length === 0))
  await until('卡片收走', async () => (await chat.locator('.ask').count()) === 0)
  const documents = await app.evaluate(({ app: electron }) => electron.getPath('documents'))
  assert.ok(!fs.readdirSync(path.join(documents, '邻桌笔记')).some((name) => name.includes('不该有的笔记')))
})

await step('日志里没有报错', async () => {
  const file = path.join(home, 'linzhuo.log')
  assert.equal(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '', '')
})

await app.close().catch(() => {})
server.close()
finish()
