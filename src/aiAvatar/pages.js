// AI 分身：頁面代號 → 路由。代號與參數名稱必須和後端 functions/aiAvatar/domains/<領域>/index.js 的 pages 一致。
// 各領域在 src/aiAvatar/pages/<領域>.js 匯出 { 頁面代號: ({ projectId, params }) => 路由位置 }
const modules = import.meta.glob('./pages/*.js', { eager: true });
const PAGES = Object.assign({}, ...Object.values(modules).map(m => m.default));

export function resolvePage({ pageId, projectId, params = {} }) {
  const build = PAGES[pageId];
  return build ? build({ projectId, params }) : null;
}
export const PAGE_IDS = Object.keys(PAGES);
