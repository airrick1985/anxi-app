# 陶朱隱園數位模型：功能模組開發說明

分工契約在 `docs/local/taozhu-model/SPEC.md`。這裡是 `app` 的介面，改了程式要一起改這份。

| 資料夾 | 內容 |
|---|---|
| `core/` | 繪製、相機、日照、戶別查詢、燈控、狀態。功能模組不需要直接匯入 |
| `ui/` | 外框。`dom.js` 有 `h`、`icon`、`button`、`slider`、`choice` 可用；圖示在 `icons.js`；色碼與尺寸在 `tokens.css` |
| `features/` | 一個功能一個檔，樣式放同名 `.css` 並在該檔 `import` |
| `taozhu/` | 模型與資料 |
| `settings.js` | 展場可調的設定，見「展場」 |
| `main.js` | 依網址開三種頁面之一：大樓（`viewer.js`）、遙控器（`?remote=…`）、手機上的 AR（`?ar=1`）。後兩種不載入 three.js 與模型 |

## 規則

- 只能匯入 `three`、`three/addons/loaders/GLTFLoader.js`、`three/addons/libs/meshopt_decoder.module.js`，以及 `import QRCode from 'qrcode'`。匯入其他套件或 addon 會讓 5173 重新打包相依套件，並重新整理使用者開著的分頁。需要的片段請抄進自己的檔案。
- 功能之間不互相匯入，只透過 `app`（狀態、事件、燈號）。
- 隨需繪製：畫面有變才呼叫 `app.draw()`，連續動作用 `app.animate()`。不要自己開 `requestAnimationFrame` 迴圈。
- 每格都會執行的程式（`frame` 事件、`animate`）不要配置新物件。
- 標籤簡短，不放說明文字。觸控目標至少 44 px，用 `--hit`。文字不可截斷。
- 存檔後頁面會自己重新整理（只有這一頁）。

## 新增功能

`features/index.js` 已列好全部 id，直接改寫自己的檔案即可。

```js
import { button, choice, h } from '../ui/dom.js';

export default {
    id: 'status',
    install(app) {
        const { lamp, state, ui } = app;
        const colors = { available: app.rgba('--scene-available'), sold: app.rgba('--scene-sold') };
        const sold = ({ unitId, floor }) => (floor + (unitId === 'A' ? 0 : 1)) % 3 === 0;

        // 進網址：?status=1
        state.define('status', { initial: false });
        const pick = choice([[true, '開'], [false, '關']], (on) => state.set('status', on), { label: '燈控' });
        const panel = ui.panel({ id: 'status', title: '銷售', content: [pick.el] });
        ui.dock.add({ id: 'status', group: 'sales', label: '銷售', order: 1, panel });

        // watch 會立刻執行一次，所以從連結開啟時也會亮燈
        state.watch('status', (on) => {
            pick.set(on);
            if (!on) {
                lamp.clear({ fade: 300 });
                ui.legend.clear('status');
                return;
            }
            lamp.fill((place) => (sold(place) ? colors.sold : colors.available), { fade: 300 });
            ui.legend.set('status', [
                { color: 'var(--scene-available)', label: '可售' },
                { color: 'var(--scene-sold)', label: '已售', shape: 'square' },
            ]);
        });
    },
};
```

- `install` 執行時模型已載入，第一格尚未畫出。需要等畫面就緒用 `app.on('ready', …)`，就緒之後才訂閱也會收到。
- 每個功能分開載入：某一檔載入失敗或 `install` 丟出錯誤，只會停用該功能，並在主控台列出原因。
- 載入自己的資料：`app.loadJson('plants.json').then((data) => { … })`，檔案不存在時得到 `null`。

## 座標與命名

- +X 東、+Y 上、−Z 北，單位公尺，原點是核心筒中心、1F 完成面。
- 方位角 `az`：0 北、90 東、180 南、270 西。
- `twist`：俯視逆時針為正，等於 three 的 `rotation.y`。局部 `[x, z]` 轉世界：`x·cos + z·sin`、`−x·sin + z·cos`。請用 `units.toWorld`，不要自己算。
- 樓層編號 `n`：地上 1、2…，地下 −1、−2…，屋頂是 `meta.floors` 裡 `kind: 'roof'` 那一筆的 `n`。
- 節點：`Floor_01`…、`Podium`、`Core`、`Structure_*`、`Roof`、`Basement_B1`…、`Site`。`Structure_*` 與 `Basement_*` 預設隱藏。
- 街道低於 1F 完成面時由 `meta.ground` 給高程（例如 −1.2）。地面高度用 `context.heightAt(x, z)`，不要假設是 0。

`meta.json` 的選填欄位：

| 欄位 | 說明 |
|---|---|
| `model` | 有 `"tower.glb"` 才載入，否則畫替代量體 |
| `placeholder` | 標示這份是替代資料 |
| `slab` | 樓板厚度，預設 0.35 |
| `floors[].label` | 樓層顯示名 |
| `ground` | 街道高程，預設 0。周邊與素色地面放在這個高度 |
| `siteOutline` | 基地輪廓 `[[x, z], …]`，世界座標。地形、道路、素色地面在輪廓內不畫，由 `Site` 節點補滿 |

材質名稱決定自動加上的效果：

| 名稱 | 反射天空 | 夜間亮窗 | 戶燈（只限 `Floor_*` 用到的材質） |
|---|---|---|---|
| 含 `facade_glass` | 有 | 有（只限 `Floor_*` 用到的材質） | 完整 |
| 其他含 `glass`，如 `balustrade_glass`、`core_glass`、`pv_glass` | 有 | 無 | 淡染 |
| 含 `water` | 有 | 無 | 淡染 |
| 其餘 | 無 | 無 | 淡染 |

