# Huoban Office : v0.1 spec

Clean-room build. Write every line fresh. Do NOT read, copy, or reference any other
"AI office" product's source code, assets, names, or wording. Only this spec.

## What it is
A desktop app (macOS + Windows) for Taiwanese small-business owners who have never used AI.
The owner is the boss. They type what they want in plain words to their personal assistant.
The assistant splits the job and hands pieces to AI teammates (each has one clear job).
Finished work comes back to the owner as drafts to approve, copy, and use.
v0.1 never posts or sends anything itself: teammates draft, the owner copies and sends.

## Hard rules
- Stack: Electron + electron-vite + React 18 + TypeScript + zustand + i18next. NO native node
  modules (no node-pty, no sqlite): state is JSON files under app.getPath('userData').
  Secrets (API keys) via Electron safeStorage, never in plain JSON, never logged.
- Renderer has contextIsolation on, nodeIntegration off, a narrow typed preload API, strict CSP.
- Minimum code. Standard library and platform features first. No abstractions nobody asked for.
  Keep validation, security and error handling. Comment deliberate ceilings with `ceiling:`.
- Every UI string goes through i18n. Two complete locales: zh-TW (default) and en. A test fails
  if the key sets differ or any value is empty. zh-TW uses Taiwan wording (not mainland terms).
- Beginner wording: no jargon on screen (no "agent", "CLI", "token", "prompt", "API" without a
  plain explanation). Use 助理, 夥伴, 工作, 草稿. Every setup step says what happens and why in
  one sentence. Errors say what went wrong and the one thing to do next.
- Copy never opens a sentence with the user's name plus comma. No em dashes anywhere.
- Layout: text fills its container's full row (no max-width / ch caps on text). No thin colored
  left-border accent bars. Works from 1100x700 up. Keyboard reachable, visible focus, AA contrast.
- Fonts: system stack only ("PingFang TC", "Microsoft JhengHei", "Noto Sans TC", system-ui).
- Look: top-down flat floor plan on a tile grid (not isometric). Warm palette: rice-paper
  background, teal primary, persimmon accent, ink text. Light theme only in v0.1.

## Engines (the AI behind each teammate)
`src/main/engines.ts` : one small adapter per engine, all returning `Promise<string>`:
- `demo`    : built in, no install, canned but role-aware replies in the UI language. Default
              for first run so a beginner sees the office work in 1 minute. Used by tests.
- `claude`  : spawn `claude -p --setting-sources project`.
- `chatgpt` : spawn `codex exec --skip-git-repo-check --ignore-user-config -c project_doc_max_bytes=0 -`.
- `antigravity` : spawn `agy -p` (binary name and flag live in one config object;
              mark the adapter `experimental`).
- `deepseek`: HTTPS POST to https://api.deepseek.com/chat/completions (model `deepseek-chat`),
              API key from safeStorage.
Run tools in an empty `<userData>/workdir` and send the request through standard input.
Spawn with args array (never a shell string), timeout 5 min, kill on timeout, stderr captured.
`detectEngines()` reports for each engine: installed? (binary on PATH / key saved).
Engine picker shows 4 cards + demo, each with plain-words description, "already on this
computer" or step-by-step help to get it. Each teammate can use a different engine; a default
engine is set at setup.

## Data model (JSON)
- `profile`: { ownerName, businessName, businessKind, language: 'zh-TW'|'en', defaultEngine }
- `member`: { id, name, roleId, engine, isAssistant, look: { seed, shirt }, desk: { x, y } }
- `task`: { id, text, createdAt, status, steps: [{ memberId, instruction, status, result }], summary }
- `draft` (inbox card): { id, taskId, memberId, title, body, channel?, status: 'new'|'approved'|'dismissed' }

