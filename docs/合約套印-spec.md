# 合約套印 功能 Spec

把建設公司提供的空白合約 PDF 做成「套印範本」，在合約製作設定中以該戶資料自動帶入（金額轉國字大寫、勾選框依條件打 V），預覽後列印或存 PDF。

## 1. 入口與權限

- 入口一：銷控系統 › **功能 › 合約套印**（手機在「全部功能」）。可不選戶別直接管理範本；上方選戶別後帶入該戶資料，可隨時切換。沒選戶別或金額還在計算時不能列印、存 PDF。
- 入口二：銷控系統 › 戶別 › **合約製作設定** 視窗標題列「合約套印」按鈕（`ContractDocDialog.vue`），固定為該戶。
- 開啟後先看到本建案的範本清單；點範本進入預覽。
- 兩個入口的價款與期款都由 `ContractDocDialog.vue` 計算：入口一由 `ContractPrintHub.vue` 以 `dataOnly` 掛載它，只取 `models` 事件的結果、不顯示視窗。戶別資料要先經過 `withDealParkings()`（`unitDocContext.js`），總價才會含車位。
- **有本建案「銷控系統」權限者**（超管／系管免勾）：新增／改名／刪除範本、編輯範本（拖曳位置、字型字級、綁定欄位、顯示條件、自動偵測）、修改建案設定。
- 沒有銷控系統權限者（例如從報價系統開啟）：只能預覽、列印、存 PDF（工具列不顯示編輯工具，物件不可選取）。

## 2. 資料模型

| 位置 | 內容 |
|---|---|
| Firestore `contractPrintTemplates/{templateId}` | `projectId`、`name`、`pdfName`、`pdfPath`、`pages`、`objects[]`、`removedPages[]`、`createdAt`、`updatedAt`、`updatedBy` |
| Firestore `contractPrintConfigs/{projectId}` | 建案層級設定（見 §4） |
| Storage `contractPrint/{projectId}/{templateId}.pdf` | 空白合約 PDF；插入或排序頁面後換成 `{templateId}-{時間}.pdf`，以 `pdfPath` 為準 |

`objects[]` 每個物件：`page`、`x`、`y`（基線）、`size`、`font`（PostScript 名稱；內建繁體字型以 `web-` 開頭）、`color`、`bg`（底色，沒有＝透明）、`anchor`（start/middle/end）、`maxW`（最大寬度，超過自動縮小）、`group`、`text`（固定文字）、`bind: { field, fmt, dp?, place?, lead?, index? }`（`dp` 小數位數 0～4；`index` 清單欄位第幾筆）、`when: { field, value, index? }`、`todo`（自動偵測到但未設定，不輸出）。

### Firestore 規則（Console 手動新增；前端未用 Firebase Auth，寫入權限由前端依銷控系統權限判斷）

| Collection | 讀 | 寫 |
|---|---|---|
| `contractPrintTemplates` | 已登入 | 已登入 |
| `contractPrintConfigs` | 已登入 | 已登入 |

Storage：`contractPrint/**` 需允許已登入讀寫（目前正式環境 Storage 規則為全開，收斂時要涵蓋此路徑）。

## 3. 新增的資料欄位（Excel 匯入／匯出同步）

戶別 `salesHouseholds`（戶別資料 Excel 欄位標頭）：

| key | Excel 標頭 | 型別 |
|---|---|---|
| `build_no` | 建號 | 文字 |
| `area_reg_main_sqm` | 登記主建物面積(平方公尺) | 數字 |
| `area_reg_ancillary_sqm` | 登記附屬建物面積(平方公尺) | 數字 |
| `common_share` | 共有部分持分 | 文字（`1525/100000`、`100000分之1525` 或只填分子） |

車位 `salesParkings`：`deed_type`「車位權狀」（有獨立權狀／無獨立權狀；空白用建案預設）。車位一般格式匯入改為**依標頭名稱**對應欄位，「車位權狀」可省略，舊檔仍可匯入。

