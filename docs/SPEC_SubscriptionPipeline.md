# SPEC：訂閱管理 — 跟進流程（報價 → 兌現）

> 版本：v1.2
> 日期：2026-12-21（台北時間）
> 狀態：已確認（2026-10-02 與需求方逐輪確認；2026-10-14 重新釐清款項階段、下一步與天數計算；2026-12-21 新增專案服務、未成交、報價單編號與報價單紀錄，見 §9）
> 取代：`SPEC_SubscriptionPaymentRecords.md` 的 `paymentRecords`（舊資料經 §8 轉換後改走本規格）

---

## 1. 流程

每筆訂閱（建案 × 單一系統）各自跟進；續約時在同一筆訂閱「開新一輪」，舊輪保留為歷史。

| 層級 | 步驟 key | 名稱 | 額外欄位 |
|---|---|---|---|
| 輪次 | `quote` | 報價 | 系統內報價單（§4）；下載 PDF 自動存為本步附件 |
| 輪次 | `signed` | 客戶回簽 | — |
| 輪次 | `activated` | 系統啟用 | `startDate`、`endDate`、`userCount` → 寫回訂閱期間與人數方案 |
| 每期款 | （欄位）`dueDate` | 預計請款日 | 依付款條件自動計算，可手動改 |
| 每期款 | `invoice` | 開立發票 | `invoiceNo`、`invoiceAmount` |
| 每期款 | `submitted` | 請款送件 | `expectedPayDate`（預計撥款日，選填） |
| 每期款 | `cashed` | 款項兌現 | `method`（匯款／支票／現金）、`chequeNo`、`chequeDueDate`、`receivedAmount` |

- 每步共通：`date`、`note`、`attachments[]`、`by`／`byName`／`at`（操作人與時間）。
- 依序完成；可「略過」（必填原因，`status: 'skipped'`）；可撤銷「其後步驟皆未完成」的步驟。
- 略過的步驟可「補登」：填寫與完成相同的欄位後改為 `done` 並清除略過原因，不受其後步驟是否已完成限制（無暫存）。
- 款項步驟需本輪「系統啟用」已完成或略過。
- 完成／略過／補登／撤銷皆自動寫一筆系統跟進紀錄（補登會附上原略過原因）。

### 1.1 款項階段與天數（`installmentTiming`，前端列表／抽屜與後端提醒共用）

流程：新增款項 → 預計請款日 → 開立發票 → 請款送件 → 款項兌現。

| 階段 | 條件 | 下一步 | 對照日期 | 顯示 |
|---|---|---|---|---|
| 待請款 | 未開票，且請款日未到或未定 | 開立發票 | 預計請款日 | 灰「N 天後」；未定顯示「請款日待定（付款條件）」 |
| 待開票 | 未開票，今天 ≥ 請款日 | 開立發票 | 預計請款日 | 橘「今天」／「已過 N 天」（該請款） |
| 待送件 | 已開票（可提早開） | 請款送件 | 預計請款日 | 未到灰、到了或過了橘 |
| 待兌現 | 已送件 | 款項兌現 | 票期（已收支票）＞預計撥款日 | 未到灰、當天橘、過了紅「逾期 N 天」；皆未填顯示「已送件 N 天」 |
| 已結清 | 各期皆兌現 | — | — | — |

- 逾期（紅字、計入階段卡逾期數）只有「待兌現且已過撥款日／票期」；過請款日未送件為橘字「該請款」，不算逾期。
- 待回簽：報價滿 7 天未回簽仍標逾期（不變）。
- 進度條 7 格：報價／回簽／啟用／請款日／開票／送件／兌現；「請款日」於到達請款日或已提早開票時亮起。多期時顯示「2/3 期」。

## 2. 資料模型（Firestore `anxi-app`）

### 2.1 `subscriptions/{subId}` 新增欄位

```jsonc
{
  "billTo": { "name": "", "taxId": "", "contactName": "", "phone": "" }, // 買受人
  "projectIconUrl": "",          // 建案尚未建立前暫存的圖示
  "cycles": [Cycle],             // 依 no 升冪；最後一筆為目前輪次
  "nextFollowUpDate": "",        // 最新一筆「非系統」跟進的下次跟進日
  "lastFollowUpAt": "", "lastFollowUpText": ""
}
```

