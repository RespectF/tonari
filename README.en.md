# tonari (邻桌) · AI desktop companion

tonari is an AI desktop companion for Windows and macOS. It offers chat, long-term memory, scheduled tasks and desktop interactions, and monitors Claude Code, Codex and DeepSeek Harness, notifying you when a task finishes or needs your approval. The application is named Linzhuo (邻桌).

[中文](README.md) · **English**

[**Download**](https://github.com/RespectF/tonari/releases/latest) · [Features](#features) · [Installation](#installation) · [Custom characters and models](#custom-characters-and-models) · [Privacy and data](#privacy-and-data)

![Demo: task notifications, chat, hiding at the screen edge, holiday outfits](docs/images/demo.webp)

![Built-in characters: Xiaoke (Claude), Xiaoti (GPT) and Xiaojing (DeepSeek)](docs/images/characters.webp)

| Character | Personality | Chat model | Monitors |
| --- | --- | --- | --- |
| Xiaoke | Sharp-tongued, soft-hearted bookshop clerk | Local Claude Code (subscription quota) | Claude Code |
| Xiaoti | Decisive and organized | Local Codex (ChatGPT quota) | Codex |
| Xiaojing | Quiet, thoughtful night owl | DeepSeek API (your own key) | DeepSeek Harness |

These are the defaults. The appearance, personality and model of every character can be changed. The interface and character lines are available in English, 日本語, 繁體中文 and 简体中文, and use the system language by default.

This is a fan project and is not affiliated with Anthropic, OpenAI or DeepSeek. The images may not be used commercially; see [ARTWORK-LICENSE.md](ARTWORK-LICENSE.md) for credits.

![Action confirmation, file reading and diary](docs/images/panels.webp)

## Features

### Chat and memory

- **Chat**: streaming replies with interrupt and retry. You can attach an image, PDF, Word or plain text file (up to 50 MB; the first 20,000 characters are read, and only the first page of scanned PDFs), or a screenshot of the current window. A preview is shown before anything is sent.
- **Long-term memory**: names, preferences and current activities are extracted from chats and shared by all characters. Entries can be viewed, edited, deleted or turned off in settings.
- **Follow-ups**: important plans mentioned in chat are recorded and followed up afterwards, at most once a day.
- **Diary**: an entry is written from the character's point of view at 10 pm every day. It can be turned off.

### Tasks and tools

- **Built-in tools**: open apps, find files, set reminders, adjust the volume, create notes and to-dos, and more.

  | Runs directly | Requires confirmation | Not supported |
  | --- | --- | --- |
  | Opening apps, finding files by name, reminders, volume, memory | Opening web pages or files, creating notes and to-dos, running shortcuts (macOS) | Running commands, modifying or deleting files, sending messages, simulating clicks |

  After a file or screenshot has been read, reminders and memory changes also require confirmation. On Windows this also applies after a file search.

- **Background tasks**: multi-step tasks run in the background and report their result. Every step is recorded, and tasks can be stopped, retried and resumed after an interruption. A task makes at most 30 tool calls; the default limit is 10 tasks a day.
- **Scheduled tasks**: daily, weekly, monthly or one-time, up to 10 in total, as either reminders or automated tasks. Automated tasks can only use the tools you select, such as weather, calendar (macOS), coding assistant activity, files and notes. With Claude Code, each run requires confirmation. Missed items run once, on the same day only.
- **MCP tools**: paste a JSON config, URL or start command under Settings → Abilities. Up to 40 tools can be enabled. Every call requires confirmation by default. Services that require a browser sign-in are not supported yet.
- **Skills**: import existing skills from Claude Code or Codex, or a local folder. Type `/` in the chat to select one. Only the instructions are read; bundled scripts are never run.

### Coding assistant monitoring

The character's animation reflects the state of your coding assistants, and a notification appears when a task finishes or needs approval. Clicking it switches to the corresponding app (macOS).

### Desktop interactions

- **Controls**: click to chat, right-click for the menu, drag to move, and drag to the left or right edge of the screen to hide.
- **Auto-hide**: moves to the right edge of the screen after 15 seconds of inactivity. It can be turned off.
- **Outfits**: nine per character, selected automatically by season, time of day and holiday, or manually.
- **Reminders**: a break reminder after 50 minutes of use (adjustable), a late-night reminder, and holiday greetings with effects.

![Outfits: four seasons, pajamas, New Year's Eve, Spring Festival, hanfu and Christmas](docs/images/outfits.webp)

### ARAM: Mayhem cheat sheet (Windows)

Shows recommended item builds and augment priorities for your champion in the League of Legends mode ARAM: Mayhem, and can be pinned to the desktop. It is off by default and can be enabled under Settings → Everyday → While gaming.

- The content is prepared before the match, is not updated during it, and gives no real-time advice.
- Your champion can be detected automatically. On servers in China, detection works only after the match has loaded.
- The game must run in Borderless mode. The sheet cannot be displayed over exclusive full screen.
- Only the local client API is used, to read your current champion. The app does not read game memory, inject code or simulate input. Riot and Tencent have not approved third-party tools; use it at your own risk.
- Data source: [ARAMKit](https://aramkit.cn). Item icons: Riot Data Dragon.

### Platform differences

| Feature | macOS | Windows |
| --- | --- | --- |
| ARAM: Mayhem cheat sheet | — | ✓ |
| System calendar | ✓ | Through MCP |
| Notes and to-dos | Notes, Reminders | Text files in `Documents\Linzhuo Notes` |
| Shortcuts | ✓ | — |
| RTF files | ✓ | — |
| Background removal for custom art | ✓ | — (transparent background required) |
| Active app detection (for the diary) | ✓ | — |
| Undo for deleted memories | ✓ | — |

## Installation

### macOS

Requires macOS 15 or later. The Intel build has not been tested on real hardware.

1. Download the package for your chip from the [releases page](https://github.com/RespectF/tonari/releases/latest): `mac-apple.zip` for Apple silicon, `mac-intel.zip` for Intel.
2. Unzip it, move Linzhuo to Applications and open it.
3. The app is not notarized by Apple. On first launch, click Open Anyway under System Settings → Privacy & Security.

Version 0.14.0 and later update automatically, which can be turned off under Settings → Everyday → Updates. The app must be in a folder the current user can write to, such as Applications. Earlier versions need one manual update: quit the app and replace it with the new version. Self-built versions do not update automatically.

### Windows

Requires 64-bit Windows 10 or 11.

1. Download `windows-setup.exe` from the [releases page](https://github.com/RespectF/tonari/releases/latest) and run it.
2. The installer is not code-signed. If SmartScreen appears, click More info → Run anyway.

By default it installs for the current user only and needs no administrator rights. Version 0.13.1 and later update automatically, which can be turned off under Settings → Everyday → Updates. Earlier versions need one manual installation.

### First launch

A setup guide covers language, character, model and coding assistants. To chat through [Claude Code](https://code.claude.com/docs) or Codex, install it on your computer and sign in first, or use a [custom model API](#custom-models).

### Connecting coding assistants

Click Connect under Settings → Work alerts.

| Assistant | Takes effect |
| --- | --- |
| Claude Code | In new sessions |
| Codex | After you run `/hooks` in Codex and trust the plugin (Settings → Hooks in the desktop app). Repeat after each plugin update |
| DeepSeek Harness | Within seconds. Three lines are added to the end of `~/.dsh/cordis.patch.yml`, and the original file is backed up |

### Building from source (macOS)

Requires Xcode or its command line tools.

```bash
git clone https://github.com/RespectF/tonari.git && cd tonari
```

Background and scheduled tasks need a Node.js runtime, which must be downloaded before the first build. On Intel, replace `arm64` with `x64`.

```bash
./scripts/fetch-node.sh arm64
```

```bash
./scripts/pet.sh start
```

Monitoring relies on scripts in the repository, so do not move or delete the folder after building.

## Custom characters and models

Configure these under Settings → Characters & model. Each character has separate settings, model, chat history and diary.

### Custom art

Click Use your own image and choose a picture, ideally full-body on a plain background. To add more poses, place transparent PNG files with the following names in the image folder. Missing poses fall back to a similar one.

| Type | File names | Requirement |
| --- | --- | --- |
| Standing | `stand` `blink` `talk` `think` `type` `type-pause` `wave` `cheer` `sleep` `shy` `lifted` `tea` `dizzy` `angry` `sulk` `write` | Same dimensions |
| Hiding at the edge | `peek` `peek-blink` `peek-sleep` `peek-work` | Straight vertical cut on the right |
| Outfits | PNG or WebP files with the same names in `outfits/<name>/`, where the name is `spring` `summer` `autumn` `winter` `night` `new-year` `spring-festival` `hanfu` or `christmas` | At least `stand` |

### Custom models

OpenAI-compatible APIs are supported, including DeepSeek, OpenAI, Kimi, Qwen, OpenRouter and Ollama. Choose Your own model API and enter the base URL, key and model name. The URL must use HTTPS unless the service runs on your own computer.

Settings shows token usage for today, the last 7 days and the current month. The figures come from the API responses; your provider's bill is authoritative.

## Privacy and data

### Model usage

Chat, the diary, memory extraction, follow-ups, background tasks, automated scheduled tasks and the explanations in the cheat sheet use your model quota. Reminders, holiday greetings and preset lines do not.

### Data sent off your computer

| Data | Recipient | Notes |
| --- | --- | --- |
| Chats, profile, long-term memory, follow-ups, latest diary entry, names of apps you use | Current model provider | Changing the model changes the recipient |
| Screenshots | Current model provider | Sent only when you trigger and confirm it; never written to disk; no automatic screenshots |
| File contents | Current model provider | Only files you choose or approve. Key files such as `.env`, `.pem` and `id_rsa` are refused, and a warning appears if a key is suspected |
| File search results | Current model provider | File contents are not read; on Windows, only your user folder is searched |
| Calendar (macOS) | Current model provider | Titles, times and locations only |
| Coding assistant activity | Current model provider | Project names, times and durations, sent only when a task uses this tool |
| MCP call arguments | The MCP service | Results are sent to the current model |
| City name and location | [Open-Meteo](https://open-meteo.com) | Sent when the weather is requested |
| Champion data requests (Windows) | ARAMKit | On demand, when the cheat sheet is enabled |
| Item icon requests (Windows) | Riot Data Dragon | On demand, when the cheat sheet is enabled; cached locally |
| Update checks | GitHub | Every 6 hours, without user data; packages are verified with SHA-256, and on macOS the code signature is checked as well |

### Local storage

Data is stored in `~/Library/Application Support/DeskPet` (macOS) or `%APPDATA%\DeskPet` (Windows), readable only by the current user.

- **Keys**: stored in the Keychain on macOS and encrypted with your system account on Windows. A model key is bound to its base URL and is never sent elsewhere. A key embedded in the path of an MCP URL cannot be detected and is stored in plain text in the settings file.
- **Background task records**: include each step and the contents of files that were read. Kept for 30 days, up to 50 records.
- **Coding assistant activity**: kept for 35 days. The status plugin records only the session ID, assistant, project folder name, status, time, host app and the name of a tool awaiting approval, never prompts or code.
- **App usage time (macOS)**: app names and durations only, deleted once the diary entry is written.
- **Long-term memory**: the model is instructed not to record passwords, ID numbers, bank cards, home addresses or health information. This cannot be fully guaranteed; entries can be deleted in settings.

### Safeguards

- Claude Code's built-in tools are disabled in chat. Codex's built-in and installed tools are also disabled, and the chat does not start if verification fails.
- MCP results may contain malicious instructions. Once external content appears in a chat, tools that can make changes require confirmation again, even if Always OK was chosen. Read-only is declared by the tool itself and cannot be verified.
- Local MCP tools are independent programs that the app cannot restrict. Connect only sources you trust.

## System permissions (macOS)

| Permission | Purpose |
| --- | --- |
| Screen & System Audio Recording | Sending window screenshots |
| Automation | Creating notes and reminders |
| Calendar | Reading your schedule |

Each permission is requested when the feature is first used. If access is still denied after you grant it, remove Linzhuo from the list in System Settings and add it again.

Your own builds use a temporary signature and need permission again after every build. To avoid this, create a local signing certificate:

```bash
./scripts/sign-setup.sh
```

The certificate, "Linzhuo Local Signing", is stored only in the login keychain and does not change the system trust settings.

## Known limitations

- After a Claude Code task is interrupted with Esc, the status may take up to 15 minutes to update.
- If a single command runs for more than 15 minutes, the status temporarily shows as stopped.
- After you approve an action, the status updates only when that command finishes, for up to 10 minutes.
- DeepSeek Harness is a developer preview, and its updates may break monitoring. It has not been tested on a real Windows machine.
- Chat through Codex on Windows has not been verified with a real ChatGPT account.

## Development

| Directory | Contents |
| --- | --- |
| `app/` | macOS version (Swift, SwiftUI), plus the character and translation assets shared by both versions |
| `windows/` | Windows version (Electron) |
| `core/` | Shared task and model conversation core (Node.js, no third-party dependencies) |
| `integrations/`, `hooks/` | Status plugins for coding assistants |

Run the tests (`core` requires Node.js 24 or later):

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

After changing code, run `./scripts/pet.sh start` to rebuild and launch. If the released app is installed, quit it and run `./scripts/pet.sh rebuild` instead. The Windows installer is built by [GitHub Actions](https://github.com/RespectF/tonari/actions/workflows/windows.yml), which also installs it and runs the end-to-end tests.

**Translations**: the source language is Simplified Chinese, marked with `L("…")` (macOS) or `t('…')` (Windows). Translations are in `app/Assets/Languages/`. The tests check for missing and unused entries and mismatched placeholders.

**Releases**: the version must match in `scripts/bundle.sh`, `.claude-plugin/plugin.json`, `windows/package.json` and both `plugin.json` files under `windows/plugin`. Build the macOS packages with `./scripts/release.sh arm64` and `./scripts/release.sh x64`, and verify them with `./scripts/test-core.sh <package>`.

## Uninstalling

**macOS**: quit the app and move it to the Trash. For a source build, run `./scripts/pet.sh stop`. If you saved any keys, delete them in settings first. The following command deletes all local data:

```bash
rm -rf ~/Library/Application\ Support/DeskPet
```

**Windows**: uninstall 邻桌 Linzhuo under Settings → Apps. Local data remains in `%APPDATA%\DeskPet` and can be deleted manually.

Remove the Claude Code plugin:

```bash
claude plugin uninstall desk-pet@opc-local && claude plugin marketplace remove opc-local
```

Remove the Codex plugin:

```bash
codex plugin remove desk-pet@opc-local && codex plugin marketplace remove opc-local
```

Remove the DeepSeek Harness configuration: delete the three lines added by Linzhuo in `~/.dsh/cordis.patch.yml`.

## License

- **Code**: [MIT](LICENSE).
- **Images**: [CC BY-NC-SA 4.0](ARTWORK-LICENSE.md). Attribution is required, commercial use is prohibited, and derivatives must use the same license. Replace the images if you use the code commercially.
- **Third-party components**: [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0), the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) (Apache-2.0) and its MIT-licensed dependencies, and [Node.js](https://github.com/nodejs/node) (MIT).
