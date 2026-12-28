---
name: 24pay-playwright
description: >-
  修改或除錯 24pay Playwright 常駐服務的步驟：Jili 批次刷新（/start）、餘額監控（/monitor_on、/monitor_off）、商戶跑量排程、Upstream（FastPay、TGPay、L7Pay）餘額與低／高水位警報、Telegram 文案、config.json 與 jili_auth.json。
  使用於改 flow、usecase、jiliTools、messageFormat、Telegram 指令、簽章或除錯通知沒發出、餘額 N/A、auth 失效時。
---

# 修改與除錯 24pay Playwright

專案地圖、分層、命名與 `config.json` 鍵名在 `AGENTS.md`（此檔列在 `.gitignore`，只留本機）。這裡只寫改動時要守的步驟與不變量。不要在回覆或文件裡貼設定檔、token、密碼或 auth JSON。

## 先決定改哪一層

| 任務 | 讀這些檔 |
|------|----------|
| 改報表／警報句子 | `telegram/messageFormat.js` |
| 改指令互斥、幫助文字、狀態回覆 | `telegram/registerTelegramCommands.js` |
| 改 `/start` 刷新流程 | `src/flows/refreshCommandFlow.js`、`src/usecases/jili/runJiliChannelProcess.js`、`src/usecases/jili/getJiliChannelBalanceMap.js` |
| 改餘額監控輪詢 | `src/flows/balanceMonitorFlow.js`、`src/usecases/jili/getJiliChannelBalanceMap.js` |
| 改低／高水位循環 | `src/flows/lowbalanceAlert.js` |
| 改跑量排程或表格欄位 | `src/flows/merchantPaymentAmountNotif.js`、`jiliTools.getMemberDataList` |
| 加一家 Upstream | `sing.js`（若要簽章）、`upstreamApi.js`、`getUpstreamBalances.js`、`messageFormat.js`、`lowbalanceAlert.js` 的 `createProviderList` |
| 登入狀態過期 | `manual.js`、`daily-manual.js`、`ensureJiliAuthState.js` |

頁面點擊留在 `src/pages/jiliTools.js`。金額格式用 `tools.formatAmountWithCommas`，不要在 flow 裡另寫千分位。

## 改 Telegram 文案

1. 業務報表只改 `messageFormat` 既有方法，或在同一物件加方法。指令狀態句留在 `registerTelegramCommands.js`。
2. 使用者看得到的字用簡體。
3. 金額在呼叫端先格式化再傳入。警報門檻沿用 `formatThresholdWan`：能整除 10000 顯示「N万」，否則千分位且小數位 0。
4. 刷新報表維持現有分支：全部成功時成功名單帶 `(N张)`；有任一失敗時成功段只列名稱，失敗段附 `stripAnsi` 後的錯誤，並加上「>>> 失败的部分请手动刷新」。兩種情況都有「>>> 皆已刷新完成」。

## 加或改 Upstream

1. HTTP 只放 `upstreamApi.js`。簽章只放 `sing.js`。`getUpstreamBalances` 負責組 params 並回傳原始 JSON，不要在那裡組 Telegram 句子。
2. FastPay 金額用 `data?.[0]?.totalAmount`。TGPay 與 L7Pay 用 `param?.balance`，請求鍵維持 `parter`。
3. 餘額監控與 `/start` 的 Upstream 段都走 `formatUpstreamBalanceReport`。缺值顯示 `N/A`（`formatAmountWithCommas` 對非數字的回傳）。
4. 水位警報要在 `createProviderList` 加同一家，並在 `config.json` 的低／高水位物件加對應鍵。門檻 `<= 0` 表示該方向不監控。

水位狀態在記憶體，每家獨立。重啟後 `waitFor` 為 `either`：

1. `either`：餘額 `<` 低門檻發低水位，`>=` 高門檻發高水位；落在中間不發，繼續等先碰到的一側。
2. 同一側滿 2 次（`NOTIFY_LIMIT`）後停止該側，改等對側：低水位滿 2 次改 `high`，高水位滿 2 次改 `low`。
3. 等低水位時只在餘額 `<` 低門檻才發；等高水位時只在餘額 `>=` 高門檻才發。對側條件成立也不發，直到碰到正在等的那一側。
4. 這輪條件不成立（含落在兩門檻之間）時，該家 `sentCount` 歸零，不換方向。
5. 餘額不是數字則略過該家，不改狀態。

## 改 Telegram 指令

