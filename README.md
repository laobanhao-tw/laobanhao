# 夥伴辦公室 / Huoban Office

在自己的電腦上經營一間小辦公室。把工作交給助理，夥伴會把草稿放到「需要你看」。核准只會變更草稿狀態，請自行複製到要使用的地方，再決定是否送出。

## 開始使用

1. 在 macOS 或 Windows 安裝 [Node.js](https://nodejs.org/) 22.16 以上的 22.x 版本，安裝時保留 npm。這兩個工具會幫你準備並啟動程式。
2. 解壓縮專案，在有 `package.json` 的資料夾開啟「終端機」或 PowerShell。
3. 依序執行下面兩行。第一次會下載程式需要的檔案，請保持網路連線。

```sh
npm ci
npm run dev
```

4. 選擇繁體中文，輸入名字與商家資料，再替助理取名、挑選夥伴。第一次請保留「示範版」，不用申請帳號。
5. 試著輸入「幫我寫一篇週末新品上市的貼文」，按「交給助理」。示範版會依工作角色顯示預先寫好的範例，讓你練習編輯、核准和複製。關閉視窗後，回到終端機按 Ctrl+C 結束開發程式。

點座位能修改夥伴。開啟「調整座位」後，拖曳到空格，或用 Tab 選取座位，再按方向鍵移動。下次開啟時，座位和草稿會保留。

### 資料與其他 AI

- 「設定」可以更換語言和新夥伴預設使用的 AI。現有夥伴可個別更換。Claude、ChatGPT 和實驗中的 Antigravity 需要先安裝對應工具並登入。請確認在啟動辦公室的終端機能執行 `claude`、`codex` 或 `agy`。Windows 需要可直接執行的程式。
- DeepSeek 需要你在服務商取得專用密鑰。程式透過作業系統加密後，另存為 `deepseek.bin`。外部服務會收到工作內容與商家資料，也可能收費。請先確認服務商的權限與使用條款。
- 電子辦公室的個人資料、座位、工作和草稿存放在 Electron 的使用者資料資料夾內，檔名為 `office.json`。這份檔案是可讀的文字，請妥善保管。備份前請先關閉程式。

## English

Give your assistant a task in your own words. Your team returns drafts to the Inbox. Approval only changes the draft status. You choose what to copy and send.

### Get started

1. Install [Node.js](https://nodejs.org/) 22.x (22.16 or later) with npm on macOS or Windows.
2. Extract the project. Open Terminal or PowerShell in the folder containing `package.json`.
3. Run the following commands in order. The first downloads the required files.

```sh
npm ci
npm run dev
```

4. Choose English, enter your name and business details, then name your assistant and select teammates. Keep Demo selected to try the app without an account.
5. Try “Write a post for our weekend launch.” Select **Start task**. Demo uses prepared examples for each role. Open a draft to edit, approve or copy it. Close the app and press Ctrl+C in the terminal to stop development mode.

Select a desk to edit a teammate. Turn on **Arrange office**, then drag to an empty tile or focus a desk with Tab and use the arrow keys. The office remembers your changes.

### Data and other AI services

Settings controls the language and the default AI for future hires. Edit existing teammates separately. For Claude, ChatGPT or experimental Antigravity, install and sign in to the corresponding tool. Check that `claude`, `codex` or `agy` runs from the terminal you use to start the app. Windows requires directly executable programs.

DeepSeek requires a private access key. Electron safeStorage encrypts it in a separate `deepseek.bin` file. External services receive your business details and work and may charge fees. Check their permissions and terms before use.

The app saves the profile, desks, tasks and drafts as readable text in `office.json` under Electron’s user data folder. Keep this file private and close the app before backing it up.

### 開發檢查 / Development checks

```sh
npm run typecheck
npm test
npm run build
npm run e2e
```

端對端測試需要圖形桌面，會自動重新建置並使用獨立的暫存資料夾。The Playwright Electron test needs a graphical desktop. It rebuilds the app and uses a temporary profile.

依 [MIT 授權條款](LICENSE) 釋出。Released under the [MIT License](LICENSE).
