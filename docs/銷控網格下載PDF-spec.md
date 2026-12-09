# 銷控網格下載 PDF 功能 Spec（預覽 + 分頁參數 + 後端向量 PDF）

> 版本：v1.0（2026-08-22）
> 狀態：待確認
> 適用：銷控系統（viewMode=sales）＋ 報價系統（viewMode=quote），共用 [SalesControlSystem.vue](../src/views/SalesControlSystem.vue)

## 1. 目標與範圍

在銷控系統／報價系統的網格畫面新增「**下載銷控表**」功能：

1. 開啟**下載預覽對話框**，選擇紙張尺寸（A4 / A3）與方向（直式 / 橫式）
2. 系統**預設把全部棟別 × 全部樓層等比縮放塞進一頁**自動預排
3. 用戶可微調「**每頁樓層數（列）**」與「**每頁棟別數（欄）**」，超出即自動分頁，格子隨之等比放大
4. 預覽確認後下載 **PDF**（後端 pdfkit 向量產出，僅本機下載、不做雲端留存）

### 已確認的關鍵決策

| 決策點 | 結論 |
|---|---|
| PDF 生成方式 | 後端 pdfkit 向量 PDF（照付款表模式：onCall 回 base64 → `file-saver` 下載） |
| 中文字型 | Noto Sans TC（黑體，`functions/assets/fonts/NotoSansTC-*.otf` 已存在，適合網格數字） |
| 一頁塞不下的處理 | 預設單頁等比縮放；用戶可設「每頁樓層數 / 每頁棟別數」自動分頁，每頁重複棟別與樓層表頭 |
| 頁面附加內容 | 頁首（建案名稱＋台灣時間產製時間＋頁碼）、頁尾狀態顏色圖例、價格顯示模式標註 |
| 格子內容 | 戶別編號必顯；總價 / 坪數 / 單價 / 露台標示 / 文字標籤可個別勾選 |
| 功能範圍 | 銷控＋報價都加，資料跟隨當前模式（報價模式已售戶隱藏價格只印「已售」、永遠用表價） |
| 匯出範圍 | 匯出**當前住家/店面分頁**的全部戶別，**不受畫面篩選影響**（篩選淡化不反映到 PDF） |
| 版面一致性 | 前端計算完整版面（page plan，以 pt 為單位）傳給後端，後端**照畫不重算**，確保預覽＝PDF |

## 2. 範圍

### In scope
- `SalesControlSystem.vue` 網格工具列新增「下載銷控表」按鈕（格狀模式）
- 新增元件 `src/components/SalesGridDownloadDialog.vue`（參數設定 + 分頁預覽 + 下載）
- 新增共用版面計算模組 `src/utils/salesGridLayout.js`
- 新增後端模組 `functions/salesGridDocument.js` 與 Cloud Function `generateSalesGridPdf`
- `src/api.js` 新增 `generateSalesGridPdf` httpsCallable 封裝

### Out of scope
- 不動既有網格畫面的呈現邏輯（`flatGridData` / `statusColorMap` 等 computed 只讀取複用）
- 不做 Excel 版（既有 `exportToExcel` 已涵蓋資料匯出需求）
- 不做雲端留存（Storage / Drive / Firestore 記錄）
- 列表模式（`viewFormat === 'list'`）不提供此功能
- 車位圖、銷控圖片不在此表範圍

## 3. 前端

### 3.1 入口

`SalesControlSystem.vue` 網格工具列（住家/店面分頁切換附近）新增按鈕「**下載銷控表**」（icon：`mdi-file-pdf-box` 或 `mdi-download`）：

