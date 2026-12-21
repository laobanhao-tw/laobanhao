# 夥伴辦公室 / Huoban Office

在自己的電腦上經營一間小辦公室。把工作交給助理，夥伴會把草稿放到「需要你看」。核准只會變更草稿狀態，請自行複製到要使用的地方，再決定是否送出。

## 安裝

在這個專案的 GitHub 頁面點 **Releases**，打開最新版本的 **Assets**，依電腦選擇安裝檔。這個版本沒有數位簽章，請先確認檔案來自本專案，來源不明就不要開啟。

- **Mac** 下載並開啟 `.dmg`，把「Huoban Office」拖到「應用程式」，再從「應用程式」開啟。若系統無法驗證開發者，先關閉提示，到「系統設定」的「隱私權與安全性」，在「安全性」找到 Huoban Office，點「強制打開」，依提示確認。
- **Windows** 下載並開啟 `.exe`，依畫面指示安裝。若出現「Windows 已保護您的電腦」，點「其他資訊」，確認檔名後點「仍要執行」。

## 開始使用

1. 選「繁體中文」，填寫名字和商家資料，替助理取名，再挑選夥伴。保留「示範版」就能試用，不用另外安裝或申請帳號。
2. 輸入「幫我寫一篇週末新品上市的貼文」，點「交給助理」，到「需要你看」練習編輯、核准和複製範例草稿。
3. 點座位可以編輯夥伴，點「調整座位」可以新增家具。把座位或家具拖到空格，或按 Tab 選取後用方向鍵移動。點家具上的 × 就能移除，下次開啟時會保留目前的擺設。

### 資料與其他 AI

- 「設定」可以更換語言和新夥伴預設使用的 AI。現有夥伴可個別更換。Claude、ChatGPT 和實驗中的 Antigravity 需要先安裝對應工具並登入。點選想用的 AI，照著步驟操作，再點「再檢查一次」。如果電腦還找不到需要的工具，可以先用示範版。
- DeepSeek 需要你在服務商取得專用密鑰。程式透過作業系統加密後，另存為 `deepseek.bin`。外部服務會收到工作內容與商家資料，也可能收費。請先確認服務商的權限與使用條款。
- 辦公室的個人資料、座位、家具、工作和草稿存放在 Electron 的使用者資料資料夾內，檔名為 `office.json`。這份檔案是可讀的文字，請妥善保管。備份前請先關閉程式。

## English

Give your assistant a task in your own words. Your team returns drafts to the Inbox. Approval only changes the draft status. You choose what to copy and send.

### Install

On this project’s GitHub page, click **Releases**, open the latest release and expand **Assets**. The installers are unsigned. Only proceed if you trust the source and downloaded the file from this project.

- **Mac** Open the `.dmg`, drag Huoban Office into Applications and open it there. If macOS can’t verify the developer, dismiss the alert. Go to **System Settings > Privacy & Security**, find Huoban Office under Security, click **Open Anyway** and confirm.
- **Windows** Open the `.exe` and follow the installer. If you see “Windows protected your PC,” click **More info**, check the file name and click **Run anyway**.

### Get started

1. Choose English, enter your name and business details, then name your assistant and select teammates. Keep Demo selected to try the app without another installation or account.
2. Try “Write a post for our weekend launch.” Click **Start task** and open a sample draft in the Inbox to edit, approve or copy it.
3. Select a desk to edit a teammate. Turn on **Arrange office** to add furniture. Drag a desk or item to an empty tile, or focus it with Tab and use the arrow keys. Click × to remove an item. The office remembers your changes.

### Data and other AI services

Settings controls the language and the default AI for future hires. Edit existing teammates separately. For Claude, ChatGPT or experimental Antigravity, select the service, follow the setup steps and click **Check again**. If the separate tool is missing, you can use Demo while you get it set up.

DeepSeek requires a private access key. Electron safeStorage encrypts it in a separate `deepseek.bin` file. External services receive your business details and work and may charge fees. Check their permissions and terms before use.

The app saves the profile, desks, furniture, tasks and drafts as readable text in `office.json` under Electron’s user data folder. Keep this file private and close the app before backing it up.

### 開發檢查 / Development checks

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run e2e
```

端對端測試需要圖形桌面，會自動重新建置並使用獨立的暫存資料夾。The Playwright Electron test needs a graphical desktop. It rebuilds the app and uses a temporary profile.

依 [MIT 授權條款](LICENSE) 釋出。Released under the [MIT License](LICENSE).
