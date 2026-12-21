// 既有報價單補編號（一次性）：訂閱各輪與專案服務的報價單，還沒有編號的依報價日期補上 Q-年月-流水號。
// 規格：docs/SPEC_SubscriptionPipeline.md §4.1
//
// 規則：
//   - 年月取報價日期；同月依報價日期、輪次建立時間、文件 ID 排序。
//   - 從 subscriptionSettings/quoteCounter 的目前流水號往後接，已有編號的不動。
//
// 用法：
//   node scripts/backfillQuoteNumbers.mjs
//       只讀不寫，列出會補上的編號。
//   node scripts/backfillQuoteNumbers.mjs --apply --backup=/路徑/backup.json
//       寫入。寫入前把每筆文件原本的 cycles 與流水號存到 --backup。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase/app';
import {
  collection, doc, getDoc, getDocs, getFirestore, setDoc, updateDoc,
} from 'firebase/firestore';

const USAGE = '用法：node scripts/backfillQuoteNumbers.mjs [--apply --backup=備份路徑]';
const COLLECTIONS = ['subscriptions', 'serviceProjects'];

export function parseArgs(argv) {
  const options = { apply: false, backup: '' };
  for (const arg of argv) {
    if (arg === '--apply') options.apply = true;
    else if (arg.startsWith('--backup=')) options.backup = arg.slice('--backup='.length);
    else return { error: `不認得的參數：${arg}` };
  }
  if (options.apply && !options.backup) return { error: '--apply 必須搭配 --backup=備份路徑' };
  return options;
}

const monthOf = (date) => (/^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date.slice(0, 7).replace('-', '') : '');
const formatNo = (month, seq) => `Q-${month}-${String(seq).padStart(3, '0')}`;

// records: [{ coll, id, data }]；counter: { YYYYMM: 目前流水號 }
// 回傳 { assignments, skipped, counter(補完後), updates: Map(coll/id -> cycles) }
export function planBackfill(records, counter = {}) {
  const pending = [];
  const skipped = [];
  const used = { ...counter };
  // 已有編號的也要算進流水號，避免計數器落後時撞號
  records.forEach(({ data }) => (data.cycles || []).forEach((c) => {
    const m = /^Q-(\d{6})-(\d+)$/.exec(c.quote?.no || '');
    if (m) used[m[1]] = Math.max(used[m[1]] || 0, Number(m[2]));
  }));

  records.forEach(({ coll, id, data }) => (data.cycles || []).forEach((c, index) => {
    if (!c.quote || c.quote.no) return;
    const label = coll === 'serviceProjects'
      ? `${data.serviceName || ''}（專案服務）`
      : `${data.projectName || ''} · ${[].concat(data.systemFunction || []).join('、')} · 第${c.no || index + 1}輪`;
    const month = monthOf(c.quote.date);
    const entry = { coll, id, index, date: c.quote.date || '', createdAt: c.createdAt || '', label, billTo: c.quote.billTo?.name || '' };
    if (month) pending.push({ ...entry, month });
    else skipped.push({ ...entry, reason: '報價日期空白或格式不符' });
  }));

  pending.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id) || a.index - b.index);

  const updates = new Map();
  const byKey = new Map(records.map(r => [`${r.coll}/${r.id}`, r]));
  const assignments = pending.map((p) => {
    used[p.month] = (used[p.month] || 0) + 1;
    const no = formatNo(p.month, used[p.month]);
    const key = `${p.coll}/${p.id}`;
    if (!updates.has(key)) updates.set(key, JSON.parse(JSON.stringify(byKey.get(key).data.cycles)));
    updates.get(key)[p.index].quote.no = no;
    return { ...p, no };
  });
  return { assignments, skipped, counter: used, updates };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.error) {
    console.error(options.error);
    console.error(USAGE);
    process.exit(1);
  }

  const app = initializeApp({ apiKey: 'AIzaSyBdE26vC0UAprsdTgBcmYrVuO67ZbccMTA', projectId: 'apps-script-api-443402' });
  const db = getFirestore(app, 'anxi-app');

  const records = [];
  for (const coll of COLLECTIONS) {
    const snapshot = await getDocs(collection(db, coll));
    snapshot.forEach(item => records.push({ coll, id: item.id, data: item.data() }));
  }
  const counterRef = doc(db, 'subscriptionSettings', 'quoteCounter');
  const counterSnap = await getDoc(counterRef);
  const counterBefore = (counterSnap.exists() && counterSnap.data().months) || {};

  const plan = planBackfill(records, counterBefore);
  console.log(options.apply ? '模式：apply' : '模式：dry-run（未寫入）');
  console.log(`報價單：${records.reduce((n, r) => n + (r.data.cycles || []).filter(c => c.quote).length, 0)} 張，待補編號 ${plan.assignments.length} 張，略過 ${plan.skipped.length} 張`);
  plan.assignments.forEach(a => console.log(`  ${a.no}  ${a.date}  ${a.label}`));
  plan.skipped.forEach(s => console.log(`  略過：${s.label}（${s.reason}）`));
  console.log('補完後各月流水號：', plan.counter);

  if (options.apply && plan.assignments.length) {
    const byKey = new Map(records.map(r => [`${r.coll}/${r.id}`, r]));
    const backup = {
      generatedAt: new Date().toISOString(),
      counterBefore,
      documents: [...plan.updates.keys()].map(key => ({ path: key, cycles: byKey.get(key).data.cycles })),
    };
    mkdirSync(dirname(resolve(options.backup)), { recursive: true });
    writeFileSync(options.backup, `${JSON.stringify(backup, null, 2)}\n`);
    console.log(`備份：${options.backup}`);

    for (const [key, cycles] of plan.updates) {
      const [coll, id] = key.split('/');
      await updateDoc(doc(db, coll, id), { cycles });
    }
    await setDoc(counterRef, { months: plan.counter }, { merge: true });
    console.log(`已寫入 ${plan.updates.size} 筆文件。`);
  }
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error('補編號失敗：', error.message);
    process.exit(1);
  });
}