```jsonc
// Cycle
{
  "id": "CYC-<ts>", "no": 1, "createdAt": "ISO",
  "steps": { "quote": Step, "signed": Step, "activated": Step },
  "quote": Quote | null,
  "installments": [Installment],
  "reminders": { "unsigned": "YYYY-MM-DD", "renewal": { "d60": "", "d30": "" } }
}
// Step
{ "status": "pending|done|skipped", "date": "", "note": "", "skipReason": "",
  "attachments": [], "by": "", "byName": "", "at": "", /* 步驟額外欄位 */ }
// Installment
{ "id": "INS-<ts>-<i>", "no": 1, "label": "第1期", "amount": 0,
  "base": "signed|activated|firstAppointment|date", "offset": 0, "offsetUnit": "day|month", "fixedDate": "",
  "dueDate": "",
  "steps": { "invoice": Step, "submitted": Step, "cashed": Step },
  "remindersSent": { "request7": "", "request0": "", "requestFor": "", "late": "", "overdue": "", "overdueFor": "" } }
```

- 報價儲存時，若本輪所有款項皆無進度 → 依付款條件重建 `installments`。
- `dueDate` 為空且基準日已知時自動帶入（前端儲存、後端提醒皆會解析）。

### 2.2 `subscriptions/{subId}/followups/{autoId}`

`{ type: 電話|拜訪|Email|LINE|其他|系統, content, attachments[], nextFollowUpDate, cycleNo, createdAt, createdBy, createdByName }`

### 2.3 `subscriptionSettings/quote`（報價單設定）

`{ companyName, companyNameEn, from: { contactName, phone, taxId }, defaultNotes, defaultItems[{name, desc, amount}], seals[{url, storagePath}], validDays, taxRate, planTemplates[{ name, plan[] }], noteTemplates[{ name, content }] }`

## 3. 列表

- 階段卡：全部／報價中／待回簽／待啟用／待請款／待開票／待送件／待兌現／已結清；顯示數量與逾期數，點選即篩選。
- 新欄位：進度（7 段進度條＋階段＋多期時「N/M 期」）、下一步（動作＋期別金額，第二行依 §1.1 顯示對照日期與天數）、下次跟進。
- 點列開右側抽屜（手機全寬）：「流程」「跟進紀錄」兩頁籤，頂部可開「訂閱資料」編輯。

## 4. 報價單

- 版型：`docs/富宇地產股份有限公司-線上預約系統(曙光之森64戶)-報價單-2026-08-27.jpg`。
- 品項：品名＋說明＋金額；小計、營業稅（預設 5%，四捨五入）、總計；優惠價（含稅最終價，選填，填了總計劃線、紅字顯示）。
- 實收基準 `finalAmount` = 優惠價 || 總計；付款條件以此拆期，比例制最後一期吸收尾差。
- 付款條件基準：回簽後／啟用後／首次有效預約後（N 天或 N 個月）／指定日期；可存為範本。
- 下載 PDF／PNG，檔名 `{買受人}-{第一品項}-報價單-{YYYY-MM-DD}`。
- 報價內容變更後 `version + 1`；下載 PDF 時若此版未存檔 → 上傳並加入「報價」步驟附件（檔名加 `-v{n}`）。
- 報價單編號見 §4.1。
- 備註說明可套用範本（取代目前內容）；範本於「報價單設定 › 範本」新增／編輯／刪除，編輯器可「存範本」。
- 圖片：自圖片庫插入，疊在最上層自由擺放；預覽上拖曳移動、拖角落等比縮放、拖把手旋轉（15° 吸附），Delete 移除。
  `quote.images[{ id, imageId, name, url, x, y, w, h, rotate }]`，座標以 A4 794px 為基準，超出紙張部分匯出時裁切。
- 圖片庫 `subscriptionQuoteImages/{id}`：`{ name, url, storagePath, contentType, width, height, createdAt }`，全站共用；
  刪除／替換只影響圖片庫，已插入報價單的圖片保留原檔。

### 4.1 報價單編號