透明的玻璃不投影。同一材質若也用在別的節點，效果會一起出現。

## app

| 成員 | 說明 |
|---|---|
| `meta` | `meta.json` 的內容 |
| `scene` `camera` `renderer` `canvas` | three 物件 |
| `stage.size` | `{ width, height }`，CSS 像素 |
| `stage.fullRatio` `stage.scale` | 靜止時每個 CSS 像素畫幾個像素；目前縮小的比例，見「效能」 |
| `draw()` | 要求畫一格 |
| `animate(fn)` | 每格呼叫 `fn(dt 秒, now 毫秒)` 並繪製，直到回傳 `false`。回傳停止函式 |
| `refreshShadows()` | 投影的東西動了或藏了之後呼叫，會重算陰影並繪製 |
| `capture(type = 'image/png', quality)` | `Promise<Blob>`，只有場景，右下角附圖資來源 |
| `pick(clientX, clientY, root = 模型)` | 見「點選」 |
| `on(name, fn)` | 訂閱事件，回傳取消函式 |
| `emit(name, data)` | 發出事件，自訂名稱請加功能 id，例如 `tour:step` |
| `shortcut(code, fn)` | 鍵盤，`code` 同 `KeyboardEvent.code`。後註冊的先執行，回傳 `false` 交給下一個。已使用：H、P、Escape、方向鍵、`Equal`、`Minus` |
| `asset(name)` | `taozhu/` 內檔案的網址，沒有則 `null` |
| `loadJson(name)` | `Promise`，沒有該檔則 `null`。同一檔只下載一次，每次拿到的是新的一份 |
| `color(name)` | `T.Color`，吃 `'--scene-glass'` 或任何 CSS 色 |
| `rgba(name, amount = 1)` | 燈號用的 `[r, g, b, amount]` |
| `token(name)` | CSS 變數的文字值 |
| `ready` | `Promise<app>`，給測試用：`await window.__tower.ready` |
| `complete` | `Promise`，植栽也畫好、載入畫面可以收起的時候 |

下面沒列出的成員（`view.setInset`、`sky.update`、`ui.layout` 等）供核心使用，功能不要呼叫。

## 事件

| 名稱 | 資料 | 時機 |
|---|---|---|
| `ready` | | 第一格畫好 |
| `frame` | | 每次繪製前 |
| `resize` | `{ width, height }` | 畫面尺寸改變 |
| `pixels` | 每個 CSS 像素畫幾個像素 | 移動中降低或恢復解析度。以像素為單位的線寬、點大小在這裡重算；不要在這裡移動相機 |
| `lost` `restored` | | 顯示卡中斷；已恢復並畫好 |
| `restore` | | 恢復後第一格之前。自己畫在 `WebGLRenderTarget` 裡的內容已經消失，在這裡標記重畫；一般的貼圖與幾何會自動重傳 |
| `camera` | | 環景相機移動中 |
| `orbit` | `boolean` | 環景相機交出（`false`）或收回（`true`） |
| `light` | 同 `light.current` | 日期、時間、天氣改變 |
| `state` | `{ key, value, old }` | 任一狀態改變 |
| `state:<key>` | 新值 | 該狀態改變 |
| `floor` | `{ floor, lift, visible }` | 樓層升降或顯示改變；植栽等附屬物要跟著動 |
| `mode` | `modes.current` | 模式或工具開始、結束 |
| `panel` | id 或 `null` | 面板開關 |
| `ui` | `boolean` | 介面顯示或隱藏 |
| `tap` | `{ event, hit }` | 點一下（模式有 `tap` 時不發） |
| `doubletap` | `{ event, hit }` | 點兩下，環景時相機會靠近 |
| `hover` | `{ event, hit }` | 滑鼠移動，每格最多一次。有人訂閱才會計算 |

`hit` 是 `pick()` 的結果，沒點到建築為 `null`。

## 戶別 `app.units`

| 成員 | 說明 |
|---|---|
| `list` `floors` | `meta.units`；`meta.floors` 由低到高排序 |
| `slab` | 樓板厚度。一層的範圍是 `y − slab` 到 `y + h − slab` |
| `floor(n)` `unit(id)` | 該筆資料，沒有為 `undefined` |
| `has(unitId, n)` | 該層有沒有這一戶 |
| `at(point)` | 世界座標 → `{ floor, unitId }`，各自可能為 `null` |
| `floorAt(y)` `unitAt(x, z, n)` | 同上，拆開查 |
| `toWorld([x, z], n, above = 0, out)` | 樓層局部座標 → 世界 `Vector3`，`above` 是完成面以上公尺 |
| `outline(unitId, n, above = 0)` | 戶別輪廓，世界 `Vector3[]` |
| `center(unitId, n)` | 該戶中心，半層高 |
| `outward(unitId, n)` | 由核心朝外的水平單位向量 |
| `bearing(unitId, n)` | 朝向方位角，已含旋轉 |
| `facing(unitId, n)` | 朝向文字，如「東南」 |
| `floorLabel(n)` | `21F`、`B1`、`RF` |
| `indexOfFloor` `indexOfUnit` | `Map`，對應著色器裡的 `towerFloor`、`towerUnit` |
| `patchMaterial(material, key, { declare, diffuse, emissive, uniforms })` | 在受光材質插入 GLSL，見下 |

樓層升起時（`model.setLift`）以上查詢都跟著動。`units.setLift` 由模型呼叫，功能不要用。

`patchMaterial` 的 `diffuse`、`emissive` 是 GLSL 敘述，可改 `diffuseColor.rgb`、`totalEmissiveRadiance`，可讀 `int towerFloor`（`units.floors` 的索引，−1 為無）、`int towerUnit`（`units.list` 的索引，−1 為無）、`vec2 towerPlan`（未旋轉的局部公尺）、`vec3 vTower`（世界座標）。支援 `InstancedMesh`。