## 4. 建案設定（`contractPrintConfigs/{projectId}`，合約套印內「建案設定」）

| 欄位 | 說明 |
|---|---|
| `landAreaTotalSqm` | 全部土地面積（㎡） |
| `commonBuildNo` | 共有部分建號 |
| `commonAreaSqm` | 共同使用部分面積（整棟，㎡） |
| `commonShareDen` | 持分分母（戶別持分只填分子時補上） |
| `parkingShare` | 共用部分持分（車位）：每個車位的持分分子 |
| `mergeParkingShare` | 是否併入共用部分持分：共用部分持分＝戶別持分＋車位持分×車位數（例 2461＋1502×1＝3963） |
| `parkingDeedDefault` | 車位權狀預設 |
| `installmentMap` | 付款欄位對應的期別名稱 `{ deposit: ['訂金'], signPay: [...], ... }`；未設定時依名稱比對 |
| `customFields` | 自訂欄位 `[{ key, label, type, value }]`（建案層級常數） |

期款自動比對（未設定時）：定金＝含「訂金／定金」；簽約款＝含「訂金／定金／簽約」（合約寫「本款項包括已收定金」）；備證款＝「備證／用印」；完稅款＝「完稅」；銀行貸款＝「貸款」；交屋款＝「交屋」。

## 5. 欄位與資料來源（`src/utils/contractPrint/fields.js`）

| 群組 | 欄位 | 來源 |
|---|---|---|
| 基本 | 戶別、買方、棟別、樓層、門牌 | 戶別資料 |
| 土地（每筆） | 縣市、鄉鎮市區、段、小段、地號、面積、權利範圍 | 土地標的清冊（段小段拆成段／小段；權利範圍＝「分母分之分子」或「全部」） |
| 土地 | 全部土地面積 | 建案設定 |
| 建物 | 建號、登記主建物／附屬建物面積、共有部分持分 | 戶別新欄位 |
| 建物 | 門牌縣市／鄉鎮市區／街路／段巷弄／號樓 | 門牌拆解 |
| 建物 | 共用部分建號、共用部分面積 | 建案設定 |
| 建物 | 共用部分持分（車位） | 建案設定的車位持分 × 成交車位數 |
| 車位（每個） | 種類、樓層、型式、權狀、編號、尺寸長／寬（公尺）、面積㎡／坪、單一車位價款 | 合約製作的成交車位；屬性以 `salesParkings` 為準 |
| 車位 | 個數 | 成交車位數 |
| 價款 | 土地、建物、車位、總價款 | 合約製作的價款計算（`priceModel.fullContext`：`landPrice`、`houseAmount`／`housePrice`、`parking`、`total`），萬→元 |
| 付款 | 定金、簽約款、備證款、完稅款、銀行貸款、交屋款 | 合約製作的期款拆分（`splitModel.rows`），萬→元 |

格式：原樣、數字、千分位、國字（單一位數，逐格金額，前面不足補「零」）、國字大寫、國字金額（元整）。逐格金額有放不下的位數時標示「位數不足」。

小數位數：數字、千分位、國字大寫、國字小寫可選 0～0.0000（8 選 0.00 → 8.00／捌點零零），四捨五入。沒指定時數字沿用欄位預設、國字大寫照原值、國字小寫只取整數。

清單欄位（土地、車位）一戶可有多筆：
- 插入欄位時在「土地」「車位」下選第幾筆，選項數依本戶筆數（可按＋再加，至少到 6）；選「全部」一次由上往下各放一格。
- 已插入的物件可改第幾筆；多選同一種清單的不同欄位（含勾選框）可一起改。
- 本戶筆數比範本用到的少：多的格子留白，不算缺資料。比範本用到的多：右側提示「車位有 2 筆，範本只放到第 1 筆」。

## 6. 範本建立