- 僅在 `viewFormat === 'grid'` 顯示；`filteredHouseholds` 為空時 disabled
- 點擊開啟 `SalesGridDownloadDialog.vue`，傳入 props：
  - `buildings`（= `buildingHeaders`）、`floors`（= `floorHeaders`，高樓在上）
  - `gridData`（floor × building 對照表）
  - `statusColorMap`、`salesParameters`（圖例用，依 `order` 排序）
  - `viewMode`（sales / quote）、`priceDisplayMode`（表價/底價/成交價；只當開啟時的預設值）
  - `projectName`、`displayType`（住家/店面）
  - 價格由對話框自行計算（`salesGridSummary.js` 的 `getHouseholdPrice`，與主畫面 `getDisplayTotalPrice` / `calculateUnitPrice` 同口徑）

### 3.2 Dialog 版面（fullscreen on mobile）

**上區：參數列**

| 參數 | UI | 預設值 |
|---|---|---|
| 紙張尺寸 | toggle：A4 / A3 | A4 |
| 方向 | toggle：直式 / 橫式 | 橫式（銷控表通常橫寬） |
| 價格（僅銷控模式） | toggle：表價 / 底價 / 成交價；只影響下載內容，不改變畫面網格 | 開啟時畫面網格的價格模式 |
| 每頁樓層數 | number input + slider，範圍 1 ~ 全部樓層數 | 全部（單頁） |
| 每頁棟別數 | number input + slider，範圍 1 ~ 全部棟別數 | 全部（單頁） |
| 格子內容 | checkbox 群：總價、坪數、單價、露台標示、文字標籤、網格顏色、總銷統計（僅銷控模式，§3.4） | 全勾 |

參數列下方即時顯示：**總頁數**（如「共 4 頁（樓層 2 段 × 棟別 2 段）」）與**格子尺寸估計**（如「格寬約 18mm」）；格寬換算 < 12mm 時顯示黃色警告「格子過小可能難以閱讀，建議減少每頁棟別數或改用 A3 / 橫式」（僅提示，不阻擋下載）。

**下區：分頁即時預覽**

- 以 HTML/CSS 依 §5 版面規格 1:1 模擬每一頁（含頁首、表頭、格子、圖例），多頁時直向排列可捲動，每頁上方標「第 x / y 頁」
- 任何參數變動即時重算重繪
- 預覽渲染與 PDF 共用 `salesGridLayout.js` 的 page plan（單位 pt），預覽以固定 zoom 轉 px 呈現

**底部動作列**

- `下載 PDF`：呼叫後端，成功後 `base64ToBlob` + `saveAs`（沿用 [PaymentSchedulePreviewDialog.vue](../src/components/PaymentSchedulePreviewDialog.vue) 模式）；呼叫期間按鈕 loading
- 檔名：`{yyyyMMdd}-{建案名}-銷控表.pdf`（台灣時間）；店面分頁時為 `…-銷控表-店面.pdf`
- `關閉`

### 3.3 分頁與版面計算（`src/utils/salesGridLayout.js`）

核心函式 `buildPagePlan({ paper, orientation, rowsPerPage, colsPerPage, buildings, floors, cells, contentOptions, ... })`，輸出完整 page plan（pt 單位），前端預覽與後端 payload 共用。

**紙張規格（pt）**：A4 = 595.28 × 841.89、A3 = 841.89 × 1190.55；橫式互換寬高。頁邊界四邊 28pt。

**每頁可用網格區** = 頁面 −（邊界 + 頁首高 + 圖例高 + 表頭列高 + 樓層表頭欄寬）。

**格子尺寸（等比縮放）**：以畫面比例 120:90（寬:高）為基準，

```
scale = min( 可用寬 / (colsPerPage × 120 + (colsPerPage−1) × gapX),
             可用高 / (rowsPerPage × 90  + (rowsPerPage−1) × gapY) )
cellW = 120 × scale；cellH = 90 × scale
```

- gap、格內字級、padding、圓角、露台 chip 全部乘同一 `scale`（畫面基準字級：戶別 14 / 總價 13 / 坪數・單價 11）
- 字級下限 4pt：低於下限仍照算（對應前述格子過小警告）
- **所有頁共用同一組 cellW/cellH**（以滿版 rowsPerPage × colsPerPage 計算），最後不足一段的頁面留白，確保跨頁格子大小一致