## 戶燈 `app.lamp`

不增加網格與繪製批次，整棟一次更新。

| 成員 | 說明 |
|---|---|
| `set(unitId, n, value, { fade = 0 })` | 單戶 |
| `fill(({ unitId, floor }) => value, { fade = 0 })` | 全棟，逐戶詢問 |
| `clear({ fade = 0 })` | 全關 |
| `get(unitId, n)` | 目前設定的 `[r, g, b, amount, glow]` |
| `patchMaterial(material, { tint = 1, glow = 1 })` | 讓自己的材質也吃戶燈。模型只有窗玻璃吃，顏色不會染到樓板與上下層 |

`value` 是 `[r, g, b, amount, glow = 1]` 或 `null`。顏色 0–1（同 CSS），`amount` 0–1 為染色程度，`glow` 0–2 為發光，0 只染色。`fade` 毫秒。淡化不符合條件的戶：`app.rgba('--scene-dimmed', 0.18).concat(0)`。

`fill`、`clear` 會蓋掉別人設的燈。同時只該有一個功能在用，關閉自己時再清除。`setLevel` 由日照呼叫，功能不要用。

## 模型 `app.model`

| 成員 | 說明 |
|---|---|
| `root` | 模型根節點 |
| `parts` | `Map`，節點名 → `Object3D` |
| `materials` | `Map`，材質名 → 材質 |
| `node(name)` `floor(n)` | 節點，沒有為 `null` |
| `partOf(object)` | 物件所屬節點名 |
| `floorOf(name)` | 節點名 → 樓層編號 |
| `setLift(n, metres)` | 樓層升降，戶燈與點選一起動 |
| `setVisible(n, boolean)` | 樓層顯示。地下層預設隱藏 |
| `floorState(n)` | `{ floor, lift, visible }` |

改樓層一律用 `setLift`、`setVisible`，不要直接改節點，其他功能才收得到 `floor` 事件。`Core`、`Site`、`Structure_*` 等節點直接改 `visible` 後呼叫 `refreshShadows()`。

## 周邊 `app.context`

| 成員 | 說明 |
|---|---|
| `visible` `setVisible(boolean)` | 城市與地形。關閉時換成素色地面 |
| `heightAt(x, z)` | 地面的世界高程，已含 `meta.ground`。基地內回傳的是原地形，不是 `Site` 的表面 |
| `landmarks` | `[{ id, kind, position: [x, y, z], height }]`，`position` 是底部 |
| `attribution` | 圖資來源文字，外框已顯示 |
| `group` `materials` `ground` | 周邊群組（缺資料為 `null`）、材質、素色地面 |

- 顯示任一地下層時，地形、道路與素色地面會自動隱藏；`Site` 要由功能自己處理。
- 環景時，擋在相機與建築之間的街廓會自動降低，屋頂上的量體跟著一起下去。相機交出後（`view.release()`）恢復全高，窗外視野與步行看到的是真實城市。陰影永遠依全高計算。
- `pick()` 不含周邊。
- 市區、地形、道路切成小塊繪製（`core/cull.js`），鏡頭外的不送顯示卡。`City` 等原本的網格仍有完整幾何，但移到圖層 31 不直接繪製，塊是它的子物件、共用材質。

## 日照 `app.light`

| 成員 | 說明 |
|---|---|
| `set({ date, minute, cover, haze })` | `date` 為 `'YYYY-MM-DD'`，`minute` 為 0–1439（超出會繞回），`cover` 雲量與 `haze` 霧 0–1。全部選填 |
| `date` `minute` | 目前日期與分鐘，基地當地時間 |
| `weather` | `{ cover, haze }`，唯讀 |
| `current` | `{ east, north, up, elevation, azimuth, day, dusk, night, evening }`。`day + dusk + night = 1`；`evening` 是入夜開燈程度 0–1 |
| `daylight(date)` | `{ rise, noon, set }` 分鐘，永晝永夜時 `rise`、`set` 為 `null` |
| `sunAt(date, minute, out)` | `{ direction, elevation, azimuth }`，不影響畫面，算日照時數用 |
| `now()` | 基地現在的 `{ date, minute }` |
| `clock(minute)` | `'16:30'` |
| `sun` `ambient` | three 光源，每次更新都會重設 |
| `uniforms.towerEvening` | 給材質用的入夜程度 |

## 天空 `app.sky`

| 成員 | 說明 |
|---|---|
| `haze(material)` | 遠處融入天色。起點與終點全場相同，在 `core/theme.js` 的 `hours.hazeFrom`、`hours.hazeTo` |
| `reflect(material, amount = 1)` | 玻璃反射天空 |
| `uniforms` `glsl` | 自寫著色器時可共用，內有 `skyRadiance(方向, 模糊)` |

`app.extendMaterial(material, key, (shader) => { … })` 與 `app.restoreMaterial(material, key)`：多個功能可同時改同一材質。不要直接設 `onBeforeCompile`，會蓋掉反射、霧與戶燈。

## 相機 `app.view`

姿態寫法：`{ position, target, fov }`，或 `{ target, az, el, dist, fov }`，沒給的維持原樣。角度為度，距離為公尺。