- `isProcessing` 只鎖 `/start`。進行中回「正在处理中，请稍后再试」。
- `/monitor_on` 不可 `await` `startBalanceMonitorFlow`，也不可佔用 `isProcessing`。`isMonitorRunning = false` 必須掛在該 promise 的 `.finally`。同步 `try/finally` 會立刻清旗標，讓 `/monitor_off` 以為沒在跑。
- `/monitor_off` 只把 `stopMonitor` 設為 true。迴圈在本輪或 `sleep` 之後才停。
- 未知的 `/` 指令回與 `/help` 相同的 `HELP_TEXT`。不是 `/` 開頭的訊息略過。

## 改三條排程時不要打破的行為

**餘額監控**（`startBalanceMonitorFlow`）：`shouldStop` 預設恆為 false。第一次不等 `RESEARCH_INTERVAL_MS`，其後每輪先 sleep 再查一次停止旗標。每輪先 `getUpstreamBalances`，再在啟動時那張 `jiliPage` 上依 `REFRESH_CHANNEL_NAME_LIST` 查各通道總餘（彙總列「总共」）。單一通道失敗記為缺值，其餘通道與 Upstream 仍送出。單輪錯誤只 `console.error`。

**跑量通知**：`getDelayToNextReport` 吃已排序的當日 `HH:mm`。每輪在 `finally` 再 `scheduleNext()`，失敗也要排下一次。日期字串是 UTC+8 的 `YYYY-MM-DD`（月日有補零）。`inputStartTimeEndTime` 打完日期會按 Enter 並再等 5 秒。Top5 先依 `successAmount` 升序再反轉取 5 筆；`formatMerchantPaymentAmountNotif` 會拿掉 `successAmount === 0`，因此五筆都是 0 時清單是空的，正文只留標題和分隔線。通道：名稱含 `_` 時取最後一段；`gotyme`（GoTyme扫码）、`gcash`（GCash扫码）、`maya`（Maya直连）、`qrph`（QRPH扫码）、`grabpay`（GrabPay原生）有固定簡體標籤，其餘查 `UNCERTAIN_CHANNEL_MAP`（key 為商戶全名小寫），沒有則「找不到通道」。

**通道刷新**：選通道 → 狀態「开启」→ `reSearch`（`buttonIndex: 1`）→ 讀「共 N 条」→ 逐頁全選並按「更新」。回傳 `{ name, isMerchant, message, cardCount }`，`message === 'success'` 或錯誤字串。沒有通道也沒有商戶時，回「没有需要刷新的通道或商户名称」，且不查 Upstream。刷新完成後另開一張 page 進帳號頁查 Jili 通道總餘，用完關掉；不要用監控那張 `jiliPage`。查餘額失敗時刷新報表仍送出，Jili 餘額顯示 `N/A`。

## 更新登入狀態

`npm run daily-manual` 的順序是程式裡的順序：先 `loginAdminJili()`，再 `uploadAuthJiliAuthToGce()`。兩者都是 headed。

登入成功條件在 `jiliTools.login`：最多等 300 秒離開 hash 含 `/login` 的頁，再等 `label` 出現對應帳號（jili 用 `ACCOUNT_JILI`，admin 用 `ACCOUNT_JILI_ADMIN`）。`goToUrl` 有傳 `account` 時，15 秒內看不到該文字會丟「未登入（auth.json 失效）」。常駐程式的 `checkJiliLoginPage` 只等 5 秒的 `ACCOUNT_JILI` 文字，失敗不結束行程。

## 除錯

1. `config.json` 在專案根目錄且 JSON 合法。讀取失敗時 `getConfig()` 回 `{}`，後續會在點欄位時爆掉。
2. `jili_auth.json` 要在執行 `npm run dev` 的工作目錄。過期時看 `goToUrl` 的未登入錯誤。
3. 群組沒收到訊息：核對 `BALANCE_NOTIFICATION_GROUP_CHAT_ID`、bot 是否在群內、是否有另一個行程用同一 token polling。
4. 餘額監控沒報：要先送 `/monitor_on`。`/monitor_off` 之後要等本輪或 sleep 結束。
5. Upstream 是 `N/A`：查該家 `DOMAIN`、FastPay 的 `KEY`，以及 flow 是否仍用上面的 JSON 路徑。
6. 水位一直不發：該方向門檻要 `> 0`。同一側發滿 2 次後會改等對側；啟動時若在中間則不發，要等先碰到低或高水位。重啟後狀態清掉，再依當下餘額判斷。
7. 跑量沒發：`REPORT_HOURS_UTC8_LIST` 非空且為 `HH:mm`；成員統計的日期要有按 Enter。
8. Jili 通道總餘是 `N/A`：彙總列名稱要仍是「总共」；通道名要與後台下拉完整字串一致。