**分頁切割與頁序**：樓層依畫面順序（高→低）切成 `ceil(R / rowsPerPage)` 段、棟別依畫面順序（左→右）切成 `ceil(C / colsPerPage)` 段。頁序＝**先橫後直**：同一樓層段先走完全部棟別段，再往低樓層段（第 1 頁＝最高樓層段 × 最左棟別段）。每頁都畫該頁自己的棟別表頭列與樓層表頭欄。

**格子資料（每 cell）**：

```js
{ building, floor, unitId, bgColor,        // bgColor 來自 statusColorMap，空值 '#ffffff'
  soldOnly: bool,                          // quote 模式已售 → 只印「已售」
  hasTerrace: bool,
  tags: [ { text: '熱銷', bgColor: '#E53935', textColor: '#FFFFFF' } ],  // 文字標籤（勾選時才帶，取自 unitTags）
  lines: { total: '1,234萬', area: '45.6坪', unit: '27.1萬/坪' } }  // 依勾選與模式，前端算好字串
// item.data 為 null → { empty: true }（灰底 #e9ecef 空格）
```

價格字串一律由前端產生（與 `getDisplayTotalPrice` / `calculateUnitPrice` 同口徑；sales 模式跟隨對話框的「價格」切換；quote 模式固定表價），**後端不重算**。

### 3.4 總銷統計表（僅銷控模式）

「格子內容」勾選「總銷統計」（預設勾選、開啟對話框時重置）時，每一頁網格右側多一張直式統計表；報價模式不顯示勾選項、不畫表、不保留空間。

**口徑**（`src/utils/salesGridSummary.js`，全案戶別＋全案車位，不受住家/店面切換影響；萬為單位，原始數值加總、顯示時才四捨五入）：

- 店面＝`layout === '店面'`，其餘算住家；所有戶別都計入（含沒進網格的戶）
- 每戶總價同 `getDisplayTotalPrice` 銷控模式（list／floor 退表價／transaction 限小訂・補足・簽約且有成交價）；露台價：採成交價的戶為 0，floor 且有底價取 `price_floor_terrace`，其餘 `price_list_terrace`
- 住家／店面總銷＝Σ(總價 − 露台價)；露台價格＝Σ露台價；總售坪＝Σ`area_house_ping`；均價＝總銷 ÷ 總售坪（坪數 0 顯示 `-`）
- 車位：list＝`price_list`；floor＝`price_floor || price_list`；transaction＝成交車位（`isDealParking` 且綁定戶別狀態為小訂/補足/簽約）且有 `price_transaction` 時取成交價，否則表價
- 全案總銷＝住家總銷＋店面總銷＋車位總銷＋露台價格

| 列 | 格式 | 省略條件 |
|---|---|---|
| 住家總售坪／住家總銷／**住家均價** | `5,887.20坪`／`372,404萬`／`63.26萬/坪` | — |
| 店面總售坪／店面總銷／**店面均價** | 同上 | 全案沒有店面戶 |
| 車位總銷 | `34,195萬` | 沒有車位 |
| 露台價格 | `2,294萬` | 露台合計為 0 |
| **全案總銷** | `438,533萬` | — |

粗體列為重點列：黃底 `#FFEB3B`＋紅色粗體；一般列白底、標題粗體深色、數值一般字深色；細框線、文字水平垂直置中。

**版面**（`buildPagePlan` 選用參數 `summaryRows`）：字級 9pt、列高 17pt，固定不隨 scale 縮放；欄寬依最長字串估算（CJK ≈ 字級、其他 ≈ 字級×0.6，加左右內距 6pt，有下限）。網格可用寬先扣「表寬＋間距 10pt」再算 scale，「網格＋間距＋表」整體水平置中（以滿版棟別段寬計，各頁位置一致），表上緣對齊 `gridTop`。plan 多回傳 `summary: { x, y, w, labelW, valueW, rowH, font } | null`；沒有 `summaryRows` 時其餘輸出與原本相同。下載時 payload 帶 `doc.layout.summary` 與 `doc.summary`（rows），後端照座標畫不重算。