| 成員 | 說明 |
|---|---|
| `flyTo(pose, { duration, keep = true })` | `Promise<boolean>`，到達為 `true`，被手勢或另一次飛行打斷為 `false`。`keep: false` 不寫入網址 |
| `go(id, options)` | 飛到 `meta.views` 的視角，回傳同上 |
| `pose()` | 目前的 `{ position, target, fov }` |
| `heading()` | `{ pose, cam }`：沒有人插手時相機最後停下的姿態，以及那時狀態 `cam` 的值。飛行途中要記住「原本的畫面」請用這個，不要用 `pose()` |
| `azimuth` `elevation` `distance` | 目前角度與距離 |
| `flying` `active` | 是否飛行中；環景相機是否掌控畫面 |
| `rotate(daz, del)` `zoom(factor)` `pan(dx, dy)` `focus(point)` | 同手勢 |
| `limits` `resetLimits()` | `minDist maxDist minEl maxEl minY low high radius`，看地下層時可放寬 `low`、`minY` |
| `release()` | 交出相機，之後自己設定 `app.camera` 並 `draw()` |
| `resume({ fly = false })` | 收回，`fly: true` 從目前位置飛回 |
| `setLens(fov)` | 覆寫視角，`null` 還原 |
| `presets` | `meta.views` |
| `frame(points, pose, { snug = 0.9, steady, wide })` | 不移動相機，回傳讓全部 `points`（`{ x, y, z }`）剛好落在沒被蓋住的範圍內的姿態，方向與視角沿用 `pose`。結果可直接給 `flyTo` |
| `room` | 目前沒被介面蓋住的範圍 `{ width, height, fit }`：寬高為像素，`fit` 是相機為此退後的倍數 |

面板、底部工具列、橫條與導覽字幕佔去的範圍會自動避開，手機上還有頂部，不必自己位移。`setInset` 由外框呼叫。

`meta.views` 中看得到整棟的視角只決定方向與視角大小，遠近與高低會依沒被蓋住的範圍重算，塔身與基地才會在任何螢幕上都站滿。近景視角照寫的數字。

飛到某一戶：

```js
app.view.flyTo({ target: app.units.center('A', 12), az: app.units.bearing('A', 12), el: 6, dist: 46, fov: 32 });
```

## 點選 `app.pick`

回傳 `null` 或 `{ point, normal, distance, object, node, floor, unitId }`。`node` 如 `'Floor_07'`，`floor`、`unitId` 不適用時為 `null`。不想被點到的物件設 `userData.noPick = true`。第三個參數可指定只對某個物件檢測。

## 模式 `app.modes`

模式接管整個場景，同時只有一個，開新的會先結束前一個。工具疊在現有畫面上，同時也只有一個；定義時加 `over: ['floors']` 就是工具，列出能一起使用的模式。純面板的功能（日照、四季、天氣、銷售、分享、攝影）不需要模式，和什麼都能一起用。

| 目前 | 開量測 | 量測中再開 |
|---|---|---|
| 一般環景 | 一起用 | |
| 分層（拉開、單層、地下） | 一起用 | 一起用 |
| 透視、陽台視野、室內、公設、動線、停車平面、日照時數、自由 | 結束原本的，回到大樓再量 | 量測結束 |

量測能和分層一起用，是因為樓層只是升降：線跟著樓層走，數字是大樓組合起來時的真實尺寸。其他模式不是換了建築的樣子，就是換了相機。

點擊與手勢先給工具。Esc 先結束工具，再結束模式。橫條同時一條：按 `分層`、`量測` 切換，其中一個結束後另一個的橫條會回來。

```js
app.modes.define('measure', {
    enter(options) {},
    exit() {},              // 一定會被呼叫，負責還原畫面
    tap(hit, event) {},     // 選填，取代 tap 事件
    controls: { down, move, up, wheel, key },   // 選填，取代環景手勢；key 回傳 true 表示已處理
});
app.modes.enter('measure', options);   // exit(id)、toggle(id)
app.modes.current;           // 模式的 id；沒有模式時是工具的 id；都沒有為 null
app.modes.tool;              // 工具的 id 或 null
app.modes.isOn('measure');   // 模式或工具是否開著。工具要用這個判斷自己，不要用 current
```

`body[data-mode='floors']`、`body[data-tool='measure']` 可用於樣式。自行掌控相機的完整例子見 `features/free.js`。

## 狀態與網址 `app.state`

| 成員 | 說明 |
|---|---|
| `define(key, { initial = null, url = key, parse, format, always = false })` | 登記並回傳起始值（連結有帶就用連結的）。`url: false` 不進網址。數字、布林、字串、物件不必給 `parse`、`format` |
| `get(key)` `set(key, value)` | 值相同（`Object.is`）不觸發，陣列與物件請給新的。鍵不存在時 `get` 為 `undefined` |
| `watch(key, fn, { now = true })` | 立刻執行一次，之後每次改變執行。回傳取消函式 |
| `url()` | 還原目前畫面的完整網址，供分享 |
| `snapshot()` `apply(object)` | 全部狀態的讀出與套用，供遙控 |

- 要能分享或遙控的東西都要放進狀態，改畫面的程式寫在 `watch` 裡，不要寫在按鈕裡。
- 核心已用：`date`、`time`（分鐘，網址為 `HH:MM`）、`view`、`cam`（`[x, y, z, az, el, dist, fov]`）。
- 縮時為狀態 `lapse`（布林，不進網址）。
- `define` 請寫在 `install` 裡同步執行，不要等資料載入後才登記。
- 別組的鍵可在登記前就 `watch` 或 `set`：登記時會以起始值通知 `watch`，先 `set` 的值優先於連結與 `initial`。`get` 則要等 `ready` 之後。
- `ready` 之後 `set` 一個沒人登記的鍵只會在主控台警告，不會丟出錯誤。
- 從網址讀回時依 `initial` 的型別轉換，`null` 視為字串。可能是數字也可能是空字串的鍵（如 `level`）要自備 `parse`，否則讀回的是文字。
- 網址參數 `dpr`、`tourSpeed` 保留給測試；`kiosk`、`attract` 見「展場」，`remote`、`relay` 見「遙控器」。

## 介面 `app.ui`