## Flow
1. Setup wizard (first run): language (zh-TW / English, switchable later in Settings) ->
   your name -> business name + kind (retail shop, online shop, Shopee seller, restaurant or café, beauty salon, tutoring or cram school, clinic, freelancer or studio, services, other) ->
   meet your assistant (name it, pick look) -> pick starting team (suggested by business kind,
   checkboxes) -> pick AI (engine cards, demo preselected) -> done.
2. Office screen: floor plan center, "Tell your assistant" box at bottom, Inbox ("需要你看") on
   the right, top bar with Hire, Tasks, Settings, language switch.
3. Submitting a task: assistant engine call returns a JSON plan `[{to: memberId, instruction}]`
   (strict parse; on bad JSON retry once, then fall back to the assistant doing it alone).
   Each step runs on that teammate's engine with the role's instructions + business profile.
   Then the assistant writes a short summary. Each step result becomes an Inbox draft.
   Members show status on the floor: idle / working / done / problem.
4. Inbox card: read, edit, Copy, Approve, Dismiss. Long drafts open wide. For channel roles the
   card names the channel and shows "copy, then paste into <channel>" help.
5. Tasks view: history with each step and who did it.

## Office floor (`src/renderer/office/`)
- Grid of tiles. Size is computed from occupied tiles and grows automatically: start 6x4, add
  rows/columns so free tiles >= occupied tiles + 4. Pure function `floorSize(count)` with tests.
- Each member has a desk on a tile. Drag a desk to any free tile (pointer events, snaps, also
  movable with arrow keys when focused). Positions persist. New hires get the first free tile.
- Arrange mode supports adding, moving and removing plants, sofas, bookshelves, water dispensers, whiteboards and rugs. Each saved item occupies one tile.
- Edit mode toggle "Arrange office" so beginners do not move things by accident.

## Member look (`src/renderer/look/`)
- Procedural SVG person from a numeric seed: skin tone, hair style (>= 6), hair color, face
  detail, accessory (glasses, none, cap, earrings). Deterministic: same seed, same picture.
- Shirt color chosen by the user from 10 swatches.
- Hire/Edit dialog: name, role, engine, shirt color, live preview, "Generate another" button
  (new seed). Original art only: generic people, no resemblance to any TV or film character.

## Roles (`resources/roles/*.json`, both languages inside each file)
Fields: id, department, icon, name{zh-TW,en}, summary{..}, does[], wontDo[], instructions{..},
channel?. Ship these:
- assistant (personal assistant, delegates)
- Social customer support, one role each: LINE Official Account, Facebook Page, Instagram,
  Messenger, Threads, X, WeChat, WhatsApp, Discord. Each knows that channel's tone, length
  limits, and Taiwan customer etiquette; drafts replies and posts; never claims it sent them.
- Shopee shop manager (listing titles and descriptions, chat replies, return/refund replies,
  promotion and campaign planning for Shopee Taiwan), plus an online-shop orders helper.
- Marketing writer, Bookkeeping helper, Admin helper.
Validator rejects a role file missing either language.

## Tests (must pass before you stop)
- `npm run typecheck`, `npm test` (vitest): floorSize, desk placement, look determinism,
  plan JSON parsing + fallback, i18n parity, role file validation, engine adapters with a fake
  spawn, deepseek adapter with a fake fetch.
- `npm run e2e` (Playwright `_electron`, `--trace off`): fresh userData dir -> full setup in
  zh-TW with demo engine -> submit a task -> see drafts in Inbox -> Approve one -> hire a member,
  generate another look, change shirt -> drag a desk and confirm it persisted after restart ->
  switch to English and confirm visible strings changed. Fail on any console error.
- `npm run build` clean. Add electron-builder config for mac (dmg) and win (nsis), unsigned,
  appId `tw.huoban.office`; do not run packaging.

## Deliverables
Working app via `npm run dev`, README.md (zh-TW first, then English, beginner install steps,
MIT), LICENSE (MIT, "Huoban Office contributors"), .gitignore, all tests green. Commit locally
with clear messages; do not push. Finish by printing: commands run, test counts, anything
unverified or stubbed.