## 4. 後端：`generateSalesGridPdf` Cloud Function

```js
exports.generateSalesGridPdf = onCall({
  region: "asia-east1",
  timeoutSeconds: 120,
  memory: "512MiB",       // 依專案規範
}, async (request) => { ... })
```

- 新增模組 `functions/salesGridDocument.js`，`module.exports = { buildSalesGridPdf }`；`index.js` handler 內 **lazy require**（照 `paymentDocument.js` 模式）
- 字型：`functions/assets/fonts/NotoSansTC-Regular.otf` / `NotoSansTC-Bold.otf`（已存在，不需新增檔案）
- 無需 secrets、無外部 API

### 4.1 Request payload

```js
{
  projectId: string,
  doc: {
    projectName: string,
    titleSuffix: string,           // '' 或 '（店面）'
    generatedAt: string,           // '2026年8月22日 14:30'（前端台灣時間組好）
    priceModeLabel: string,        // '表價' | '底價' | '成交價'（quote 模式固定 '表價'）
    paper: 'A4' | 'A3',
    orientation: 'portrait' | 'landscape',
    layout: {                      // pt 單位，前端 buildPagePlan 算好
      cellW, cellH, gapX, gapY, fontScale,
      floorHeaderW, buildingHeaderH, headerH, legendH
    },
    legend: [ { statusName, colorCode } ],   // salesParameters 依 order 排序
    summary: [ { key, label, value, highlight } ],  // 總銷統計（§3.4，可省略；同時帶 layout.summary 座標）
    pages: [ {                     // 依頁序排好
      pageNo, totalPages,
      buildings: [string],         // 本頁棟別段
      floors: [string],            // 本頁樓層段（高→低），顯示 '{n}F'
      cells: [ /* §3.3 格子資料，依 floor×building 順序攤平 */ ]
    } ]
  }
}
```

後端僅做基本 schema 驗證（pages 非空、cells 數量 = floors × buildings、色碼格式），排版照 layout 直接繪製，不符回 `invalid-argument`。

### 4.2 Response 與限制

```js
{ status: 'success', fileName, mimeType: 'application/pdf', base64 }
```

- 沿用 7MB 保護：`buffer.length > 7*1024*1024` → `HttpsError('resource-exhausted')`（向量網格實際預估數十~數百 KB，遠低於上限）

## 5. 版面規格（每頁）

1. **頁首**（單列）：左＝「**{建案名}{titleSuffix} 銷控表**」（Bold）；中＝「價格：{priceModeLabel}」；右＝「{generatedAt}　第 {pageNo} / {totalPages} 頁」
2. **網格區**：
   - 頂列棟別表頭（Bold、置中）、左欄樓層表頭（`{n}F`、置中），底色淡灰 `#f5f5f5`
   - 格子：圓角矩形填 `bgColor` + 細框線 `#d0d0d0`；內容由上而下置中：**戶別編號（Bold）**、總價（`{n}萬`）、坪數（`{n}坪`）、單價（`{n}萬/坪`）——依勾選顯示
   - `soldOnly`：只印置中「已售」；`empty`：灰底 `#e9ecef` 無內容；`hasTerrace` 且有勾露台：格內右上角小綠點或「露」小字（縮放後過小則省略，門檻：cellW < 40pt）
   - `tags` 且有勾文字標籤：格內右上角一條標籤帶（高 14×scale），由右往左排圓角 chip（底色 `bgColor`、字色 `textColor`、字級 9×scale、單顆最寬 48×scale 超出截斷「…」），最多 2 顆，其餘折成灰底 `+N`；有標籤的格子內容區上緣內縮 16×scale（與畫面 `.unit-card.has-tags` 同），不與戶別編號重疊；有露臺綠點時標籤帶右界內縮讓開；cellW < 40pt 省略