| 成員 | 說明 |
|---|---|
| `dock.add({ id, group, label, icon = id, order, panel, onclick, soon })` | 底部按鈕，`group` 為 `scene`、`sales`、`building`、`show`。`soon: true` 只提示即將推出。回傳 `{ el, setActive(boolean), setDisabled(boolean) }` |
| `panel({ id, title, content, onopen, onclose })` | 側面板，手機為底部。同時一個。回傳 `{ id, el, body, open(), close(), toggle(), link(key), setTitle(...), isOpen }` |
| `bar({ id, label, content, onopen, onclose })` | 工具列上方的橫條，同時一個。回傳同上，無 `body`、`setTitle` |
| `legend.set(id, items)` `legend.clear(id)` | 圖例，同時一組。項目 `{ color, label, shape: 'circle'｜'diamond'｜'square', count, onclick, active }` |
| `toast(text, { icon = 'check', duration = 2400 })` | 短訊息 |
| `label(content, position, { class, onclick, align = 'center' })` | 跟著場景位置的標籤，`align: 'start'` 放在點的右側，`'above'` 放在上方，間距用樣式的 `margin`。回傳 `{ el, position, visible, remove() }`。改位置後呼叫 `draw()` |
| `toggle()` `hidden` | 隱藏介面（H） |
| `openPanel` | 開著的面板 id 或 `null` |
| `reserve(id, { left, right, bottom })` | 在畫面一側留出幾像素給自己的東西（例如一排標籤、導覽字幕），大樓會讓開。結束時給 `null`。`reserved('right')` 為目前留出的寬度。`bottom` 與工具列取較高的一個，不相加，這時不算橫條 |
| `host` `header` `end` | 掛載點：頁面、左上卡片（日照使用）、右下角（指北針使用） |
| `views` | 視角橫條 |

- `dock.add` 給了 `panel`，按鈕會自動開關面板並保持亮起。橫條用 `bar.link(key)`。
- 加在 `ui.host` 的浮層請加 `overlay` 類別，隱藏介面時才會一起消失。
- 共用類別：`card`、`dark`、`key`、`primary`、`choice`、`range`、`line`、`name`、`value`、`facts`、`tag`。
- 按 Esc 依序關閉：隱藏狀態、模式、面板、橫條。

`ui/dom.js`：

```js
h('div', { class: 'line', onclick }, '文字', node)      // null、false 的屬性與子項會略過
button('重設', onclick, { icon: 'reset', class: 'key', title, pressed: 'false' })
slider({ min, max, step, value, label, oninput })       // → { el, set(value) }
choice([['a', '甲'], ['b', '乙']], onselect, { label }) // → { el, set(value), keys }
```

## 展場

展場的螢幕開 `tower.html?kiosk=1`，其他人開 `tower.html`。設定都在 `settings.js` 開頭：

| 名稱 | 預設 | 說明 |
|---|---|---|
| `attractAfter` | 3 分鐘 | 沒有人碰多久後自動播放導覽，0 為不播放。輕觸即結束，並回到剛開啟時的畫面，前一位訪客選的東西不會留下 |
| `pointerAfter` | 4 秒 | 滑鼠不動多久後隱藏，所有畫面都適用 |
| `retryAfter` | 15 秒 | 載入失敗或畫面中斷後，隔多久自動重試 |
| `relayAddress` | 空 | 平板與電視之間的中繼，見「遙控器」 |
| `remotePage` | 空 | 平板開啟遙控器的網址，空的為電視自己的網址 |

- 只有 `kiosk=1` 才有：自動播放、螢幕不休眠（瀏覽器支援時）、自動重試、載入後先取得全部檔案，之後拔掉網路也能用。`?attract=5` 可在任何螢幕指定分鐘數。
- 所有畫面都不會因手勢捲動、縮放、選字或跳出右鍵選單。
- 載入畫面在模型、城市、植栽都就緒後收起。植栽等超過 8 秒就先開始。
- 顯示卡中斷時顯示「正在恢復畫面」，恢復後回到原來的狀態；12 秒沒有恢復則出現「重試」。
- 頁面只向自己的網域要檔案，沒有外部字型、圖示或解碼器。

## 效能

上限：4K 每格 8 ms、60 萬三角面、150 個繪製批次。4K 的時間主要花在像素著色，不是三角面。

- 陰影（`core/shadow.js`）：每個像素先取 5 點，不一致才補滿 17 點；背光面不取。
- 視野外不畫（`core/cull.js`）：除了 three 的包圍球再比對包圍盒。大樓、市區、地形已套用；自己的大型網格可設 `userData.boxed = true`，前提是著色器不會把頂點移出原來的包圍盒。
- 近處植栽分兩次畫：先只寫深度，再替看得見的像素上色。每種近處造形因此占兩個繪製批次，鳥瞰全部植栽 3 個、花園 7 個。
- 解析度（`core/quality.js`）：連續移動時每格超過 20.5 ms，就把解析度降到 82%、66% 或 50%，停下 0.16 秒後補畫一格完整的。降低解析度沒有幫助時（螢幕本身慢、處理器忙）會恢復並停止嘗試一陣子。網址有 `dpr` 時不調整。依畫面大小決定的內容請用 `stage.size.height * stage.fullRatio`，不要用 `canvas.height`，否則會跟著跳動。
- `extendMaterial` 的 `key` 決定共用哪個著色器：程式不同，`key` 就要不同。

## 檢查

