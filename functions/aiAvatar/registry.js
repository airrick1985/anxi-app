// AI 分身：功能登記中心
//
// 每個領域一個資料夾 domains/<領域>/index.js，匯出：
//   module.exports = { id, label, tools: [...], operations: [...], pages: [...], help: 'sales.md' }
//
// 【查詢工具 tool】只讀，在後端執行
//   name           英文 snake_case，以領域開頭，例如 sales_find_units
//   label          給使用者看的進度文字，例如「查詢戶別」
//   description    給模型看：什麼時候用、會回傳什麼
//   parameters     JSON Schema（不要宣告 projectId／projects，建案由框架處理）
//   requires       權限需求 { systems: [任一即可], roles: [任一即可], login: true, check(access, projectId) }，必須與對應頁面的實際權限一致
//   projectScoped  預設 true：框架自動加入 projects 參數、逐案檢查權限、逐案呼叫 handler 並合併結果
//   handler(ctx, args) → { rows: [{ 中文欄名: 值 }], title?, columns?, note? } 或其他小物件
//     rows 的欄名直接用畫面上的中文名稱；整份回傳不要自己截斷，框架會存成資料集、只給模型看前幾列
//
// 【修改操作 operation】一律先出預覽卡，使用者按確認才執行
//   id             <領域>.<動作>，例如 sales.update_unit；前端執行模組用同一個 id
//   label          預覽卡標題，例如「修改戶別銷控」
//   description    給模型看：什麼時候用、注意事項
//   params         「一筆」的 JSON Schema，每個欄位都要有 title（中文）；批次＝多筆 items
//   requires / projectScoped  同上
//   risk           'normal' | 'high'；high（改權限、停用、刪除、退戶、對客戶發送）要再輸入登入密碼。筆數達批次門檻會自動升為 high
//   irreversible   true：無法復原，預覽卡會標示
//   maxItems       單次筆數上限，預設 200
//   validate(ctx, items) → [{ index, message }]   選填；建立預覽卡前的檢查，錯誤會回給模型修正
//   server         選填 { prepare(ctx, items), execute(ctx, { rows, items }), undo(ctx, undo) }：在後端準備與執行。
//                  沒寫就由前端模組 src/aiAvatar/operations/<領域>.js 執行（沿用頁面的儲存流程）
//
// 【頁面 page】{ id, label, requires, projectScoped, params?: { 名稱: 說明 } }；前端 src/aiAvatar/pages.js 用同一個 id 對應路由

const DOMAIN_IDS = ['sales', 'finance', 'inspection', 'customer', 'admin'];

const NAME = /^[a-z][a-z0-9_]{2,59}$/;
const OP_ID = /^[a-z]+\.[a-z0-9_]+$/;

function load(ids = DOMAIN_IDS) {
  const domains = [];
  for (const id of ids) {
    let mod;
    try { mod = require(`./domains/${id}`); } catch (e) {
      if (e.code === 'MODULE_NOT_FOUND' && e.message.includes(`/domains/${id}'`)) continue;
      throw e;
    }
    domains.push(mod);
  }
  return build(domains);
}

function build(domains) {
  const tools = new Map();
  const operations = new Map();
  const pages = new Map();
  const problems = [];
  for (const d of domains) {
    for (const t of d.tools || []) {
      if (!NAME.test(t.name || '')) problems.push(`工具名稱不合規則：${t.name}`);
      if (tools.has(t.name)) problems.push(`工具重複：${t.name}`);
      if (!t.label || !t.description || !t.requires || typeof t.handler !== 'function') problems.push(`工具 ${t.name} 缺少 label／description／requires／handler`);
      if (t.parameters?.properties?.projectId || t.parameters?.properties?.projects) problems.push(`工具 ${t.name} 不可宣告 projectId／projects`);
      tools.set(t.name, { projectScoped: true, parameters: { type: 'object', properties: {} }, ...t, domain: d.id });
    }
    for (const o of d.operations || []) {
      if (!OP_ID.test(o.id || '')) problems.push(`操作代號不合規則：${o.id}`);
      if (operations.has(o.id)) problems.push(`操作重複：${o.id}`);
      if (!o.label || !o.description || !o.requires || o.params?.type !== 'object') problems.push(`操作 ${o.id} 缺少 label／description／requires／params`);
      for (const [k, p] of Object.entries(o.params?.properties || {})) if (!p.title) problems.push(`操作 ${o.id} 的參數 ${k} 缺少 title`);
      operations.set(o.id, { projectScoped: true, risk: 'normal', irreversible: false, maxItems: 200, ...o, domain: d.id, domainLabel: d.label });
    }
    for (const p of d.pages || []) {
      if (!p.id || !p.label || !p.requires) problems.push(`頁面 ${p.id} 缺少 label／requires`);
      if (pages.has(p.id)) problems.push(`頁面重複：${p.id}`);
      pages.set(p.id, { projectScoped: true, ...p, domain: d.id });
    }
  }
  if (problems.length) throw new Error(`[aiAvatar] 登記錯誤：\n${problems.join('\n')}`);

  // 與建案無關的項目直接判斷；建案項目只要有任一建案可用就列出，執行時再逐案檢查
  const usable = (access, item) => (item.projectScoped ? access.projectsFor(item.requires).length > 0 : access.can(item.requires));

  return {
    domains, tools, operations, pages,
    toolsFor: (access, disabled = []) => [...tools.values()].filter(t => !disabled.includes(t.name) && usable(access, t)),
    operationsFor: (access, disabled = []) => [...operations.values()].filter(o => !disabled.includes(o.id) && usable(access, o)),
    pagesFor: access => [...pages.values()].filter(p => usable(access, p)),
  };
}

let cached = null;
function getRegistry() { if (!cached) cached = load(); return cached; }

module.exports = { DOMAIN_IDS, getRegistry, build, load };