- 新增範本：名稱＋空白合約 PDF，以縮圖勾選要用的頁（預設全選，Shift 可選一段）；沒選的頁不放進範本，頁碼從 1 重算；可選填本機試做版的範本檔（`template.json`）直接沿用版面。
- 未選範本檔時，建立後自動偵測全部頁（`detect.js`）：
  - 金額格：「元」往回找仟佰拾萬單位字前的空白（可跨行），依同行文字對欄位名稱／別名猜欄位。
  - 勾選框：每個 □ 產生 V，依後面文字對選項欄位猜顯示條件。
  - 猜不到的標「待設定」。
- 工具列可對本頁再偵測；新增自訂欄位後再偵測，待設定的格子會補上欄位。
- 頁面（工具列「頁面」，`ContractPrintPages.vue`）：
  - 插入：PDF 選頁、空白頁（同鄰頁尺寸）、本建案其他範本的頁（連同欄位）；也可複製本範本的頁（連同欄位）。從 PDF 插入的頁會自動偵測。
  - 拖曳排序；欄位跟著頁走。
  - 點縮圖放大看整頁（`ContractPrintPageViewer.vue`）：可翻頁、縮放（雙擊、⌘／Ctrl＋滾輪、＋－鍵），並直接往前移／往後移、複製、刪除／還原；看過的頁會成為插入位置。新增範本與插入頁面挑頁時，縮圖上的放大鏡也開同一個畫面，可在裡面選取。
  - 刪除／還原：存在 `removedPages`。刪除的頁不顯示、不輸出、不計入待設定與缺資料，頁上的物件保留，還原後回來。至少保留一頁。
  - 只有刪除／還原時 PDF 不變；有插入或換順序時由 `pages.js` 重組 PDF，上傳新檔並在同一個交易更新 `pdfPath`、`pages`、`objects`、`removedPages`，成功後才刪舊檔。重組後復原紀錄重新開始。
  - 存檔時比對 `pdfPath`：頁面已被別人改過時不寫入，提示重新開啟，避免欄位存到錯的頁。

## 7. 字型、底色與輸出

- 內建繁體字型（`webFonts.js`）：標楷體、思源宋體（明體）、思源黑體，後兩種含粗體。字型檔在 `public/fonts`，依 unicode-range 分片，只下載用到的字；輸出 PDF 時轉成向量外框，不靠本機字型。
- 底色：文字寬 × 約一個字高；同一頁的底色都畫在文字下面。沒有值或條件不成立時文字與底色都不輸出。
- 「欄位」工具可連續插入；點到已插入的物件就切回「選取」，右側顯示該物件的屬性。
- 車位尺寸由車位資料的「車位尺寸」（公分，如 550*250）拆成長、寬，與合約製作共用 `parseParkingSize`。

前端 pdf-lib 疊字（`pdfExport.js`）：其他字型在本機有字型檔（Chrome 本機字型授權或載入字型檔）時內嵌子集字型，否則以 600dpi 圖片輸出。檔名「範本名稱-戶別.pdf」。

## 8. 檔案

- 新增：`src/utils/contractPrint/*`、`src/components/contractPrint/*`、本文件
- 修改：`src/views/SalesControlSystem.vue`（功能入口）、`src/components/contractDoc/ContractDocDialog.vue`（入口、`dataOnly`）、`src/api.js`（合約套印 API）、`src/constants/householdColumns.js`、`src/views/SalesControlSystem.vue`（匯入轉型）、`src/views/ParkingControl.vue`（車位權狀、依標頭匯入）、`functions/utils/householdUploadRow.js`（數字欄位）
- 套件：`pdf-lib`、`@pdf-lib/fontkit`

## 9. 部署

1. Firestore Console 新增 §2 兩個 collection 規則。
2. 前端發版。
3. Cloud Functions（`uploadHouseholds`）可隨下次部署更新；前端解析已先轉好型別，未部署也能正確匯入。