```sh
# 截圖、每格耗時、三角面、繪製批次、主控台錯誤；有錯誤時結束碼為 1
node docs/local/taozhu-model/qa/check.mjs --query "view=front&time=18:30" --out dusk
node docs/local/taozhu-model/qa/check.mjs --size 3840x2160
node docs/local/taozhu-model/qa/check.mjs --size 390x844 --dpr 3 --touch \
    --eval "app => document.querySelector('[data-feature=solar]').click()" --out phone-panel

# 核心互動：手勢、點選、連結還原、模式、縮時、觸控尺寸
node docs/local/taozhu-model/qa/interact.mjs

# 載入、網路、量測搭配分層、飛行途中開陽台、降解析度、顯示卡中斷、無 WebGL、展場
node docs/local/taozhu-model/qa/core3-check.mjs [網址] [項目,項目]

# 各視角的顯示卡時間、三角面、批次。可給多個網址，在同一次執行內輪流量
node docs/local/taozhu-model/qa/core3-perf.mjs --views home,garden before=http://… after=http://…

# 快轉連續播放導覽，看記憶體、圖形、頁面元素有沒有越積越多
node docs/local/taozhu-model/qa/core3-soak.mjs [網址] [分鐘]
```

截圖存在 `docs/local/taozhu-model/qa/`。檢查中的頁面不會因為別人存檔而重新整理；自己寫的測試腳本可匯入同資料夾的 `steady.mjs` 取得同樣效果。瀏覽器主控台可用 `__tower` 操作同一個 `app`。

## 銷售資料 `app.sales`

由 `status` 安裝時掛上，請在 `ready` 之後使用。資料全部自編，同一戶每次開啟都相同。

| 成員 | 說明 |
|---|---|
| `list()` `get(unitId, floor)` | 全部（樓層由低到高）；單戶，沒有為 `null` |
| `set(unitId, floor, patch)` | 改一戶，立即顯示。日照時數由此填入：`set('A', 18, { sunHours: 5.6 })` |
| `subscribe(fn)` | `fn([{ key, record, old }])`，回傳取消函式。`old` 是改變前的整筆 |
| `showPrice` | 網址有 `price=1` 才為 `true`，否則不可顯示 `price` |

每筆 `{ unitId, floor, status, ping, layout, facing, price, sunHours? }`，`price` 單位為萬元。

- 換成正式資料庫：依 `features/sales/source.js` 開頭的 `start(onChange)`、`save(unitId, floor, patch)` 另寫一個來源，在 `status.js` 換掉 `localSource`，其他檔案不用改。
- `status` 的值：`''` 關、`'status'` 全亮，或條件字串 `s:available.reserved,f:10-21,d:e.se,p:290-305`（狀態、樓層、朝向、坪數，可只寫其中幾項）。
- `live`（布林，網址 `live=1`）：即時連動展示，每幾秒有一戶改變狀態；開啟時戶別卡多一個「成交」。
- `outlook`、`route`、`amenity` 有值時，銷售燈、符號與選取框自動讓開，結束後恢復。其他功能要整棟點燈時，請先把 `status` 設為 `''`。
- `tour` 為 `true` 時不開戶別卡、不移動相機，鏡頭由導覽決定。
- 事件：`sales:hover`（`'18A'` 或 `null`）、`sales:pulse`（`{ key, times }`，讓一戶閃亮）。
- `meta.json` 選填 `shareBase`：QR 與複製連結使用的網址，例如 `"https://example.com/tower.html"`。沒有時用目前網址，本機的 `localhost` 手機打不開。

## 日照時數 `sunhours`

入口在日照面板的「日照時數」。`features/sunhours.js` 管開關與卡片，`features/sun/` 為計算（`study.js`）、塗色（`paint.js`）、標籤與圖例。

- 計算：日出到日落每 5 分鐘，從太陽方向畫一張深度圖，比對 40 戶玻璃前每公尺一點、樓板上 1.2 m 的測點。大樓本身、市區與地形（`context.group` 的 `City`、`City landmark`、`Terrain`）都會遮；玻璃欄杆透光，植栽與雲不計。
- `hours`：至少十分之一玻璃曬到太陽的時間（畫面上的數字）。`mean`：全部玻璃的平均（卡片的「玻璃平均」）。門檻是 `study.js` 的 `share`。
- 每個日期算一次後留著。結果寫進 `app.sales` 的 `sunHours`，換到沒算過的日期就清掉，戶別卡顯示「未計算」。
- 開啟時固定為晴天 10:00、燈與即時連動關閉，原值存在狀態 `sunBefore`（不進網址），結束時放回。期間從別處改了時間、天氣或銷售狀態，地圖就結束並保留新值。
- 換了模型或市區資料後請重跑 `qa/sunpark-truth.mjs`：用另寫的光線追蹤與太陽公式核對。

## 停車平面 `parking`

入口有三個：公設「停車」的「看車位」、分層地下層與「車行」動線的「車位」。`features/parking.js` 管模式，`features/parking/` 為資料、平面底圖與車位。

- 狀態 `parking`：車位（`B3-012`）、樓層（`B3`）、`on`（第一層）或空字串。`parkingOnly`：篩選，如 `available.ev`。`parkingBefore`（不進網址）：從哪裡進來。
- 車位位置讀 `taozhu/parking.json`，坡道讀 `routes.json` 的 `drive`，牆柱取自模型的 `Basement_B*`。銷售狀態是 `parking/data.js` 依編號產生的示意資料；要接正式資料改 `statusOf`。
- 平面畫在相機圖層 5，期間主相機只看這一層，大樓各組的顯示狀態都不動。
- 關閉或 Esc 回到進來的地方（公設、分層的同一層、動線）；按下方其他功能則先回到整棟大樓。

```sh
# 兩項功能的操作、還原、版面，四種尺寸
node docs/local/taozhu-model/qa/sunpark.mjs
```

## 城市與光線

顏色與強度全部在 `core/theme.js`，依據 `docs/local/taozhu-model/art/direction2/STYLE2.md`：

