// 內建繁體字型：字型檔在 public/fonts，依 unicode-range 分片，只下載用到的字。
// 每台電腦都有，不靠本機安裝；輸出 PDF 時用同一批檔轉成向量外框。
// 標楷體由 scripts/buildKaiWebFont.py 產生，其他由 scripts/buildTcWebFonts.py 產生。

/** ps：範本存的字型識別；css：樣式表裡的字族名稱；dir：public/fonts 下的目錄 */
export const WEB_FACES = [
  { ps: 'web-TWKai', family: 'web-TWKai', familyLabel: '標楷體', style: 'Regular', css: 'TW-Kai', dir: 'tw-kai' },
  { ps: 'web-NotoSerifTC-Regular', family: 'web-NotoSerifTC', familyLabel: '思源宋體（明體）', style: 'Regular', styleLabel: '一般', css: 'noto-serif-tc-regular', dir: 'noto-serif-tc-regular' },
  { ps: 'web-NotoSerifTC-Bold', family: 'web-NotoSerifTC', familyLabel: '思源宋體（明體）', style: 'Bold', styleLabel: '粗體', css: 'noto-serif-tc-bold', dir: 'noto-serif-tc-bold' },
  { ps: 'web-NotoSansTC-Regular', family: 'web-NotoSansTC', familyLabel: '思源黑體', style: 'Regular', styleLabel: '一般', css: 'noto-sans-tc-regular', dir: 'noto-sans-tc-regular' },
  { ps: 'web-NotoSansTC-Bold', family: 'web-NotoSansTC', familyLabel: '思源黑體', style: 'Bold', styleLabel: '粗體', css: 'noto-sans-tc-bold', dir: 'noto-sans-tc-bold' },
]
const BY_PS = new Map(WEB_FACES.map((f) => [f.ps, f]))
export const webFace = (ps) => BY_PS.get(ps) || null

const cssUrl = (face) => `${import.meta.env.BASE_URL}fonts/${face.dir}/${face.dir}.css`

const sheets = new Map() // dir → Promise
/** 掛上字型樣式表（各字型只掛一次）；失敗時下次呼叫會重試 */
export function ensureWebSheet(ps) {
  const face = webFace(ps)
  if (!sheets.has(face.dir)) {
    sheets.set(
      face.dir,
      new Promise((resolve, reject) => {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = cssUrl(face)
        link.onload = () => resolve()
        link.onerror = () => {
          link.remove()
          sheets.delete(face.dir)
          reject(new Error('字型載入失敗'))
        }
        document.head.appendChild(link)
      }),
    )
  }
  return sheets.get(face.dir)
}

/** 等這段文字用到的分片都下載完成（量測寬度、轉圖片前呼叫） */
export async function loadWebGlyphs(ps, text) {
  await ensureWebSheet(ps)
  if (String(text || '').trim()) await document.fonts.load(`16px "${webFace(ps).css}"`, text)
}

/** 樣式表 → [{ file, ranges: [[起, 迄], …] }] */
export function parseSlices(css) {
  return [...css.matchAll(/url\(([^)]+)\)[^}]*?unicode-range:([^;}]+)/g)].map((m) => ({
    file: m[1].replace(/["']/g, ''),
    ranges: m[2].split(',').map((part) => {
      const [a, b] = part.trim().replace(/^U\+/i, '').split('-')
      return [parseInt(a, 16), parseInt(b || a, 16)]
    }),
  }))
}
/** 這段文字用到哪些分片 */
export function slicesFor(slices, text) {
  const cps = [...new Set(String(text))].map((ch) => ch.codePointAt(0))
  return slices.filter((s) => cps.some((cp) => s.ranges.some(([a, b]) => cp >= a && cp <= b)))
}

const sliceLists = new Map() // dir → Promise<slices>
const sliceBytes = new Map() // url → Promise<Uint8Array>
/** 抓檔並快取；失敗不留快取，下次重試 */
function cached(map, key, load) {
  if (!map.has(key)) {
    const p = load()
    map.set(key, p)
    p.catch(() => map.delete(key))
  }
  return map.get(key)
}
async function fetchOk(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`字型下載失敗（${res.status}）`)
  return res
}

/** 輸出 PDF 用：這段文字需要的字型分片內容 */
export async function webFontParts(ps, text) {
  const face = webFace(ps)
  const url = cssUrl(face)
  const slices = await cached(sliceLists, face.dir, async () => parseSlices(await (await fetchOk(url)).text()))
  const base = url.slice(0, url.lastIndexOf('/') + 1)
  return Promise.all(
    slicesFor(slices, text).map((s) =>
      cached(sliceBytes, base + s.file, async () => new Uint8Array(await (await fetchOk(base + s.file)).arrayBuffer())),
    ),
  )
}
