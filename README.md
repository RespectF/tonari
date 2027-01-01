# 邻桌 · AI 桌面伙伴

邻桌（Linzhuo）是一款运行在 Windows 和 macOS 上的 AI 桌面伙伴，提供对话、长期记忆、定时任务和桌面互动，并可监测 Claude Code、Codex 和 DeepSeek Harness 的运行状态，在任务完成或需要确认时发出提醒。

**中文** · [English](README.en.md)

[**下载**](https://github.com/RespectF/tonari/releases/latest) · [功能](#功能) · [安装](#安装) · [自定义角色与模型](#自定义角色与模型) · [隐私与数据](#隐私与数据)

![演示：任务完成提醒、对话、屏幕边缘隐藏、节日换装](docs/images/demo.webp)

![内置角色：小克（Claude）、小缇（GPT）、小鲸（DeepSeek）](docs/images/characters.webp)

| 角色 | 性格 | 对话模型 | 状态监测 |
| --- | --- | --- | --- |
| 小克 | 嘴硬心软的旧书店店员 | 本机 Claude Code（订阅额度） | Claude Code |
| 小缇 | 雷厉风行的行动派 | 本机 Codex（ChatGPT 额度） | Codex |
| 小鲸 | 沉静多思的夜猫子 | DeepSeek API（需自备密钥） | DeepSeek Harness |

表中为默认配置，每个角色的形象、性格和模型均可修改。界面与角色台词支持简体中文、繁體中文、English 和日本語，默认使用系统语言。

本项目为爱好者作品，与 Anthropic、OpenAI、DeepSeek 无关。图片禁止商用，署名信息见 [ARTWORK-LICENSE.md](ARTWORK-LICENSE.md)。

![操作确认、文件阅读、日记](docs/images/panels.webp)

## 功能

### 对话与记忆

- **对话**：支持流式输出、中断和重试。可附带图片、PDF、Word 或纯文本文件（单个不超过 50 MB，读取前 2 万字；扫描版 PDF 仅读取首页），也可附带当前窗口的截图，发送前均提供预览。
- **长期记忆**：自动从对话中整理称呼、偏好和近况，所有角色共享，可在设置中查看、编辑、删除或关闭。
- **跟进提醒**：记录对话中提到的重要安排，并在事后主动询问，每天最多一次。
- **日记**：每晚 10 点以角色视角生成当天日记，可关闭。

### 任务与工具

- **内置工具**：打开应用、查找文件、设置提醒、调节音量、创建笔记和待办等。

  | 直接执行 | 需确认 | 不支持 |
  | --- | --- | --- |
  | 打开应用、按文件名查找文件、提醒、音量、记忆 | 打开网页或文件、创建笔记和待办、运行快捷指令（macOS） | 执行命令、修改或删除文件、发送消息、模拟点击 |

  读取文件或截图后，提醒和记忆类操作也需确认；Windows 版在查找文件后同样如此。

- **后台任务**：在后台执行多步任务并报告结果，可查看每一步的记录，支持中断、重试和断点恢复。单个任务最多调用 30 次工具，每日上限默认 10 个。
- **定时任务**：支持按天、周、月或单次触发，最多 10 项，分为提醒和自动执行两类。自动执行的任务只能使用指定的工具，包括天气、日历（macOS）、编程助手运行记录、文件和笔记等。使用 Claude Code 时，到点需确认后执行。错过的事项仅在当天补执行一次。
- **MCP 工具**：在「设置 → 本事」中粘贴 JSON 配置、网址或启动命令即可接入，最多启用 40 个工具。默认每次调用前确认；暂不支持需要网页登录的服务。
- **Skill**：可导入 Claude Code、Codex 已有的 Skill 或本地文件夹，对话中输入 `/` 可直接指定。仅读取说明文档，不执行其中的脚本。

### 编程助手状态监测

角色会根据编程助手的状态切换动作，在任务完成或需要确认时提醒。点击提醒可切换到对应应用（macOS）。

### 桌面互动

- **操作**：单击打开对话，右键打开菜单，拖动调整位置，拖到屏幕左右边缘可隐藏。
- **自动隐藏**：空闲 15 秒后移至屏幕右侧边缘，可关闭。
- **换装**：每个角色有九套服装，按季节、时段和节日自动切换，也可手动指定。
- **提醒**：连续使用 50 分钟提醒休息（可调整），深夜提醒就寝，节日显示祝福和特效。

![换装：四季、睡衣、跨年、新春、汉服、圣诞](docs/images/outfits.webp)

### 海克斯大乱斗小抄（Windows）

为《英雄联盟》海克斯大乱斗提供所选英雄的推荐出装和海克斯优先级，可固定在桌面。默认关闭，在「设置 → 日常 → 打游戏时」中启用。

- 内容在开局前生成，对局中不更新，也不提供实时决策建议。
- 可自动识别当前英雄；国服需进入对局后才能识别。
- 游戏需使用「无边框」模式，独占全屏下无法显示。
- 仅通过本机客户端接口读取当前英雄，不读取内存、不注入进程、不模拟操作。Riot 与腾讯均未认可第三方工具，使用风险由用户自行承担。
- 数据来自 [ARAMKit](https://aramkit.cn)，装备图标来自 Riot Data Dragon。

### 平台差异

| 功能 | macOS | Windows |
| --- | --- | --- |
| 海克斯大乱斗小抄 | — | ✓ |
| 系统日历 | ✓ | 通过 MCP 接入 |
| 笔记与待办 | 备忘录、提醒事项 | `文档\邻桌笔记` 中的文本文件 |
| 快捷指令 | ✓ | — |
| RTF 文件 | ✓ | — |
| 自定义形象自动抠图 | ✓ | —（需透明背景） |
| 前台应用识别（用于日记） | ✓ | — |
| 撤销记忆删除 | ✓ | — |

## 安装

### macOS

系统要求：macOS 15 或更高版本。Intel 版未经实机测试。

1. 从[发布页](https://github.com/RespectF/tonari/releases/latest)下载对应芯片的安装包：Apple 芯片为 `mac-apple.zip`，Intel 为 `mac-intel.zip`。
2. 解压后将「邻桌」移至「应用程序」并打开。
3. 应用未经 Apple 公证，首次打开需在「系统设置 → 隐私与安全性」中点击「仍要打开」。

0.14.0 及以上版本支持自动更新，可在「设置 → 日常 → 更新」中关闭，应用需位于「应用程序」等当前用户可写入的文件夹。更早的版本需手动更新一次：退出应用后用新版本覆盖。自行构建的版本不支持自动更新。

### Windows

系统要求：64 位 Windows 10 或 11。

1. 从[发布页](https://github.com/RespectF/tonari/releases/latest)下载 `windows-setup.exe` 并运行。
2. 安装包未经代码签名，如出现 SmartScreen 提示，点击「更多信息 → 仍要运行」。

默认仅为当前用户安装，无需管理员权限。0.13.1 及以上版本支持自动更新，可在「设置 → 日常 → 更新」中关闭；更早的版本需手动安装一次。

### 首次使用

首次启动会引导完成语言、角色、模型和编程助手的配置。使用 [Claude Code](https://code.claude.com/docs) 或 Codex 对话，需先在本机安装并登录；也可使用[自定义模型 API](#自定义模型)。

### 连接编程助手

在「设置 → 工作提醒」中点击「接上」。

| 编程助手 | 生效条件 |
| --- | --- |
| Claude Code | 新建会话后生效 |
| Codex | 在 Codex 中执行 `/hooks` 并信任插件（桌面版为「设置 → Hooks」），插件更新后需重新信任 |
| DeepSeek Harness | 数秒后生效。会在 `~/.dsh/cordis.patch.yml` 末尾添加三行配置，并自动备份原文件 |

### 从源码构建（macOS）

需要 Xcode 或命令行工具。

```bash
git clone https://github.com/RespectF/tonari.git && cd tonari
```

后台任务和定时任务依赖 Node.js 运行时，需在首次构建前下载；Intel 芯片将 `arm64` 改为 `x64`。

```bash
./scripts/fetch-node.sh arm64
```

```bash
./scripts/pet.sh start
```

状态监测依赖仓库中的脚本，构建后请勿移动或删除该目录。

## 自定义角色与模型

在「设置 → 角色和模型」中配置。每个角色的设定、模型、对话记录和日记相互独立。

### 自定义形象

点击「用自己的图」选择一张人物图片，建议使用背景简洁的全身图。如需更多动作，在图片文件夹中添加同名的透明背景 PNG；缺少的动作会使用相近图片代替。

| 类型 | 文件名 | 要求 |
| --- | --- | --- |
| 站立 | `stand` `blink` `talk` `think` `type` `type-pause` `wave` `cheer` `sleep` `shy` `lifted` `tea` `dizzy` `angry` `sulk` `write` | 尺寸一致 |
| 边缘隐藏 | `peek` `peek-blink` `peek-sleep` `peek-work` | 右侧为竖直切边 |
| 服装 | `outfits/<名称>/` 下的同名 PNG 或 WebP，名称可用 `spring` `summer` `autumn` `winter` `night` `new-year` `spring-festival` `hanfu` `christmas` | 至少包含 `stand` |

### 自定义模型

支持 OpenAI 兼容接口，包括 DeepSeek、OpenAI、Kimi、通义千问、OpenRouter 和 Ollama。接入方式选择「自己的模型 API」，填写接口地址、密钥和模型名称。除本机服务外，接口地址必须使用 HTTPS。

设置页会统计今天、近 7 天和本月的 token 用量。数据取自接口返回值，实际费用以服务商账单为准。

## 隐私与数据

### 模型调用

对话、日记、记忆整理、跟进提醒、后台任务、自动执行的定时任务和小抄中的推荐理由会消耗所选模型的额度；普通提醒、节日祝福和预设台词不消耗。

### 数据流向

| 数据 | 发送对象 | 说明 |
| --- | --- | --- |
| 对话、个人资料、长期记忆、跟进事项、最近一篇日记、所用应用名称 | 当前模型服务商 | 更换模型后，数据发送至新的服务商 |
| 截图 | 当前模型服务商 | 仅在手动触发并确认后发送，不写入磁盘，无自动截屏 |
| 文件内容 | 当前模型服务商 | 仅限主动选择或确认授权的文件；拒绝读取 `.env`、`.pem`、`id_rsa` 等密钥文件，检测到疑似密钥时提示 |
| 文件名查找结果 | 当前模型服务商 | 不读取文件内容；Windows 版仅查找用户目录 |
| 日历（macOS） | 当前模型服务商 | 仅标题、时间和地点 |
| 编程助手运行记录 | 当前模型服务商 | 项目名、时间和时长，仅在任务使用该工具时发送 |
| MCP 调用参数 | 对应的 MCP 服务 | 返回内容会发送给当前模型 |
| 城市名称和位置 | [Open-Meteo](https://open-meteo.com) | 查询天气时发送 |
| 英雄数据请求（Windows） | ARAMKit | 启用小抄后按需请求 |
| 装备图标请求（Windows） | Riot Data Dragon | 启用小抄后按需下载，缓存在本机 |
| 版本检查 | GitHub | 每 6 小时一次，不含用户数据；安装包通过 SHA-256 校验后安装，macOS 版同时校验代码签名 |

### 本地存储

数据目录为 `~/Library/Application Support/DeskPet`（macOS）或 `%APPDATA%\DeskPet`（Windows），仅当前用户可读。

- **密钥**：macOS 存于钥匙串，Windows 使用系统账户加密。模型密钥与接口地址绑定，不会发送至其他地址。写在 MCP 网址路径中的密钥无法识别，会以明文保存在设置文件中。
- **后台任务记录**：包含执行过程和读取的文件内容，保留 30 天，最多 50 条。
- **编程助手运行记录**：保留 35 天。状态插件仅记录会话编号、助手名称、项目目录名、状态、时间、所在应用和待确认的工具名，不记录提示词和代码。
- **应用使用时长（macOS）**：仅记录应用名称和时长，日记生成后删除。
- **长期记忆**：已要求模型不记录密码、证件号、银行卡号、详细住址和健康信息，但无法完全避免，可在设置中删除。

### 安全限制

- 对话时禁用 Claude Code 的内置工具；Codex 的内置工具和已安装工具也会被禁用，校验未通过时不启动对话。
- MCP 返回的内容可能包含恶意指令。对话中出现外部内容后，有修改能力的工具需重新确认，此前的「以后都行」授权不再适用。「只查不改」由工具自行声明，无法验证。
- 本地 MCP 工具是独立程序，其行为不受邻桌限制，请仅接入可信来源。

## 系统权限（macOS）

| 权限 | 用途 |
| --- | --- |
| 录屏与系统录音 | 发送窗口截图 |
| 自动化 | 创建备忘录和提醒事项 |
| 日历 | 读取日程 |

权限均在首次使用相应功能时请求。如已授权仍提示无权限，请在系统设置中移除「邻桌」后重新添加。

自行构建的版本默认使用临时签名，每次构建后需重新授权。运行以下命令可创建本地签名证书，避免重复授权：

```bash
./scripts/sign-setup.sh
```

证书名为「Linzhuo Local Signing」，仅保存在登录钥匙串中，不修改系统信任设置。

## 已知限制

- 按 Esc 中断 Claude Code 任务后，状态最多延迟 15 分钟更新。
- 单条命令运行超过 15 分钟时，状态会暂时显示为已停止。
- 批准操作后，需等待该命令执行完毕才会更新状态，最长 10 分钟。
- DeepSeek Harness 为开发者预览版，其更新可能导致状态监测失效；Windows 版未经实机验证。
- Windows 版的 Codex 对话未使用真实 ChatGPT 账号验证。

## 开发

| 目录 | 内容 |
| --- | --- |
| `app/` | macOS 版（Swift、SwiftUI），以及两端共用的角色与翻译资源 |
| `windows/` | Windows 版（Electron） |
| `core/` | 两端共用的任务与模型对话核心（Node.js，无第三方依赖） |
| `integrations/`、`hooks/` | 编程助手状态插件 |

运行测试（`core` 需要 Node.js 24 或更高版本）：

```bash
swift test --package-path app
```

```bash
npm --prefix core test
```

```bash
npm --prefix windows ci && npm --prefix windows test
```

```bash
./scripts/test-report.sh
```

修改代码后运行 `./scripts/pet.sh start` 重新构建并启动；已安装发布版时，先退出发布版，再运行 `./scripts/pet.sh rebuild`。Windows 安装包由 [GitHub Actions](https://github.com/RespectF/tonari/actions/workflows/windows.yml) 构建，并完成安装后的端到端测试。

**翻译**：源语言为简体中文，代码中使用 `L("…")`（macOS）或 `t('…')`（Windows）标记，译文位于 `app/Assets/Languages/`。测试会检查缺失、多余的条目和占位符。

**发布**：`scripts/bundle.sh`、`.claude-plugin/plugin.json`、`windows/package.json` 及 `windows/plugin` 下两个 `plugin.json` 的版本号须保持一致。macOS 安装包使用 `./scripts/release.sh arm64` 和 `./scripts/release.sh x64` 构建，使用 `./scripts/test-core.sh <安装包>` 验证。

## 卸载

**macOS**：退出应用并移至废纸篓；源码构建的版本运行 `./scripts/pet.sh stop`。如保存过密钥，先在设置中删除。以下命令会删除全部本地数据：

```bash
rm -rf ~/Library/Application\ Support/DeskPet
```

**Windows**：在「设置 → 应用」中卸载「邻桌 Linzhuo」。本地数据位于 `%APPDATA%\DeskPet`，可手动删除。

移除 Claude Code 插件：

```bash
claude plugin uninstall desk-pet@opc-local && claude plugin marketplace remove opc-local
```

移除 Codex 插件：

```bash
codex plugin remove desk-pet@opc-local && codex plugin marketplace remove opc-local
```

移除 DeepSeek Harness 配置：删除 `~/.dsh/cordis.patch.yml` 中由邻桌添加的三行。

## 许可证

- **代码**：[MIT](LICENSE)。
- **图片**：[CC BY-NC-SA 4.0](ARTWORK-LICENSE.md)，需署名，禁止商用，衍生作品须采用相同许可证。代码商用时须替换图片。
- **第三方组件**：[PDF.js](https://github.com/mozilla/pdf.js)（Apache-2.0）、[MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)（Apache-2.0）及其 MIT 许可的依赖、[Node.js](https://github.com/nodejs/node)（MIT）。