| 名稱 | 內容 |
|---|---|
| `hours` | 天空、霧、日光、環境光、曝光，以及板緣（`fill`）與植栽（`leaves`）從天空得到的補光。每項給 `day`、`dusk`、`night` 三個值，其間自動混合；`after` 是日落後黃昏的顏色 |
| `cityHours` | 城市各部位在畫面上的顏色：牆面向光與背光、屋頂、道路、公園、樹 |
| `cityLook` | 窗帶深淺（`band` 從空中看、`bandHome` 從大樓看、`bandNear` 近看）、陰影上限、夜間亮窗比例、燈光顏色 |

大樓材質的色調、粗糙度、透明度與反射在 `core/materials.js` 的 `finishes`，由 `core/finish.js` 套用（含樓板底面最低亮度與夜間板緣燈光）。

- 城市不受場景燈光影響，顏色由 `core/cityscape.js` 直接算出，窗、亮窗、街燈都沒有貼圖。日夜、陰影、霧會自己跟著 `light` 走。
- 霧只有一種，從基地起算，範圍是 `hours.hazeFrom`、`hours.hazeTo`。
- 地標外形：`meta.json` 的 `landmarks`，`"plain"`（預設，同高同佔地的普通量體）或 `"detailed"`。開發時可用網址 `?landmarks=detailed` 比較，`app.context.landmarkStyle` 為目前的值。
- `app.context.materials`：`{ city, terrain, cover, trees }`，自寫著色器，保留 `<colorspace_fragment>` 與 `<dithering_fragment>` 供其他功能插入。

```sh
# 陽台六個視野與鳥瞰，白天、黃昏、夜間；有錯誤時結束碼為 1
node docs/local/taozhu-model/qa/city3.mjs --size 3840x2160
```

## 室內 `interior`

入口有兩個：戶別卡與陽台視野上方的「室內」。`features/interior.js` 管狀態與進出，`features/interior/` 與三個資料檔在第一次開啟時才下載（`settings.kiosk` 開啟時，畫面就緒後先下載）。全部的幾何即時產生，40 戶共用同一份，B 戶轉 180 度。

- 狀態 `interior`：空字串、`plan`（平面）、`doll`（鳥瞰）、`walk`（漫遊）。`indoors`：看的不是目前選取的戶別時才有值，如 `18B`。`layout`、`finish`：格局與建材的 id，空字串是第一個。四個都進網址。
- `app.interior`（開過之後才有）：`place`（樓層與戶）、`view`、`me`（站的位置）、`plan`、`busy` 等，供測試與其他功能讀取。
- 進入時，上下三層以外的樓層不畫，這一戶的窗框與玻璃換成室內自己的；離開後相機、樓層、光線與網址恢復原狀。
- 陽台視野與室內互相切換時走過去，不經過外面。

換建案或換格局要改的檔案，都在 `taozhu/interior/`：

| 檔案 | 內容 | 怎麼改 |
|---|---|---|
| `shell.json` | 一戶的外框：玻璃線、核心半徑、柱、陽台、欄杆下緣與花台內緣、斜柱範圍、室內與陽台面積 | 不要手改。由 `docs/local/taozhu-model/build/interior/shell.py` 從 `tower.glb` 與 `meta.json` 產生，換模型後重跑 |
| `layouts.json` | `common` 是兩種格局相同的部分，`variants` 是各自的部分。每份有 `rooms`、`walls`、`items`、`curtains` | 座標是 A 戶未旋轉的樓層局部 `[x, z]`，公尺 |
| `finishes.json` | `surfaces` 是各部位的粗糙度與反射，`schemes` 是每一種建材的顏色 | 多一筆 `schemes` 就多一個按鈕 |

- `rooms`：`area` 是一或多個矩形 `[x1, z1, x2, z2]`，會被外框裁切，坪數由裁切後的形狀算出；全部房間要剛好鋪滿戶內。`spot` 是 `[站的 x, z, 看的 x, z, 俯仰]`。
- `walls`：`openings` 的 `at` 是離牆起點的距離，`kind` 為 `open`（無門）、`pocket`（推入牆內）、`slide`（玻璃拉門），沒寫是一般門。
- `items`：`kind` 對應 `features/interior/furniture.js` 的 `kinds`，走動時的障礙物也由它提供。新增家具種類在那裡加一筆。
- 面積卡的「公設」是 `app.sales` 的坪數減去室內與陽台，三項相加等於戶別卡上的坪數。

```sh
# 六戶進出與還原、穿牆、手勢、陽台銜接、連結、四種尺寸；有錯誤時結束碼為 1
node docs/local/taozhu-model/qa/interior.mjs
node docs/local/taozhu-model/qa/interior.mjs walls links   # 只跑其中幾項
node docs/local/taozhu-model/qa/interior.mjs shots         # 36 張截圖
```

## 遙控器 `remote`

工具列「遙控」顯示這台電視的條碼，平板掃描後開啟同一頁的 `?remote=<代碼>`。`features/remote.js` 是電視上的面板，其餘在 `features/remote/`：

| 檔案 | 內容 |
|---|---|
| `protocol.js` | 訊息格式、版本、時間、同步哪些狀態 |
| `host.js` `commands.js` `catalog.js` | 電視端：送出變動、執行指令、給平板的清單 |
| `link.js` `page.js` `pages.js` `keys.js` `calendar.js` | 平板端：連線、版面、各頁、按鍵 |
| `room.js` | 電視的代碼。關掉再開仍是同一個，同一台電腦開兩個視窗各有自己的 |
| `transports/` | 傳輸方式 |

訊息是 `{ v, room, from, to?, type }` 加上各自的欄位：

