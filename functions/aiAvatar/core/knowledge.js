// 知識庫：操作說明（knowledge/*.md）、公司知識（aiAvatarKnowledge，超管維護）、建案文件
// 以中文雙字詞比對＋稀有詞加權排序，不建向量索引；文件需要時才搜尋與讀取。

const fs = require('fs');
const path = require('path');
const { seal, open } = require('./vault');

const HELP_DIR = path.join(__dirname, '..', 'knowledge');
const CUSTOM = 'aiAvatarKnowledge'; // 標題、分類、內容加密存放（vault.js）
const MAX_SECTIONS = 5;
const CHUNK = 1500;

/** 英數以詞、中文以相鄰兩字為單位 */
function terms(text) {
  const s = String(text || '').toLowerCase();
  const out = new Set(s.match(/[a-z0-9]{2,}/g) || []);
  for (const run of s.match(/[\u4e00-\u9fff]+/g) || []) {
    if (run.length === 1) out.add(run);
    for (let i = 0; i < run.length - 1; i++) out.add(run.slice(i, i + 2));
  }
  return [...out];
}

let helpSections = null;
/** 每個 ## 小節是一個搜尋單位；檔案第一行 # 為領域名稱 */
function loadHelp() {
  if (helpSections) return helpSections;
  helpSections = [];
  for (const file of fs.existsSync(HELP_DIR) ? fs.readdirSync(HELP_DIR).filter(f => f.endsWith('.md')).sort() : []) {
    const text = fs.readFileSync(path.join(HELP_DIR, file), 'utf8');
    const domain = file.replace(/\.md$/, '');
    const heading = (/^#\s+(.+)$/m.exec(text) || [])[1] || domain;
    for (const part of text.split(/^##\s+/m).slice(1)) {
      const nl = part.indexOf('\n');
      helpSections.push({ domain, heading, title: (nl < 0 ? part : part.slice(0, nl)).trim(), body: nl < 0 ? '' : part.slice(nl + 1).trim() });
    }
  }
  return helpSections;
}

// 問句用語：先從查詢中拿掉，避免「怎麼」「如何」這類詞左右排序
const FILLERS = /如何|怎麼樣|怎麼|怎樣|請問|哪裡|哪邊|在哪|什麼|為何|為什麼|是否|是不是|有沒有|能不能|可不可以|可以|我要|我想|要在|一下|幫我|告訴我|的話|嗎|呢/g;
// 幾乎每個主題都有的詞：只在其他詞之外稍微加分
const GENERIC = new Set(['設定', '管理', '查詢', '功能', '系統', '頁面', '使用', '資料', '操作', '修改', '新增', '問題', '方式']);

function queryTerms(query) {
  const all = terms(String(query || '').replace(FILLERS, ' ')).filter(t => t.length > 1 || /[\u4e00-\u9fff]/.test(t));
  return all.length ? all : terms(query);
}

/**
 * 依詞的稀有程度（IDF）加權，標題命中權重高；只命中常見詞的內容不列。
 */
function rank(list, query, max) {
  const q = queryTerms(query);
  if (!q.length || !list.length) return [];
  const docs = list.map(x => ({ x, title: `${x.title || ''} ${x.heading || ''}`.toLowerCase(), own: String(x.title || '').toLowerCase(), body: String(x.body || '').toLowerCase() }));
  const weight = new Map(q.map(t => {
    const df = docs.filter(d => d.title.includes(t) || d.body.includes(t)).length;
    return [t, Math.log(1 + docs.length / (1 + df)) * (GENERIC.has(t) ? 0.2 : 1)];
  }));
  const specific = q.filter(t => !GENERIC.has(t));
  const phrase = String(query || '').replace(FILLERS, '').replace(/\s+/g, '').toLowerCase();
  return docs.map(d => {
    let s = 0;
    let hit = 0;
    for (const t of q) {
      const inTitle = d.title.includes(t);
      let tf = 0;
      for (let i = d.body.indexOf(t); i >= 0 && tf < 4; i = d.body.indexOf(t, i + t.length)) tf++;
      if (!inTitle && !tf) continue;
      if (!GENERIC.has(t)) hit++;
      s += weight.get(t) * ((d.own.includes(t) ? 4 : inTitle ? 1.5 : 0) + (tf ? 1 + (tf - 1) * 0.3 : 0));
    }
    if (specific.length) s *= hit ? 0.5 + hit / specific.length : 0;
    if (s && phrase.length > 2 && (d.own.includes(phrase) || d.body.includes(phrase))) s *= 1.5;
    return { x: d.x, s };
  }).filter(r => r.s > 0).sort((a, b) => b.s - a.s).slice(0, max).map(r => r.x);
}

function searchHelp(ctx, query) {
  const hits = rank(loadHelp(), query, MAX_SECTIONS);
  if (!hits.length) return { sections: [], note: '說明中沒有相關內容，請直接告訴使用者目前沒有這項說明' };
  return { sections: hits.map(h => ({ 分類: h.heading, 標題: h.title, 內容: h.body.slice(0, 3000) })) };
}

/** 長文依段落切塊，才搜得到、也讀得到後段內容 */
function chunks(text) {
  const out = [''];
  for (const para of String(text || '').split(/\n/)) {
    for (let i = 0; i === 0 || i < para.length; i += CHUNK) {
      const piece = para.slice(i, i + CHUNK);
      if (out[out.length - 1] && out[out.length - 1].length + piece.length > CHUNK) out.push('');
      out[out.length - 1] += `${piece}\n`;
    }
  }
  return out.map(c => c.trim()).filter(Boolean);
}

/** 公司知識的搜尋：依建案與角色限制後排序；後台的搜尋測試用同一套 */
function rankKnowledge(entries, query, { projectId = null, hasRole }) {
  const list = entries.filter(k => {
    const projects = Array.isArray(k.projectIds) ? k.projectIds : [];
    const roles = Array.isArray(k.roles) ? k.roles : [];
    return k.enabled !== false && (!projects.length || (projectId && projects.includes(projectId))) && (!roles.length || hasRole(roles));
  }).flatMap(k => {
    const parts = chunks(k.content);
    return (parts.length ? parts : ['']).map(body => ({ title: k.title || '', heading: k.category || '', body }));
  });
  return rank(list, query, MAX_SECTIONS);
}

/** 公司知識文件 → 解密後的內容；解不開的略過 */
async function openEntries(docs) {
  const list = await Promise.all(docs.map(async d => { const body = await open(d.ref.path, d.data().bodyEnc); return body && { id: d.id, ...d.data(), ...body }; }));
  return list.filter(Boolean);
}
const sealEntry = (ref, { title, category, content }) => seal(ref.path, { title, category, content });

async function searchCustom(ctx, query, projectArg) {
  const projectId = projectArg || ctx.projectId || null;
  if (projectId && !ctx.access.projects.has(projectId)) return { error: '使用者沒有這個建案的權限' };
  const snap = await ctx.db.collection(CUSTOM).where('enabled', '==', true).get();
  const hits = rankKnowledge(await openEntries(snap.docs), query, { projectId, hasRole: ctx.access.hasRole });
  return hits.length ? { entries: hits.map(h => ({ 分類: h.heading, 標題: h.title, 內容: h.body })) } : { entries: [], note: '公司資料中沒有相關內容' };
}

// 建案文件的來源與讀取在 documents.js
const searchDocuments = (ctx, query, project) => require('./documents').search(ctx, query, project);
const readDocument = (ctx, id, options) => require('./documents').read(ctx, id, options);

module.exports = { CUSTOM, openEntries, sealEntry, terms, queryTerms, rank, rankKnowledge, chunks, loadHelp, searchHelp, searchCustom, searchDocuments, readDocument };
