// 合約套印：頁面的挑選、插入、排序。把頁面清單重組成一份新的 PDF，欄位物件跟著所在的頁走。
import { PDFDocument } from 'pdf-lib'

const uid = () => Math.random().toString(36).slice(2, 10)

/** 複製物件到另一頁：編號與群組都換新，避免和原本那一頁的物件連動 */
export function cloneToPage(objects, page) {
  const groups = new Map()
  return objects.map((o) => {
    const copy = { ...JSON.parse(JSON.stringify(o)), id: uid(), page }
    if (o.group) {
      if (!groups.has(o.group)) groups.set(o.group, uid())
      copy.group = groups.get(o.group)
    }
    return copy
  })
}

/**
 * 頁面清單 → 新 PDF 的位元組。
 * @param {Array} entries  依新順序排列：{ src, n } 取自 sources[src] 的第 n 頁；{ blank: { w, h } } 空白頁
 * @param {Record<string, Uint8Array>} sources
 */
export async function composePdf(entries, sources) {
  const out = await PDFDocument.create()
  const copied = new Map() // entry → PDFPage
  for (const key of new Set(entries.filter((e) => !e.blank).map((e) => e.src))) {
    const src = await PDFDocument.load(sources[key], { ignoreEncryption: true })
    if (src.isEncrypted) throw Object.assign(new Error('PDF 有保護'), { code: 'pdf-encrypted' })
    const own = entries.filter((e) => !e.blank && e.src === key)
    // 同一份來源一次複製，共用的字型與圖片只會放一份
    const pages = await out.copyPages(src, own.map((e) => e.n - 1))
    own.forEach((e, i) => copied.set(e, pages[i]))
  }
  for (const e of entries) {
    if (e.blank) out.addPage([e.blank.w, e.blank.h])
    else out.addPage(copied.get(e))
  }
  return out.save()
}

/**
 * 頁面清單 → 範本物件的新頁碼。
 * entries：origin＝原範本的第幾頁（物件搬過去）；objects＝這一頁自帶的物件（複製的頁、其他範本的頁）；
 * removed＝已刪除；detect＝新插入、要自動偵測。
 */
export function remapObjects(entries, objects) {
  const out = []
  entries.forEach((e, i) => {
    const page = i + 1
    if (e.origin) for (const o of objects) if (o.page === e.origin) out.push({ ...o, page })
    if (e.objects?.length) out.push(...cloneToPage(e.objects, page))
  })
  const pagesOf = (key) => entries.map((e, i) => (e[key] ? i + 1 : 0)).filter(Boolean)
  return { objects: out, removedPages: pagesOf('removed'), detectPages: pagesOf('detect') }
}

/** 頁面的順序或組成有沒有變（只標記刪除／還原不算，PDF 不用重組） */
export const structureChanged = (entries, total) => entries.length !== total || entries.some((e, i) => e.origin !== i + 1)

/** 顯示給使用者的錯誤 */
export const pageErrorText = (e, fallback) =>
  e?.code === 'pdf-encrypted' ? '這份 PDF 有保護，請另存成沒有保護的 PDF' : e?.code === 'template-changed' ? '範本頁面已被其他人更新，請重新開啟' : fallback