3. **頁尾圖例**（單列、置中）：依 `legend` 順序排「■色塊 + 狀態名」，寬度不足時自動換行（圖例高度依行數動態計入 layout）

PDF 與預覽用同一份 layout 數值，允許 ±1pt 內的渲染差異。

## 6. 檔案異動清單

### 新增
| 檔案 | 內容 |
|---|---|
| `src/components/SalesGridDownloadDialog.vue` | 參數設定 + 分頁預覽 + 下載 |
| `src/utils/salesGridLayout.js` | `buildPagePlan` 版面/分頁計算（前端預覽與後端 payload 共用來源） |
| `functions/salesGridDocument.js` | `buildSalesGridPdf`（pdfkit 渲染） |

### 修改
| 檔案 | 內容 |
|---|---|
| `src/views/SalesControlSystem.vue` | 網格工具列加「下載銷控表」按鈕 + 掛載 Dialog、傳 props |
| `src/api.js` | 新增 `generateSalesGridPdf` httpsCallable（timeout 120000） |
| `functions/index.js` | 新增 `exports.generateSalesGridPdf`（lazy require 模組） |

無 Firestore 結構變更、無 firestore.rules 變更、functions 無新增依賴。

## 7. 邊界情況

- **無戶別資料**：入口按鈕 disabled
- **單棟或單層**：正常運作（1×N / N×1 網格）
- **樓層含非數字**（如 B1）：跟隨畫面現行 `parseInt` 排序邏輯，與畫面呈現一致
- **狀態無對應顏色**：格子白底（同畫面 fallback）；圖例僅列 salesParameters 有設定的狀態
- **超大建案**（如 30 棟 × 40 層單頁）：照算照畫，靠格子過小警告引導用戶分頁，不硬性阻擋
- **每頁樓層數/棟別數設 1**：允許（極端多頁），總頁數 > 60 時預覽僅渲染前 60 頁並提示（PDF 仍完整產出）
- **產製失敗 / 逾時**：Dialog 顯示錯誤 snackbar，可重試；不影響主畫面

## 8. 部署

- 前端照常 `npm run release:safe`
- 後端：`firebase deploy --only functions:generateSalesGridPdf`（必要時加 `FUNCTIONS_DISCOVERY_TIMEOUT=120`）

## 9. 格內文字縮放（不超出格子）

格子內容多（露台拆分＋文字標籤共 5 行）或戶別編號很長時，舊版 PDF 的文字會畫到格子外，預覽則被裁掉，兩邊看起來不一樣。

- `salesGridLayout.js` `fitCellLines(cell, plan)`：行數太多時全部行同比例縮字；單行太寬只縮那一行（行高不變）。預覽照它畫。
- 後端 `salesGridDocument.js` `fitCellLines` 同公式（寬度改用實際字寬），另外把文字裁切在格內當保險。
- 常數兩邊同值：`CELL_PAD = 3`、`CELL_LINE_H = 1.25`、`TAG_TOP_INSET = 16`、`TAG_MIN_CELL_W = 40`。
- pdfkit 的 y 是字型行框頂端（Noto Sans TC 行框高 1.448×字級），直接用會比瀏覽器低；後端 `lineText` 以「行框頂端往下 0.99×字級」為基線，與預覽對齊。表頭文字太寬也會縮。

## 10. 版型「價格表」（PDF＋Excel，僅銷控模式）

對話框上方「版型」可選「銷控網格｜價格表」。價格表是試算表式的整張價格表，一律縮放成一頁。

### 內容