- 格式 `Q-YYYYMM-NNN`（例 `Q-202612-001`）：年月取報價日期，每月從 001 起，訂閱與專案服務共用流水號。
- 編號留空時，第一次儲存報價單自動取號，存在 `quote.no`；改版不換號。尚未取號的報價單按儲存／PDF／PNG／列印時即使沒改內容也會先存檔取號。
- 流水號存在 `subscriptionSettings/quoteCounter` 的 `months.{YYYYMM}`，取號用交易（`allocateQuoteSeq`）。
- 編號可修改：報價單編輯器「基本 › 編號」可改成任意文字（上限 40 字），預覽即時更新。
  - 不可與其他報價單重複（訂閱各輪＋專案服務）：欄位下方顯示提示，儲存／匯出被擋。
  - 改成 `Q-YYYYMM-NNN` 格式時，該月流水號推到至少 NNN（`reserveQuoteSeq`），之後自動取號不會撞號；改小不往回調。自動取號若碰到已被手動使用的編號會再往下取。
  - 清空後儲存＝重新自動取號。
  - 改掉既有編號寫一筆系統跟進紀錄；該版已存過 PDF 時視同內容變更升版（原本沒編號、這次才填不升版）。
- 印在報價單標題下方（`No: Q-202612-001`），檔名為 `{買受人}-{第一品項}-{報價單|請款單}-{日期}-{編號}`。
- 既有報價單補編號：`scripts/backfillQuoteNumbers.mjs`（預設只讀，`--apply --backup=路徑` 寫入）；依報價日期排序接續流水號，報價日期空白的略過（之後儲存時取號）。

## 5. 系統啟用連動

- 完成 `activated`：重算訂閱 `startDate` = 各輪已啟用最小值、`endDate` = 最大值；`userLimitTiers` 加一筆 `{ count, startDate, endDate, cycleId }`。
- 撤銷：移除該輪 tier 並重算期間（無任何已啟用輪 → `null`）。
- 建案（`projects/{projectId}`）於首次啟用時才建立；超級管理員授權改由 `startDate` 由空變有值時觸發。
- 新建案的建案 ID 新增時可留空，可隨時於「訂閱資料」補填；完成「系統啟用」時若仍未設定則必填（與啟用日同一次寫入）。
  設定後同建案名稱、尚未啟用且未設 ID 的其他訂閱一起套用。未設 ID 時建案圖示暫存於 `subscriptions/pending/`。
- 未啟用（`startDate` 為空）的訂閱不出現在客戶「訂閱查詢」。

## 6. Email 提醒（每日 09:00 彙整一封，分區塊）

| 區塊 | 條件 | 去重 |
|---|---|---|
| 即將請款 | 未送件、`0 ≤ 請款日 − today ≤ 7` | 7 天內一次（`request7`）、當天一次（`request0`）；`requestFor` 與目前請款日不同時重新計算 |
| 已過請款日未送件 | 未送件、`請款日 < today` | `remindersSent.late` 距今 ≥ 7 天才再寄 |
| 逾期未兌現 | 已送件未兌現、`票期／預計撥款日 ≤ today` | `remindersSent.overdue` 距今 ≥ 7 天才再寄；`overdueFor` 與目前日期不同時重新提醒 |
| 報價未回簽 | 報價完成 ≥ 7 天、未回簽 | `reminders.unsigned` 距今 ≥ 7 天才再寄 |
| 續約提醒 | 目前輪已啟用、`endDate − today` 於 (30,60] / [0,30] | `reminders.renewal.d60/d30` |
| 今日待跟進 | `nextFollowUpDate ≤ today` | 不去重（新增跟進後自動消失） |

## 7. 權限

沿用 `超級管理員`、`系統管理員`。附件單檔上限 7MB。

附件上傳統一用 `UploadDropZone`：拍照（手機開系統相機、桌機開視訊鏡頭）／圖片／檔案、拖曳、滑鼠停在框上按 Ctrl/⌘+V 貼上截圖；逐檔上傳顯示進度，失敗可重試。JPEG 超過 1.5MB 或長邊 > 2400px 先縮到 2400px，HEIC 轉 JPEG，PNG／WebP 保留透明、僅超過 7MB 才縮小。

## 8. 舊資料轉換

`scripts/migrateSubscriptionPipeline.mjs`（dry-run 預設，`--apply` 寫入）：
- 無 `cycles` 的訂閱 → 第 1 輪；報價／回簽／啟用標 `done`（日期 = 啟用日，備註「舊資料轉換」）。
- `paymentRecords` → 各期款：`agreedDate` → `dueDate`（base `date`）；`invoiceIssued` → 發票 done；`paidDate` → 兌現 done（發票、送件未記錄者標 done 無日期）；提醒去重紀錄重新開始。
- 前後端另有相同的即時轉換（`legacyToCycles`），未跑腳本也能正確顯示與提醒。

