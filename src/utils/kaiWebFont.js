// 網頁用標楷體（全字庫正楷體 TW-Kai）：字型檔在 public/fonts/tw-kai，依 unicode-range 分片，只下載用到的字。
// 匯出文件的預覽與 PDF 用這套字，Mac、Windows、手機的結果才會一致（不靠各機器安裝的標楷體）。
// 字型檔由 scripts/buildKaiWebFont.py 產生。

export const KAI_FONT_FAMILY = 'TW-Kai';
// 字型尚未載入或缺字時退回系統的標楷體
export const KAI_FONT_STACK = `'${KAI_FONT_FAMILY}','DFKai-SB','BiauKaiTC','BiauKai','標楷體','Kaiti TC',serif`;

const STYLESHEET_ID = 'tw-kai-font';
let stylesheetReady = null;

/** 載入字型樣式表（只載一次）；失敗時下次呼叫會重試 */
export function ensureKaiWebFont() {
  if (stylesheetReady) return stylesheetReady;
  stylesheetReady = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.id = STYLESHEET_ID;
    link.rel = 'stylesheet';
    link.href = `${import.meta.env.BASE_URL}fonts/tw-kai/tw-kai.css`;
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      stylesheetReady = null;
      reject(new Error('標楷體字型載入失敗'));
    };
    document.head.appendChild(link);
  });
  return stylesheetReady;
}

/** 等這段文字用到的字型分片都下載完成（轉成圖片前呼叫，避免截到備援字型） */
export async function loadKaiGlyphs(text) {
  await ensureKaiWebFont();
  const content = String(text || '').trim();
  if (content) await document.fonts.load(`16px '${KAI_FONT_FAMILY}'`, content);
  await document.fonts.ready;
}