- 標題「{建案}{表價｜底價｜成交價}表」、日期。
- 樓層拆成 1～3 塊左右並排（預設：樓層超過 8 層拆 2 塊）；切點自動找，讓各塊高度接近（有露台的樓層佔 5 列，其餘 2 列）。
- 每戶兩欄：`[坪數｜單價]`、下一列合併為`總價`（不含露台的房屋價）。該樓層有露台戶時多三列：`NF露台坪`、`[露台坪｜露台單價]`、`露台總價`；沒有露台的戶與沒有戶的位置填灰。
- 每棟欄合計：`[總坪｜均價]`、`總價`。
- 店面（`layout === '店面'`）列在網格下方：戶別／`[坪｜單價]`／總價。樓層無法解析或同一位置重複的住家戶也列在這裡，數字照常計入住家。
- 車位表：同樓層、尺寸、類型、價格併成一列（樓層｜尺寸｜類型，無類型顯示「價位」｜單價｜數量｜小計），最後一列合計。
- 總銷統計：與 §3.4 同口徑（`salesPriceSheet.test.mjs` 有比對 `computeSalesSummary`）。
- 不顯示水平價差／立面價差（系統沒有這些資料）。
- 勾選「狀態顏色」：戶別格依銷控狀態色打底（白色不上色），表尾附圖例。

### 實作

- `src/utils/salesPriceSheet.js`：`buildPriceSheet(opts)` 產生與繪製方式無關的表格模型 `{ cols, rows, cells, frames, styles }`；`fitPriceSheet` 算縮放。預覽、Excel、PDF 都只照模型畫。
- `src/components/salesGrid/SalesPriceSheetPanel.vue`：參數與預覽（整張表以 transform 縮放）。
- `src/utils/salesPriceSheetExcel.js`：前端用 exceljs 產生 xlsx。每戶坪數／單價／總價是數值；欄合計、均價、車位小計與合計、總銷統計帶公式（模型的 `f`），開啟時重算。橫式／直式、A4／A3、縮成一頁。
- `functions/salesPriceSheetDocument.js`：`generateSalesGridPdf` 收到 `doc.template === 'priceSheet'` 時走這裡，照模型畫單頁 PDF，文字太寬縮字。
- payload：`{ projectId, doc: { template: 'priceSheet', projectName, priceLabel, page: { paperW, paperH, scale, x0, y0 }, sheet: { cols, rows, styles, frames, cells: [{ r, c, rs, cs, s, t, fill }] } } }`
- 測試：`node --test scripts/tests/salesPriceSheet.test.mjs`；本機測試頁 `docs/local/sales-grid-download-harness`。

## 11. 價格表 Excel：底價調整明細分頁

勾選「底價調整明細（Excel）」（預設勾）時，Excel 在價格表後面附上每一次調價排程的底價調整，一次一頁（PDF 不含）。

- 範圍：排程狀態 `done`（已執行、未還原），且異動紀錄裡有動到底價（房屋 `price_floor_house_only`／`price_floor_house_total`／`price_floor_terrace`，車位 `price_floor`）。只調表價的排程不列。調價排程與 Excel 排程都算。
- 分頁名：`YYYYMMDD底價調整`（執行完成的台灣日期）；同一天多次時較晚的加 `(2)`、`(3)`。分頁順序新的在前。
- 內容：標題、執行時間、調整內容（排程的 `summary`）；房屋清單（戶別｜棟別｜樓層｜坪數｜調整前底價｜調整後底價｜價差｜調整前單價｜調整後單價｜單價差），依棟別、樓層高到低排序，最後合計列（帶公式）；露台底價有變時多三欄；下方接車位清單（車位｜樓層｜尺寸｜調整前｜調整後｜價差）。
- 房屋底價＝不含露台（同價格表口徑）。棟別、樓層、坪數、車位尺寸取目前資料。
- 資料來源：前端呼叫 `scheduledUpdateApi` 的 `list` 與各排程的 `detail`（一次 4 筆），不需改後端。讀取失敗（例如沒有銷控系統權限）仍下載價格表並提示。
- 不含：退戶補調價、手動改價、匯入等不是排程造成的底價變動。
- 實作：`src/utils/floorPriceHistory.js`（輸出與價格表相同的表格模型）、`salesPriceSheetExcel.js` `addModelSheet`（直式 A4、縮成一頁寬）。
