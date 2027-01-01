# tonari (邻桌) · an AI desktop pet who sits next to you

**Claude-chan, GPT-chan, DeepSeek-chan: pick one to sit beside you.** She chats, keeps a diary, dresses for the season and the holidays, and watches Claude Code, Codex and DeepSeek Harness so she can call you when they finish or need you.

[中文](README.md) · **English**

[**Download for Mac / Windows**](https://github.com/RespectF/tonari/releases/latest) · [What she does](#what-she-does) · [Install](#install) · [Bring your own character and model](#characters-looks-and-models)

![Demo: she cheers when a coding task finishes, chats when you click her, hides at the screen edge, and wears a gown with fireworks on New Year's Eve](docs/images/demo.webp)

**In your language**: the app and the characters speak English, 日本語, 繁體中文 and 简体中文. It follows your system language, and you can change it at any time under Settings → Everyday.

![Xiaoke (Claude), Xiaoti (GPT) and Xiaojing (DeepSeek)](docs/images/characters.webp)

*Tonari* is Japanese for "next to you". The app is called Linzhuo (邻桌), Chinese for "the next desk".

There are three characters, and you can swap in your own art and your own model. The art was generated with DeeVid after AI personifications popular in the community (orange hair with a flower, white dragon girl, whale-girl maid). This project is not affiliated with Anthropic, OpenAI or DeepSeek. The images are not for commercial use; credits to the original artists are in [ARTWORK-LICENSE.md](ARTWORK-LICENSE.md) (Chinese).

| Character | Personality | Chats through | Watches |
| --- | --- | --- | --- |
| Xiaoke | Former bookshop clerk, sharp tongue, soft heart | Claude Code on your computer, using your subscription | Claude Code |
| Xiaoti | A doer who wants to organize everything for you | Codex on your computer (ships with the ChatGPT desktop app), using your ChatGPT plan | Codex |
| Xiaojing | Quiet night owl who thinks deeply | The official DeepSeek API, with your own key | DeepSeek Harness |

Xiaojing does not chat through Harness: its interface comes with a command line that needs no confirmation, uploads session logs and cannot stream text. She only reads its work status.

![She asks before acting, reads files you drop on her, and writes a diary every night](docs/images/panels.webp)

## Mac and Windows

Both versions have the same characters, art and personalities, and most of the same features. They differ here:

| | Mac | Windows |
| --- | --- | --- |
| Four languages, first-run guide | ✓ | ✓ |
| Chat, diary, long-term memory, "about me" | ✓ | ✓ |
| Outfits, holiday effects, hiding at the edge, head pats, dizziness, break and late-night reminders | ✓ | ✓ |
| Your own model API | ✓ | ✓ |
| Connecting outside tools (MCP), teaching her skills | ✓ | ✓ |
| Handling a task for you in the background; schedules | ✓ | ✓ |
| Seeing your calendar | ✓ | Through an outside tool |
| Automatic updates | Not yet | ✓ |
| ARAM: Mayhem cheat sheet | No | ✓ |
| Chat through Claude Code on your computer | ✓ | ✓ |
| Chat through Codex on your computer | ✓ | ✓ (not yet tried with a real ChatGPT account) |
| Work alerts | Claude Code, Codex, DeepSeek Harness | Same (not yet tried on Harness for Windows) |
| Looking at your screen, following up on plans | ✓ | ✓ |
| Reading files | Images, PDF, Word, RTF, plain text | Images, PDF, Word (.docx), plain text |
| Doing things for you | Notes and to-dos go to Apple Notes and Reminders; can run shortcuts | Notes and to-dos are text files in `Documents\Linzhuo Notes`; no shortcuts |
| Your own art | Removes the background for you | Transparent PNG or WebP only |
| Knowing which app you are using, for the diary | ✓ | Not yet |
| Undo after deleting a memory | ✓ | Not yet |

Anything marked (Mac) below is not in the Windows version.

## What she does

| Action | Result |
| --- | --- |
| Click her | Open or close the chat. Enter sends, Shift + Enter adds a line, Esc or ⌘W (Ctrl + W on Windows) closes. Unsent text is kept |
| Click stop while she is talking | Interrupts her and keeps what she said. If a reply fails, click Try again without retyping |
| Hover over one of her messages | A copy button appears. Links are clickable |
| Click the eye icon in the chat | Let her look at the current window: you see a preview first, and nothing is sent until you click send |
| Drop an image, PDF or document on her | Let her read a file: preview first, sent only when you click send. The paperclip in the chat does the same |
| Click the notebook icon in the chat | Read her diary; use the left and right arrow keys to turn pages |
| Drag her | Move her. She comes back to the same spot next time |
| Drag her to the left or right edge | She hides with only her head showing. Drag her out to bring her back |
| Shake her while dragging | She gets dizzy, then angry. Pat her head slowly three times or apologize in chat; otherwise she calms down after 1 minute. You can still drag her to the screen edge to hide while she's angry |
| Rub the pointer over her | Head pats |
| Click a bubble | A task bubble switches to that app (Mac), a diary bubble opens the diary, any other opens the chat. Bubbles stay while you hover, and the × closes them |
| Right-click her | Chat, diary, change character, outfit, size, quiet mode, settings |

She changes on her own. She types along while your coding assistant works, waves when it needs your approval and cheers when it finishes; tasks longer than 30 seconds also get a bubble. Bubbles that appear while you are away wait until you are back. She falls asleep after you have been away for 5 minutes, brings tea after 50 minutes at the computer, and tells you to go to bed after midnight.

**The first time**: she walks you through a short guide: pick a language and a character, connect a model and try it on the spot, connect your coding assistants with one click, and tell her what to call you. You can skip any step, and replay the guide from the bottom of Settings → Everyday.

**Language**: the first item under Settings → Everyday. It applies at once to menus, settings, bubbles and the built-in characters' names, personalities and lines. Your chats, memories and diaries stay as they are, and so does any name or personality you changed.

**Her habits**: right-click → Settings… → Everyday. Break timer, diary, holiday greetings, size and outfit are all there and apply at once. Clear the chat history from ⋯ at the top right of the chat.

**Hiding when idle**: after 15 quiet seconds she tucks herself behind the right edge of the screen with only her head and hands showing. Glasses mean a task is running, zzz means she is asleep. She walks back out when you are needed.

**Hiding her yourself**: drag her partly past the left or right edge and let go. She hides right away, even with auto-hide off. An edge shared by two displays does not count.

**Outfits**: automatic by default. She wears holiday outfits on holidays, pajamas from 10 pm to 8 am, and seasonal clothes by day. Right-click → Outfit to pin one.

![Nine outfits for each character: four seasons, pajamas, New Year's Eve, Spring Festival, hanfu and Christmas](docs/images/outfits.webp)

| Outfit | When |
| --- | --- |
| Evening gown | December 31 and January 1 |
| Spring Festival | Lunar New Year's Eve to the 7th day, and the Lantern Festival |
| Hanfu | Dragon Boat Festival, Qixi, Mid-Autumn Festival |
| Christmas | December 24 and 25 |

**Holidays**: New Year, Lunar New Year's Eve, Spring Festival, Lantern Festival, Qingming, Labor Day, Dragon Boat Festival, Qixi, Mid-Autumn and Christmas (plus China's National Day when the language is Simplified Chinese) each get one greeting and a few seconds of effects. If you are at the computer at midnight on New Year or Spring Festival, she celebrates right then; otherwise after 8 am while you are using the computer. If your system is set to reduce motion, she only speaks.

**Following up on plans**: mention something coming up, such as "I'm presenting to my boss on Friday", and she will ask how it went. At most one question a day, between 9 am and 10 pm. See or delete what she noted under Settings → Memory.

**Reading files**: images, PDF, Word and plain text (code, CSV, Markdown and so on), plus RTF on a Mac, one at a time, up to 50 MB. She reads the first 20,000 characters of long files and only page 1 of scanned PDFs, and the preview says so. No Excel, PowerPoint or folders.

**Diary**: every night at 10 pm she writes about the day in the first person and tells you when it is ready. If the computer is off, she catches up next time. Whoever is on the desktop writes it, and only from chats with that character.

**About me**: under Settings → About me, enter your name, age and a short description. It is optional and shared by all characters. If the age is under 18, she stays away from topics such as romance and alcohol.

**Long-term memory**: what to call you, what you like, what you are busy with, shared by all characters. She tidies it up after enough new chat, or after 10 pm if you talked that day, and leaves a line in the chat saying what changed. View, add, edit or turn it off under Settings → Memory. You can also just say "remember that I don't eat cilantro" or "forget that". On a Mac you can undo a deletion.

**Doing things for you**: just ask, for example "remind me about the meeting in 10 minutes" or "open the calculator". To turn this off, switch off Lend a hand under Settings → Everyday.

| Does it directly | Asks you first with a card | Cannot do |
| --- | --- | --- |
| Open apps, find files by name, set reminders, change the volume, remember or forget something, follow up on a plan (after she has seen a file or a screenshot, or on Windows has searched for files, everything except opening apps, finding files and volume also needs your OK) | Open web pages, open files, write a note, add a to-do, run a shortcut (Mac) | Run commands, change or delete files, send messages for you, simulate clicks |

**Handing her a task**: give her something that takes several steps, for example "find the pricing plan, sum it up in three points and put it in a note", or add "take your time, do it in the background". She works on it in the background while you keep chatting, then tells you how it went. Click the result to see every step.

- Above the input box you can see which task she is on and how far she has got, and you can stop it at any time. If a task fails, she says why, and you can let her try again.
- She looks things up on her own. Before writing a note, adding a to-do, setting a reminder, remembering something, running a shortcut or reading a file, she shows a card every time. A card can wait as long as you like: it is still there after you quit or lose power, and finished steps are not repeated.
- Each character handles her own tasks. If you switch characters, unfinished tasks wait until you switch back.
- A task uses at most 30 tool calls, and she takes up to 10 tasks a day by default, on your current model's quota. Change the limit or turn it off under Settings → Everyday. It is also off while Lend a hand is off.

**Schedules**: just ask, for example "tell me to take a walk every day at 3 pm" or "check the weather for me at 9 every weekday". You can also add them under Settings → Schedule, where a morning brief, an end-of-day summary and a weekly review are ready to use.

- There are two kinds. A reminder uses no model. A scheduled task works like handing her a task: it uses your quota and counts toward the daily limit. Repeat daily, on chosen weekdays, on a day of the month, or once; up to 10 in all.
- A scheduled task can only use what you picked: weather, what your coding assistants finished, finding files, reading files, writing notes, adding to-dos and, on a Mac, the system Calendar. Anything that leaves a trace still shows a card first; only notes can be set to skip it.
- With Claude Code she asks when the time comes and starts once you click. With Codex or your own model API she starts right away.
- If the computer was asleep or off, she catches up once the same day, but not the day after. Schedules stop while background tasks are turned off.

**ARAM: Mayhem cheat sheet** (Windows): for this League of Legends mode, she lists item builds for your champion and which augments to favor or avoid at each pick, and you can pin the sheet to your desktop. It is off by default. Turn it on under Settings → Everyday → While gaming, then right-click her → Augment cheat sheet.

- The sheet is prepared before the match and does not change during it, and she never picks for you. With Detect my champion on, she pins the sheet once you lock in and puts it away afterwards; on the Chinese servers she can only tell once you are in the game.
- Set the game to Borderless to see it. In exclusive full screen the sheet cannot be shown, and she opens no windows, so the game is not minimized.
- She only asks the client and the game on your computer which champion you are playing. She does not read memory, inject anything or play for you. Riot and Tencent have not approved third-party tools, though, so zero risk cannot be promised. Using it is your call.
- Data comes from [ARAMKit](https://aramkit.cn), one champion at a time. Your current model writes the reasons, once per champion and game version.

That is what she can do out of the box. You can add more:

**Outside tools (MCP)**: under Settings → Abilities, click Connect one… and paste the JSON config, web address or one-line start command from the tool's README. Check where it connects or what it runs, click Try connecting, then pick the tools she may use. Weather, traffic, task boards: most things with an MCP server work.

- By default a card asks you before every use. It shows which tool, where your content goes and exactly what is sent. For tools that mark themselves read-only, the card also offers Always OK. For tools that can make changes, you can only change that in settings.
- Each use leaves a line in the chat. Click it to see what was sent and received.
- Tools that run on your computer need their own runtime first: Node.js for commands starting with `npx`, uv for `uvx`. Tools that need a browser sign-in are not supported yet; if you have an access token, you can enter it.
- Up to 40 tools can be on at once. The more you turn on, the more text goes with every message and the more quota it uses. The page shows how much.

**Skills**: write down a way of doing something as a `SKILL.md`, such as how you write weekly reports. Pick from the ones you already have in Claude Code or Codex, or choose a folder. She looks one up when it fits the conversation, or you can type `/` in the chat to call one. She only reads the instructions and never runs the scripts inside.

## Install

### Mac: download

Needs macOS 15 or later, on Apple silicon or Intel (not tested on a real Intel Mac).

1. Download from the [releases page](https://github.com/RespectF/tonari/releases/latest) and unzip: `Linzhuo-<version>-mac-apple.zip` for Apple silicon, `Linzhuo-<version>-mac-intel.zip` for Intel. Not sure which? Open the Apple menu → About This Mac: "Chip" means Apple silicon, "Processor" means Intel.
2. Drag Linzhuo into Applications and open it.
3. macOS blocks it the first time because it is not notarized by Apple. Open System Settings → Privacy & Security, scroll down to Linzhuo and click Open Anyway. You only do this once.

To update, right-click her → Quit Linzhuo, then replace the old app. Your chats and settings stay.

A guide opens on first launch. If you skipped the coding assistants there, right-click her → Settings → Work alerts and click Connect.

### Windows: download

Needs 64-bit Windows 10 or 11.

1. Download `Linzhuo-<version>-windows-setup.exe` from the [releases page](https://github.com/RespectF/tonari/releases/latest) and run it.
2. The installer has no paid code signature, so Windows shows a blue "Windows protected your PC" screen. Click More info, then Run anyway.
3. Follow the installer. She appears at the bottom right of your desktop. It installs for the current user only and needs no administrator rights.

A guide opens on first launch. If [Claude Code](https://code.claude.com/docs) or Codex (ships with the ChatGPT desktop app) is installed and signed in, she can talk right away. Otherwise choose Your own model API and enter the address and key.

From 0.13.1 on she updates herself: new releases download in the background and install while you're away. Your chats and settings stay. To turn this off or update right away, go to Settings → Everyday → Updates. Older versions need one last manual install. To start her with Windows, turn on Open at startup on the same page.

If you skipped the coding assistants in the guide, right-click her → Settings → Work alerts and click Connect. Claude Code picks it up in new sessions, Codex needs you to [trust it once](#after-connecting), and DeepSeek Harness picks it up within a few seconds.

### Mac: build it yourself

Needs Xcode or its command line tools.

```bash
git clone https://github.com/RespectF/tonari.git
```

```bash
cd tonari
```

The first start compiles the app, which takes a while:

```bash
./scripts/pet.sh start
```

Handing her a task needs Node. If you want it, fetch a copy before the first start. It is downloaded from nodejs.org and its checksum is verified (on Intel, replace `arm64` with `x64`). Without it, everything else still works:

```bash
./scripts/fetch-node.sh arm64
```

Keep the folder where it is: the work alerts use scripts inside it. Connect your assistants in the guide or under Settings → Work alerts, or do the same by hand:

```bash
./scripts/connect.sh claude
```

```bash
./scripts/connect.sh codex
```

```bash
./scripts/connect.sh deepseek
```

### After connecting

Settings → Work alerts shows when she last heard from them.

- Codex: update it first, since old versions may report inaccurately. Then type `/hooks` in Codex once to trust the plugin (Settings → Hooks in the desktop app), and again after each plugin update.
- DeepSeek Harness: this adds three lines to the end of `~/.dsh/cordis.patch.yml` after backing the file up, and takes effect in a few seconds. Delete them to undo it.

In Claude Code you can also run `/desk-pet:pet start|stop|status|rebuild`. After you quit or `stop` her, she stays away until you `start` her again.

## Characters, looks and models

Right-click → Settings… → Characters & model. Each character has her own name, personality and model; click Save to apply, or Restore defaults. Chats and diaries are kept per character.

**Your own art**: one picture is enough, ideally full body on a clean background. On a Mac the background is removed for you, on your computer; on Windows the picture must already be transparent. For more poses, click Open image folder and add transparent PNGs with these names. Missing ones fall back to a similar pose:

- Standing: `stand` `blink` `talk` `think` `type` `type-pause` `wave` `cheer` `sleep` `shy` `lifted` `tea` `dizzy` `angry` `sulk` `write`, all the same size
- Hiding at the right edge: `peek` `peek-blink` `peek-sleep` `peek-work`, cut off vertically on the right

For outfits, create `outfits/<name>/` in that folder with PNG or WebP files of the same names, at least a `stand`. Names: `spring` `summer` `autumn` `winter` `night` `new-year` `spring-festival` `hanfu` `christmas`.

**Your own model**: choose Your own model API, enter the address, key and model name, and click Test connection. Any OpenAI-compatible API works, for example DeepSeek, OpenAI, Kimi, Qwen, OpenRouter or a local Ollama. The address must use https; only services on your own computer may use http. Settings shows the tokens used today, in the last 7 days and this month. The numbers come from the API's replies; requests without them are only counted, and your provider's bill is what you pay.

## Usage and privacy

- Your messages go to the model you chose and use that account's quota; an API provider bills you directly. She also uses the model once a night for the diary, once to tidy up memory after 12 new messages or after 10 pm, and once each time she follows up on a plan. A task you hand her uses it several times. Reminders and greetings are written locally and cost nothing.
- Changing the model changes who receives your data: the chat, your "about me", long-term memory, the plans she follows, the latest diary entry and the names of apps you used.
- **Keys** stay on your computer: in the Keychain on a Mac, or in a file encrypted with your Windows account. Model keys are stored per API address, so a different address cannot get an old key, and those requests never follow redirects. Keys for connected tools are stored per tool, and redirects are followed only within the same site. Keys are recognized by name, so one written directly into a web address path is not detected and stays in the settings file.
- Out of the box she only has the tools in the table above; tools you connect yourself are extra. Claude's built-in tools, such as the command line and file access, are all turned off. For Codex, its own tools and any you installed are turned off and checked, and she won't chat if the check fails.
- Finding files looks at names and dates, not contents, and the results go to the model. On Windows she only searches your user folder. She can only open files she just found; scripts, programs and installers are only shown in Finder or File Explorer.
- **Connected tools**: once you agree, what the card shows is sent to that service, and what it returns goes to your current model. She is told to treat it as material and not to follow instructions hidden in it, but a model does not always listen, which is why a card asks you by default. After a file, a screenshot, a skill or anything from outside has appeared in the chat, tools that can make changes ask again even if you chose Always OK. If a tool's description changes, an earlier Always OK no longer counts. Read-only is the tool's own label, and she cannot verify it.
- A connected tool that runs on your computer is a separate program, and she cannot control what it does on its own, so only connect ones you trust. It runs only while you chat or while she works on a task, and closes after 10 idle minutes or when you quit. Apart from the keys you enter, it gets only the environment variables it needs to find programs and reach the network.
- **Looking at your screen**: one screenshot, only when you click the eye icon. There are no automatic or scheduled screenshots. They are not written to disk, and the chat history only notes which app it was. A sent screenshot stays in the current conversation until 10 idle minutes, 30 turns, an interruption or clearing the chat.
- **Reading files**: only files you drop on her or pick, or ones you approve while she works on a task. For those, the card shows the full path, and the content goes to your current model only after you agree. For files you drop, nothing leaves your computer until you click send. The history keeps only the file name, though her replies may quote the content. She refuses files that hold secrets, such as `.env`, `.pem` and `id_rsa`, and warns you in red if the content looks like it has a password or key.
- **Tasks you hand her**: every step, what she used and what came back, including the content of files she read, is kept on your computer so she can pick up after a power cut. Finished tasks are kept for 30 days, 50 at most, then removed.
- **Active app** (Mac): only its name and how long you used it, never window titles or contents. It is kept on your computer for the diary and deleted once the entry is written.
- **Memory** comes only from what you say. The model is told not to store passwords, ID numbers, bank cards, home addresses or diagnoses. It may occasionally slip; you can delete entries in settings.
- Your coding assistants' settings change only when you click Connect or run the command yourself; both use the same script.
- The status plugin writes only to your computer: session id, which assistant, project folder name, status, time and app, plus the tool name while waiting for you. It never records prompts or code.
- **Weather**: the city name and location go to [Open-Meteo](https://open-meteo.com), which also sees your network address.
- **Calendar** (Mac): only titles, times and places are read and sent to your current model, not notes or attendees.
- **What your coding assistants finished**: project names, times and durations stay on your computer for 35 days and go to your current model when a scheduled summary uses them.
- **Automatic updates** (Windows): she asks GitHub for a new release every 6 hours and sends nothing about you. The installer only runs after its checksum matches the one GitHub gives. Turn off Update automatically and she stops asking.
- Everything else is in `~/Library/Application Support/DeskPet` (`%APPDATA%\DeskPet` on Windows), readable only by you.

## Permissions (Mac)

The first time you use the eye icon, allow Linzhuo under System Settings → Privacy & Security → Screen & System Audio Recording, then reopen it when asked. Writing notes or to-dos asks for Automation permission the first time. Reading your schedule asks for Calendar permission.

Chat does not need access to Downloads, Desktop or Documents. If macOS asks for those, you can click Don't Allow and still chat.

The downloaded app has a fixed signature, so permissions survive updates. A build of your own uses a temporary signature, and macOS treats every rebuild as a new program. Run this once to create a fixed signing identity on your Mac:

```bash
./scripts/sign-setup.sh
```

The certificate, "Linzhuo Local Signing", is self-signed, valid for ten years and kept in your login keychain. It does not change the system's trust settings. To remove it, delete it in Keychain Access and run `./scripts/pet.sh rebuild`.

If the switch looks on but she still says she has no permission, remove Linzhuo from the list with the minus button and add it again.

## Known limits

- Claude Code does not tell plugins when you press Esc, so she may keep typing for up to 15 minutes.
- If a single command runs for more than 15 minutes, she thinks it has stopped until it ends.
- After you approve something, she only finds out when that command finishes, so she may keep waving for up to 10 minutes.
- Codex reports "waiting" before it approves things automatically, so she waits 3 seconds before waving.
- DeepSeek Harness is a developer preview; an update may break the status connection.

## Development

```bash
swift test --package-path app
```

```bash
./scripts/test-report.sh
```

The core shared by both versions is in `core/`. It handles background tasks and the conversations with each model, and uses only Node's built-in modules. The Windows version imports it directly; the Mac version runs it as a separate process. Its tests need Node 24 or later:

```bash
npm --prefix core test
```

After changing code, `./scripts/pet.sh start` rebuilds and restarts her. Character definitions are in `app/Assets/Characters/<name>/character.json` and are shared by both versions.

**Text and translations**: Simplified Chinese is the source language, written in code as `L("…")` (Mac) or `t('…')` (Windows). Translations are looked up by the source text in `app/Assets/Languages/<language>.json`; the built-in characters' translations are `<language>.json` in each character's folder. Both versions share them, and tests fail if anything is missing, unused or has mismatched placeholders.

The Windows version is an Electron app in `windows/`. The logic tests run on any system. Install the dependencies once first:

```bash
npm --prefix windows ci
```

```bash
npm --prefix windows test
```

The Mac tests for connecting outside tools use `windows/test/outside-server.mjs` and run only if Node.js is installed.

The full try-out of the installed app is in `windows/test/e2e/` and runs only on Windows. After a push, [GitHub Actions](https://github.com/RespectF/tonari/actions/workflows/windows.yml) builds the installer on a real Windows machine, installs it, tries it out, and keeps the installer and screenshots as artifacts of that run.

For a release, the version must match in `scripts/bundle.sh`, `.claude-plugin/plugin.json`, `windows/package.json` and both `plugin.json` files in `windows/plugin`. The Mac download is built once per chip, with `./scripts/release.sh arm64` and `./scripts/release.sh x64`; then try the whole package with `./scripts/test-core.sh <package>`.

## Uninstall

**Mac**: quit from the right-click menu and move Linzhuo to the Trash. If you built it yourself, run `./scripts/pet.sh stop` first.

```bash
rm -rf ~/Library/Application\ Support/DeskPet
```

If you saved an API key, first click Delete next to it in settings, or search for Linzhuo in Keychain Access.

**Windows**: uninstall 邻桌 Linzhuo under Settings → Apps. Chats, diaries and keys are in `%APPDATA%\DeskPet`; delete that folder if you don't want to keep them.

If you connected Claude Code, on either system also run:

```bash
claude plugin uninstall desk-pet@opc-local
```

```bash
claude plugin marketplace remove opc-local
```

If you connected Codex:

```bash
codex plugin remove desk-pet@opc-local
```

```bash
codex plugin marketplace remove opc-local
```

If you connected DeepSeek Harness, delete the three lines she added to `~/.dsh/cordis.patch.yml`.

## License

- **Images**: [CC BY-NC-SA 4.0](ARTWORK-LICENSE.md). Credit the artists, no commercial use, share changes under the same license.
- **Code**: [MIT](LICENSE). Use, change and sell it freely as long as you keep the copyright notice. This covers the code only; replace the images for commercial use. The Windows installer also includes [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) for reading PDFs, and the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) (Apache-2.0) with a few MIT-licensed libraries it depends on, for connecting outside tools. The Mac downloads include [Node.js](https://github.com/nodejs/node) (MIT, with its own license file) for background tasks.
