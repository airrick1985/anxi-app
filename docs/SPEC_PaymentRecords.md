# SPEC：完整繳款紀錄（單筆、Excel 批次、公司借貸）

> 日期：2026-12-24
> 取代：[SPEC_UnitPaymentRecords.md](./SPEC_UnitPaymentRecords.md) 的 §4.3、§5、§10–§12，[SPEC_PaymentDueReminder.md](./SPEC_PaymentDueReminder.md) 的 §8.1（`paymentProofApi`）
> 程式：`functions/payments/`、`src/components/payment/`、`src/components/PaymentRecordsPanel.vue`、`src/components/customerCare/CarePayments.vue`、`src/utils/{paymentRecordActions,paymentExcel,paymentPlanEstimate}.js`

## 1. 原則

- 銷控系統與簽約客戶管理共用同一份資料：`salesHouseholds/{projectId}_{unitId}.paymentRecords`。
- 寫入只有一個入口 `paymentRecordsApi`。`updateSalesData` 收到內容不同的 `paymentRecords` 會拒絕，避免整包覆蓋。
- 每次寫入都在交易內留下修改紀錄，復原也是用它還原。
- 前端傳 `scope`：`sales` 檢查「銷控系統」權限，`care` 檢查「簽約客戶管理」權限並限已簽約的戶。系統管理員、超級管理員不檢查。

## 2. 資料

### 紀錄欄位（原有欄位之外）

| 欄位 | 說明 |
|---|---|
| `interest` | 金額裡的利息（元）。沒有利息時不存這個欄位 |
| `loan` | 公司借貸：`{ id, no, count, name }`；提前還清為 `{ id, payoff: true }` |
| `planSource` | 新增 `import`（Excel）、`loan`（分期）、`payoff`（提前還清） |

- 繳款日和實繳金額要一起填；預計日和預計金額至少填一個；預計的紀錄不能有憑證；利息不可大於金額。
- `paidAt`、`paidBy` 由後端在「預計變已繳」時寫入，改回預計時清除。
- 銀行貸款（期別含「貸款」，但不含公司、借貸、差額、不足、補、利息、自備）列入合計，不算逾期、不提醒客戶、客戶不可上傳匯款證明。
- 繳款比例與請佣用的比例只算本金：`實繳金額 − 利息`。

### 其他集合

| 位置 | 內容 |
|---|---|
| `projects/{id}/paymentLogs` | 每次修改的前後內容、原因、操作者、批次編號 |
| `projects/{id}/paymentBatches` | 每次 Excel 上傳的筆數、檔名、原因、是否已復原 |
| `projects/{id}/paymentUploads` | 修改銷控先上傳、儲存時才放進紀錄的憑證 |

退戶時在 `paymentLogs` 寫一筆分界；分界之前屬於前一位買方，不顯示也不能復原。復原退戶時分界失效。

## 3. 規則

- **原因**：修改或刪除「已繳」必填。補上原本沒有的憑證、復原不必填。
- **衝突**：前端帶紀錄的內容指紋 `ver`，同一筆被別人改過就拒絕（`details.reason = 'conflict'`）；別人改的是另一筆則兩邊都保留。
- **差額**：標記已繳時少繳的部分與已繳在同一個交易寫入，利息先算在這次繳的金額裡。
- **LINE 通知**：標記已繳時可勾選，預設不勾；沒有綁定就不顯示。Excel 匯入不通知。
- **憑證**：先檢查內容再上傳；寫入失敗時把剛上傳的檔案移到垃圾桶。刪除紀錄或移除憑證時檔案移到垃圾桶，復原時拿回來。
- **復原**：只有內容仍與當時寫入後相同才可以復原。

## 4. Excel

- 欄位依標題對應，不看順序。下載檔的「系統編號」欄是 `紀錄編號|內容指紋`，用來判斷同一筆與是否被改過。
- 空白＝不變；填「清空」＝清除；刪除必須在「動作」欄選「刪除」。
- 沒有系統編號時：同戶已有相同期別要填「新增」才會再加一筆；「修改」「刪除」要剛好找到一筆同期別。
- 沒有繳款紀錄的戶：已存合約期款優先，否則依首購與否、產品類型選期款範本試算；配套戶以配套房屋總價計算本約，差額用配套期款範本。下載前可逐戶或多戶改選。沒有成交價的戶無法試算。
- 預覽後才寫入；有問題的列不寫入，衝突的列預設不勾。寫入時逐戶在交易內重新比對，預覽後又被改過的列會略過並列出。
- 改到已繳的列，整批填一次原因。
- 每次上傳可整批復原，之後又改過的不覆蓋並列出。
- 各期本金合計與成交總價不同時只提醒。
- 有設定 Google Sheet 的建案：逐戶同步先略過，整批結束後由 `paymentBatchSheetSync` 同步一次。

## 5. 公司借貸

- 交屋前是一筆總額。按「公司借貸」選方案、填第一期日期，換成各期的約定繳款日（遇到沒有的日期取月底）。
- 前端試算 `src/utils/companyLoanCalculation.js` 與後端 `functions/payments/loan.js` 必須一致，由 `scripts/tests/paymentRecords.test.mjs` 逐期比對。
- 提前還清：預設為剩餘本金加最近一期利息，兩個金額都可改；未繳的各期刪除，可從修改紀錄復原。

## 6. 部署順序

1. 新函式 `paymentRecordsApi`、`paymentBatchSheetSync`，以及引用繳款模組的既有函式（`customerCareApi`、`customerCarePortal`、`customerCareSchedule`、`paymentReminderApi`、`paymentDueReminder`、`cancelPurchase`、`restoreCancelledPurchase`）。
2. 前端。
3. 最後才部署停用版 `paymentProofApi` 與新版 `updateSalesData`：先部署會讓還開著舊頁面的人不能存繳款紀錄。

## 7. 測試

| 指令 | 範圍 |
|---|---|
| `node --test functions/tests/payments.test.cjs` | 後端規則、權限、復原、Excel、借貸 |
| `node --test scripts/tests/paymentRecords.test.mjs` | 期款試算、Excel 讀寫、修改銷控差異、借貸前後端一致 |
| `node scripts/tests/payment-records-browser.mjs --only=T2,T12` | 真實畫面＋真實後端程式；各組可分開同時跑 |

## 8. 不做

自動比對銀行入帳、滯納金計算、開立收據。