## 9. 專案服務、未成交、報價單紀錄（v1.2）

### 9.1 專案服務

不需訂閱的客製服務（例：客製化功能製作）。與訂閱並列為另一種案件，共用報價單編輯器、版型、報價單設定、圖片庫與請款流程。

- 資料：`serviceProjects/{SVC-<ts>}`，跟進紀錄在 `serviceProjects/{id}/followups`。不寫入 `subscriptions`，因此不觸發超級管理員授權，也不出現在客戶訂閱查詢、使用報表。
  `{ kind: 'service', serviceName, projectName, projectId, billTo, contactName, contactPhone, contactEmail, remarks, attachments[], cycles: [Cycle], quoteSeed, nextFollowUpDate, lastFollowUpAt, lastFollowUpText, createdAt, createdBy, createdByName }`
- 建案選填：填了既有建案名稱會帶入建案 ID，不會建立建案文件。
- 一個案件一張報價單（可改版），`cycles` 固定一輪、沒有「開新一輪」；客戶追加項目另開新案件。
- 新增時可「從舊案複製」：帶入買受人、聯絡人與來源報價的品項／備註／付款條件／圖片（存在 `quoteSeed`，第一次儲存報價單後清除）。
- 輪次：`cycle.kind = 'service'`，步驟為 `quote` → `signed` → `delivered`（交付驗收：日期、備註、附件）。
- 付款條件基準：回簽後（`signed`）／交付後（`delivered`）／指定日期。複製訂閱的付款條件時，「啟用後」「首次有效預約後」改成「交付後」；付款條件範本只列出基準適用的。
- 款項步驟：需已回簽；基準為「交付後」的款項另需交付驗收已完成或略過（訂金可在交付前請款）。
- 階段：回簽後，目前未結清的款項若是「交付後」（或沒有未結清款項）且尚未交付 → 「待交付」；其餘同 §1.1。
- 撤銷：回簽需尚未交付且款項皆無進度；交付驗收需「交付後」的款項皆無進度。
- 每日提醒（§6）：專案服務併入即將請款、已過請款日未送件、逾期未兌現、報價未回簽、今日待跟進；沒有續約提醒。表格第一欄顯示買受人（無則建案名稱），第二欄顯示服務名稱。

### 9.2 未成交

- 已完成報價、客戶尚未回簽時可標記（訂閱與專案服務皆可），必填原因：`cycle.lost = { date, reason, by, byName, at }`；可復原（設回 `null`）。
- 標記後該輪所有步驟停用；列表階段為「未成交」，不計入「全部」，點「未成交」階段卡才列出；不再寄報價未回簽與待跟進提醒。
- 訂閱的續約輪標記未成交後可「開新一輪」。
- 標記與復原皆寫一筆系統跟進紀錄。

### 9.3 頁面

- 分頁：「案件」｜「報價單紀錄」。
- 案件：類型切換 全部／訂閱／專案服務；只看專案服務時隱藏訂閱專用欄位（狀態、系統功能、使用者上限、訂閱期間、最早有效預約）與篩選。階段卡「待啟用」只在訂閱、「待交付」只在專案服務出現。「新增」選訂閱或專案服務。
- 報價單紀錄：訂閱各輪與專案服務的報價單一張一列——編號、類型、買受人、案件、第一品項、金額（實收基準）、版本、報價日期、狀態、PDF（報價步驟最新的 PDF 附件）；可搜尋，依類型／狀態／月份篩選，顯示報價合計；點列開啟該案件並選到該輪。
- 報價單狀態（`quoteStatusOf`）：草稿（報價未完成）／待回簽／已成交（已回簽）／已結清（各期皆兌現）／未成交。

### 9.4 檔案

- 共用邏輯：`src/utils/subscriptionPipeline.js`、`functions/utils/subscriptionPipeline.js`（後者由前者去掉 `export` 產生，需保持一致）。
- 前端：`src/views/SubscriptionManagement.vue`、`src/components/subscription/ServiceCaseDialog.vue`、`QuoteRecordList.vue`、`PipelineDrawer.vue`、`QuoteEditorDialog.vue`、`quoteDefaults.js`。
- 後端：`functions/index.js` `executeSubscriptionPaymentReminderLogic`；測試 `functions/tests/subscriptionPipeline.test.cjs`。
- 本機測試頁：`docs/local/service-quote-harness`（記憶體 mock，port 5241）。