| 方向 | `type` | 內容 |
|---|---|---|
| 平板 → 電視 | `hello` | 要全部狀態與清單 |
| | `ping { id }` | 每 2 秒一次 |
| | `do { id, … }` | `set: { 狀態: 值 }`、`open: 功能`、`close: 功能`、`hold: 按鍵` 加 `down`、`pick: [清單, 第幾個]`、`reset: true` 其中之一 |
| | `bye` | 離開 |
| 電視 → 平板 | `state { n, state, now, full?, catalog? }` | 只含有變的，每秒最多 8 次；回覆 `hello` 時為全部。`n` 逐次加一，平板發現跳號就重新 `hello` |
| | `ack { id, n }` | 回覆 `ping` 與 `do` |
| | `bye` | 電視關閉或換了條碼 |

- 畫面以電視為準。平板只送指令，顯示的是電視回報的狀態，所以在電視上點的也會出現在平板上。3 秒沒有回覆顯示離線，恢復後取回全部狀態，離線時按的不會補送。
- 只有 `commands.js` 的 `rules` 列出的狀態與值會執行，其餘丟棄。新功能要能遙控：狀態加進 `protocol.js` 的 `mirrored` 與 `rules`，按鈕加在 `pages.js`。
- `now` 是不在狀態裡的內容（目前功能、是否自動播放中、日出日落、各清單目前選的、有沒有旁白），由 `host.js` 組成。
- 沒有平板連線時不比對、不送出，也不多畫一格。
- 遙控的操作等於有人碰電視：發出 `remote:touch`，自動播放的倒數重來，播放中則結束並回到起始畫面。
- 能看到「遙控」條碼的人都能配對，可同時多台。「更換條碼」讓所有已配對的平板失效。

傳輸方式是一個函式 `open({ room, onmessage, onopen, onclose })`，回傳 `{ send(物件), close() }`，斷線重連由它自己負責。改用雲端即時資料庫時，在 `transports/` 加一個檔案，並在選擇傳輸的地方（`transports/index.js`）換上。

| 檔案 | 適用 | 開啟方式 |
|---|---|---|
| `local.js` | 同一台電腦、同一個瀏覽器的視窗 | 不必設定 |
| `relay.js` | 同一個區域網路的裝置，經過一台筆電 | `settings.js` 的 `relayAddress`，或網址 `?relay=ws://192.168.1.20:8787`。`?relay=0` 為關閉 |

`https` 的頁面不能連 `ws://`。條碼的網址依序為 `remotePage`、頁面自己的網址；頁面開在 `localhost` 時改用中繼的位址，沒有中繼則用 `meta.shareBase`。展場最簡單的做法是由筆電同時提供頁面與中繼：

```sh
npx vite build --config docs/local/taozhu-model/build/remote/vite.config.mjs
node docs/local/taozhu-model/build/remote/relay.mjs 8787 docs/local/taozhu-model/build/remote/page
# 會印出電視要開的網址：筆電直接接電視用 localhost 那一個，另一台電腦用有 IP 的那一個
```

## 擴增實境 `ar`

工具列「擺放」顯示條碼（`meta.shareBase` 加 `?ar=1`）。手機開啟後只有一頁：`features/ar/page.js`，依裝置給連結（`ar/device.js`、`ar/offer.js`）。

| 裝置 | 連結 |
|---|---|
| iPhone、iPad 的 Safari 與常見瀏覽器 | `rel="ar"` 連到 `table.usdz`，由快速查看開啟 |
| Android | `intent://arvr.google.com/scene-viewer/…` 連到 `table.glb`，沒有時回到本頁 `#no-ar` |
| LINE 等 App 內建視窗 | 改用手機瀏覽器開啟 |
| 其他 | 顯示不支援，可看互動模型 |

- 桌上的大小是 1:200：高 47 公分、寬 52 公分、深 45 公分。兩種檢視器都能用手勢縮放。
- `taozhu/ar/tower-ar.*` 是實際尺寸，由模型組產生。連結不能指定比例，所以另存 `table.glb`、`table.usdz`。`build/tower/build.sh` 會一併產生這兩個檔案，手機頁的圖要自己重跑：

```sh
blender -b --python-exit-code 1 -P docs/local/taozhu-model/build/ar/table.py   # 兩個檔案
node docs/local/taozhu-model/build/ar/poster.mjs                               # 手機頁的圖
```

## 導覽字幕與旁白

文字在 `taozhu/tour.json` 每一步的 `lines`：一到兩句，`\n` 換行，每行最多 18 字、最多兩行，每秒最多 4 字、每句至少 4 秒。改字後重跑 `node docs/local/taozhu-model/build/remote/voice-script.mjs`，產生錄音稿 `docs/local/taozhu-model/art/voice-script.md`。

- 旁白放 `taozhu/voice/<步驟 id>.mp3`，一步一個檔，不必每步都有。有任何一個檔案時才出現「旁白」開關；檔案在開啟頁面時就全部取得。
- 有旁白的步驟，兩句字幕依字數比例分配旁白的長度（有寫 `at` 的照 `at`），旁白沒說完不換下一步。
- 瀏覽器在有人碰過頁面之前不放聲音。展場電視的 Chrome 加上 `--autoplay-policy=no-user-gesture-required`，或開機後碰一下。
- 狀態：`voice` 旁白開關、`tourAt` 第幾步、`tourPaused` 暫停，後兩者不進網址。`app.hasVoice()` 為有沒有旁白，變成有的時候發出 `tour:voice`。
- `app.startOver({ keep, duration })` 回到剛開啟時的畫面，`keep` 是要留下的狀態。
- 導覽中工具列 3 秒後收起，碰畫面或移動滑鼠時回來。

```sh
# 遙控、中繼、AR、字幕、旁白；不寫項目為全部
node docs/local/taozhu-model/qa/remote.mjs [controls phone line relay attract ar captions voice]
```
