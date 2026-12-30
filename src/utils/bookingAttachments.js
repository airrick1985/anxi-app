// 預約頁附件：建案共用附件庫（attachmentLibrary）＋各預約項目要顯示的檔案（pageSettingsByItem.<項目>.intro）
// 狀態 state = { library: [{ name, url, path }], shown: { 項目名稱: [path] } }，shown 就是客戶實際看得到的檔案。

export const ATTACHMENT_ACCEPT = 'image/*,.pdf';

const files = value => (Array.isArray(value) ? value : []).filter(file => file?.path);

/** 由建案資料整理出附件狀態；判讀方式與客戶預約頁（BookingPage 的 currentAttachments）相同 */
export function attachmentState(project) {
  const library = files(project?.attachmentLibrary).map(file => ({ ...file }));
  const known = new Set(library.map(file => file.path));
  const usesLibrary = library.length > 0;
  const shown = {};
  for (const [title, page] of Object.entries(project?.pageSettingsByItem || {})) {
    const intro = page?.intro || {};
    let paths = intro.selectedAttachmentPaths;
    if (!usesLibrary || !Array.isArray(paths)) {
      // 舊資料：附件存在各項目自己的 intro.attachments，併入附件庫
      const legacy = files(intro.attachments);
      paths = legacy.map(file => file.path);
      for (const file of legacy) {
        if (known.has(file.path)) continue;
        known.add(file.path);
        library.push({ ...file });
      }
    }
    shown[title] = intro.showAttachments ? [...paths] : [];
  }
  return tidy({ library, shown });
}

/** 顯示順序與附件庫一致，並去掉附件庫沒有的檔案 */
function tidy({ library, shown }) {
  return { library, shown: Object.fromEntries(Object.entries(shown).map(([title, paths]) => [title, library.map(file => file.path).filter(path => paths.includes(path))])) };
}

export const introFields = paths => ({ selectedAttachmentPaths: [...(paths || [])], showAttachments: !!paths?.length, attachments: [] });

/** 套用到畫面上的設定（直接修改），其他還沒儲存的頁面文字不受影響 */
export function applyAttachmentState(settings, state) {
  settings.attachmentLibrary = state.library.map(file => ({ ...file }));
  for (const [title, page] of Object.entries(settings.pageSettingsByItem || {})) {
    if (page?.intro) Object.assign(page.intro, introFields(state.shown[title]));
  }
}

// ---- 變更：都回傳新的狀態 ----
const NOT_FOUND = '附件已被刪除，請重新整理';
const mustHave = (state, path) => { if (!state.library.some(file => file.path === path)) throw new Error(NOT_FOUND); };

export const addFiles = (state, added) => ({ ...state, library: [...state.library, ...added] });

export function setShown(state, title, path, on) {
  if (on) mustHave(state, path);
  const paths = (state.shown[title] || []).filter(p => p !== path);
  return tidy({ library: state.library, shown: { ...state.shown, [title]: on ? [...paths, path] : paths } });
}

/** 換掉檔案或名稱：位置與各項目的勾選不變 */
export function replaceFile(state, path, next) {
  mustHave(state, path);
  return {
    library: state.library.map(file => (file.path === path ? { ...file, ...next } : file)),
    shown: Object.fromEntries(Object.entries(state.shown).map(([title, paths]) => [title, paths.map(p => (p === path ? next.path || path : p))])),
  };
}

export const removeFile = (state, path) => tidy({ library: state.library.filter(file => file.path !== path), shown: state.shown });

// ---- 檔名 ----
export function splitName(name) {
  const match = /^(.+)(\.[A-Za-z0-9]{1,5})$/.exec(String(name || ''));
  return match ? { base: match[1], ext: match[2] } : { base: String(name || ''), ext: '' };
}

/** 檢查新檔名，沒問題回傳空字串 */
export function nameError(library, name, path = '') {
  if (!splitName(name).base.trim()) return '請輸入檔名';
  if (/[\\/]/.test(name)) return '檔名不可有 / 或 \\';
  return library.some(file => file.name === name && file.path !== path) ? '已有同名的附件' : '';
}

/** 同名時加上 (2)、(3)… */
export function uniqueName(names, name) {
  const { base, ext } = splitName(name);
  let next = name;
  for (let n = 2; names.includes(next); n += 1) next = `${base} (${n})${ext}`;
  return next;
}
