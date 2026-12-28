// 知識庫：操作說明（knowledge/*.md）、公司知識（aiAvatarKnowledge，超管維護）、建案文件
// 以中文雙字詞比對排序，不建向量索引；文件需要時才搜尋與讀取。

const fs = require('fs');
const path = require('path');

const HELP_DIR = path.join(__dirname, '..', 'knowledge');
const CUSTOM = 'aiAvatarKnowledge';
const MAX_SECTIONS = 5;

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

function score(queryTerms, title, body) {
  const t = String(title || '').toLowerCase();
  const b = String(body || '').toLowerCase();
  let s = 0;
  for (const q of queryTerms) {
    if (t.includes(q)) s += 4;
    if (b.includes(q)) s += 1;
  }
  return s;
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

function rank(list, query, max) {
  const q = terms(query);
  return list.map(x => ({ x, s: score(q, `${x.title} ${x.heading || ''}`, x.body) })).filter(r => r.s > 0).sort((a, b) => b.s - a.s).slice(0, max).map(r => r.x);
}

function searchHelp(ctx, query) {
  const hits = rank(loadHelp(), query, MAX_SECTIONS);
  if (!hits.length) return { sections: [], note: '說明中沒有相關內容，請直接告訴使用者目前沒有這項說明' };
  return { sections: hits.map(h => ({ 分類: h.heading, 標題: h.title, 內容: h.body.slice(0, 3000) })) };
}

async function searchCustom(ctx, query, projectArg) {
  const projectId = projectArg || ctx.projectId || null;
  if (projectId && !ctx.access.projects.has(projectId)) return { error: '使用者沒有這個建案的權限' };
  const snap = await ctx.db.collection(CUSTOM).where('enabled', '==', true).get();
  const list = snap.docs.map(d => d.data()).filter(k => {
    const projects = Array.isArray(k.projectIds) ? k.projectIds : [];
    const roles = Array.isArray(k.roles) ? k.roles : [];
    return (!projects.length || (projectId && projects.includes(projectId))) && (!roles.length || ctx.access.hasRole(roles));
  }).map(k => ({ title: k.title || '', heading: k.category || '', body: k.content || '' }));
  const hits = rank(list, query, MAX_SECTIONS);
  return hits.length ? { entries: hits.map(h => ({ 分類: h.heading, 標題: h.title, 內容: h.body.slice(0, 4000) })) } : { entries: [], note: '公司資料中沒有相關內容' };
}

// 建案文件的來源與讀取在 documents.js
const searchDocuments = (ctx, query, project) => require('./documents').search(ctx, query, project);
const readDocument = (ctx, id) => require('./documents').read(ctx, id);

module.exports = { CUSTOM, terms, rank, loadHelp, searchHelp, searchCustom, searchDocuments, readDocument };
