// 修改戶別（後端執行）：沿用銷控 AI 助理的草案驗證（validate）與寫入（execute），
// 這裡負責把草案轉成預覽卡欄位、用使用者改過的最終值重新驗證，以及整份快照的復原。
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { D, CONTROL, salesCaps } = require('./common');
const { EXTRA_FIELDS, extraSchema, extraUpdate } = require('./extraFields');
const { buildProposal } = require('../../../salesAi/validate');
const { applyProposal } = require('../../../salesAi/execute');
const { recordSalesStatusChange } = require('../../../utils/salesStatusLog');
const { buildRemarksSummaryFromNotes } = require('../../../utils/remarkSummary');

const DERIVED = ['price_list_house_total', 'price_floor_house_total'];
const EDITABLE_FIELDS = Object.keys(D.FIELD_DEFS).filter(k => !DERIVED.includes(k));
const ADJUSTMENTS = {
  listPerPing: ['price_list_house_only', 'perPing', '表價每坪加減（萬）'], listDelta: ['price_list_house_only', 'delta', '表價每戶加減（萬）'], listPercent: ['price_list_house_only', 'percent', '表價調整（%）'],
  floorPerPing: ['price_floor_house_only', 'perPing', '底價每坪加減（萬）'], floorDelta: ['price_floor_house_only', 'delta', '底價每戶加減（萬）'], floorPercent: ['price_floor_house_only', 'percent', '底價調整（%）'],
};

function fieldSchema(key) {
  const d = D.FIELD_DEFS[key];
  const base = { title: d.label, nullable: true, ...(d.hint ? { description: d.hint } : {}) };
  if (d.type === 'number') return { ...base, type: 'number' };
  if (d.type === 'bool') return { ...base, type: 'boolean' };
  if (d.type === 'salesperson') return { ...base, type: 'array', items: { type: 'string' } };
  return { ...base, type: 'string' };
}

const params = {
  type: 'object',
  properties: {
    unitId: { type: 'string', title: '戶別' },
    ...Object.fromEntries(EDITABLE_FIELDS.map(k => [k, fieldSchema(k)])),
    ...extraSchema(),
    ...Object.fromEntries(Object.entries(ADJUSTMENTS).map(([k, [, , title]]) => [k, { type: 'number', title }])),
    decimals: { type: 'integer', title: '調價小數位數', minimum: 0, maximum: 2 },
    assignParkings: { type: 'array', title: '配置車位', items: { type: 'object', properties: { spotId: { type: 'string', title: '車位編號' }, price: { type: 'string', title: '成交價', description: '數字（萬）、list＝依表價、floor＝依底價' } }, required: ['spotId'] } },
    releaseParkings: { type: 'array', title: '解除車位', items: { type: 'string' } },
    remark: { type: 'string', title: '新增備註留言' },
    remarkCategory: { type: 'string', title: '留言分類', enum: ['general', 'customer', 'reminder', 'finance', 'contract'] },
  },
  required: ['unitId'],
};

async function loadContext(ctx) {
  const [data, project] = await Promise.all([
    D.loadProjectData(ctx.db, ctx.projectId),
    ctx.db.collection('projects').doc(ctx.projectId).get(),
  ]);
  return { db: ctx.db, projectId: ctx.projectId, projectName: ctx.projectName, project: project.data() || {}, data, caps: salesCaps(), user: { name: ctx.access.name, userKey: ctx.access.userKey } };
}

/** 資料庫值 → 預覽卡的純資料 */
function cardValue(field, value) {
  if (value === undefined || value === null || value === '') return field === 'salesperson' ? [] : null;
  if (field === 'salesperson') return D.normalizeSalespersons(value);
  if (D.DATE_FIELDS.has(field)) return D.toDateStr(value);
  if (field === 'buyerDateOfBirth') return value.year ? `${value.year}/${value.month}/${value.day}` : null;
  if (D.NUMERIC_FIELDS.has(field)) return D.num(value);
  return value;
}

const same = (a, b) => {
  const empty = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  if (empty(a) || empty(b)) return empty(a) && empty(b);
  return typeof a === 'number' || typeof b === 'number' ? Number(a) === Number(b) : JSON.stringify(a) === JSON.stringify(b);
};

function cardType(field, data, project) {
  if (field === 'salesStatus_backend') return { type: 'select', options: [{ title: '可售', value: '' }, ...data.statusNames] };
  if (field === 'salesperson') return { type: 'multiselect', options: data.personnel.map(p => p.name) };
  if (field === 'contractType' && project.contractTypes?.length) return { type: 'select', options: project.contractTypes };
  if (D.DATE_FIELDS.has(field)) return { type: 'date' };
  if (D.NUMERIC_FIELDS.has(field)) return { type: 'number' };
  if (D.BOOL_FIELDS.has(field)) return { type: 'boolean' };
  return { type: field === 'priceRemarks' ? 'textarea' : 'text' };
}

function draftOf(item) {
  const changes = {};
  for (const k of EDITABLE_FIELDS) if (item[k] !== undefined) changes[k] = item[k];
  const adjustments = Object.entries(ADJUSTMENTS)
    .filter(([k]) => item[k] !== undefined)
    .map(([k, [field, mode]]) => ({ field, mode, value: item[k], decimals: item.decimals ?? 0 }));
  return {
    kind: 'changes', unitId: item.unitId, changes, adjustments,
    assignParkings: item.assignParkings || [], releaseParkings: item.releaseParkings || [],
    addRemark: item.remark ? { content: item.remark, category: item.remarkCategory } : null,
  };
}

const findUnit = (data, id) => D.findById(data.units, id, 'unitId').exact;

/** 其他欄位（Excel 上傳欄）：資料庫值 → 卡片值 */
function extraValue(key, value) {
  if (value === undefined || value === null || value === '') return null;
  const { type } = EXTRA_FIELDS[key];
  return type === 'number' ? D.num(value) : type === 'date' ? D.toDateStr(value) : String(value);
}

// 只改「其他欄位」時不需要跑銷控草案驗證
const hasCore = item => EDITABLE_FIELDS.some(k => item[k] !== undefined) || Object.keys(ADJUSTMENTS).some(k => item[k] !== undefined)
  || item.assignParkings?.length || item.releaseParkings?.length || item.remark;
const NONE = { blockers: [], missing: [], warnings: [], actions: [], diff: [] };

async function prepare(ctx, items) {
  const env = await loadContext(ctx);
  const { data, project } = env;
  const warnings = new Set();
  const rows = [];
  for (const item of items) {
    const unit = findUnit(data, item.unitId);
    if (!unit) { rows.push({ key: String(item.unitId), title: String(item.unitId), fields: [], blocked: '查無此戶別或有多個近似戶別' }); continue; }
    const p = hasCore(item) ? await buildProposal(env, draftOf(item), {}) : NONE;
    p.warnings.forEach(w => warnings.add(w));
    const blockers = [...p.blockers];
    const fields = [];
    const add = (key, extra) => {
      if (fields.some(f => f.key === key)) return;
      fields.push({ key, label: D.FIELD_LABELS[key], before: cardValue(key, unit[key]), ...cardType(key, data, project), ...extra });
    };
    const update = p.actions.find(a => a.type === 'unitUpdate');
    const auto = new Set(p.diff.filter(d => d.auto).map(d => d.field));
    for (const [key, value] of Object.entries(update?.changes || {})) {
      if (!D.FIELD_DEFS[key] || same(cardValue(key, unit[key]), cardValue(key, value))) continue;
      const after = cardValue(key, value);
      add(key, { after: key === 'salesStatus_backend' ? after ?? '' : after, ...(auto.has(key) ? { editable: false, label: `${D.FIELD_LABELS[key]}（自動計算）` } : {}) });
    }
    for (const m of p.missing) {
      if (m.field.startsWith('parking_price:')) {
        const spotId = m.field.slice('parking_price:'.length);
        add(`assign:${spotId}`, { label: `配置車位 ${spotId} 成交價`, before: null, after: m.default ?? null, type: 'number', unit: '萬', required: true });
      } else if (m.field === 'salesperson') {
        // 改為成交類狀態且尚無銷售人員：有名單就必選
        add('salesperson', { after: [], required: data.personnel.length > 0 });
      } else if (m.field === 'buyerName' || D.DATE_FIELDS.has(m.field)) {
        add(m.field, { after: D.DATE_FIELDS.has(m.field) ? m.default : null });
      } else blockers.push(m.label);
    }
    for (const a of p.actions.find(x => x.type === 'parkingAssign')?.parkings || []) {
      add(`assign:${a.spotId}`, { label: `配置車位 ${a.spotId} 成交價`, before: null, after: a.price_transaction, type: 'number', unit: '萬', required: true });
    }
    for (const r of p.actions.find(x => x.type === 'parkingRelease')?.parkings || []) {
      add(`release:${r.spotId}`, { label: `解除車位 ${r.spotId}`, before: false, after: true, type: 'boolean' });
    }
    const remark = p.actions.find(a => a.type === 'addRemark');
    if (remark) add('remark', { label: '新增備註留言', before: null, after: remark.content, type: 'textarea' });
    for (const [key, meta] of Object.entries(EXTRA_FIELDS)) {
      if (item[key] === undefined || same(extraValue(key, unit[key]), extraValue(key, item[key]))) continue;
      fields.push({ key, label: meta.label, type: meta.type, before: extraValue(key, unit[key]), after: extraValue(key, item[key]) });
    }
    if (!fields.length && !blockers.length) blockers.push('沒有要修改的內容');
    rows.push({
      key: unit.unitId, title: unit.unitId, subtitle: unit.buyerName || undefined, fields,
      ...(blockers.length ? { blocked: blockers.join('；') } : {}),
      data: { remarkCategory: item.remarkCategory || 'general' },
    });
  }
  return { rows, warnings: [...warnings] };
}

// ---- 快照（復原用）----
const encode = v => {
  if (v instanceof Timestamp) return { __ts: [v.seconds, v.nanoseconds] };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
};
const decode = v => {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') return v.__ts ? new Timestamp(...v.__ts) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
  return v;
};
const stable = v => JSON.stringify(encode(v), (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x)) ?? 'null';
const IGNORED = ['updatedAt', 'salesStatusChangedAt'];

/** 只讀這次會動到的文件（大量戶別時整案讀取太慢） */
async function snapshot(env, paths) {
  const docs = await Promise.all(paths.map(p => env.db.collection(p.split('/')[0]).doc(p.split('/')[1]).get()));
  return new Map(paths.map((p, i) => [p, docs[i].data() || {}]));
}

/** 只記實際有變的欄位：before 沒有該欄位記為 missing，復原時移除 */
function diffDocs(before, after, paths) {
  const changes = [];
  for (const path of paths) {
    const a = before.get(path) || {}; const b = after.get(path) || {};
    const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !IGNORED.includes(k) && stable(a[k]) !== stable(b[k]));
    if (fields.length) changes.push({ path, fields: fields.map(k => ({ k, ...(k in a ? { from: encode(a[k]) } : { missing: true }), to: stable(b[k]) })) });
  }
  return changes;
}

function finalItem(row, unit, data) {
  const item = { unitId: unit.unitId, assignParkings: [], releaseParkings: [] };
  for (const f of row.fields || []) {
    const [kind, spotId] = String(f.key).split(':');
    if (kind === 'assign') { if (f.after === null || f.after === '') throw new Error(`請填寫車位 ${spotId} 成交價`); item.assignParkings.push({ spotId, price: String(f.after) }); continue; }
    if (kind === 'release') { if (f.after === true) item.releaseParkings.push(spotId); continue; }
    if (kind === 'remark') { if (f.after) { item.remark = String(f.after); item.remarkCategory = row.data?.remarkCategory; } continue; }
    if (EXTRA_FIELDS[f.key]) {
      const now = extraValue(f.key, unit[f.key]);
      if (!same(now, f.before)) throw new Error(`${EXTRA_FIELDS[f.key].label}已被其他人修改`);
      if (!same(now, f.after)) (item.extras ||= {})[f.key] = f.after === '' || f.after === undefined ? null : f.after;
      continue;
    }
    if (!EDITABLE_FIELDS.includes(f.key) || f.editable === false) continue;
    const current = cardValue(f.key, unit[f.key]);
    if (!same(current, f.before)) throw new Error(`${D.FIELD_LABELS[f.key]}已被其他人修改`);
    if (!same(current, f.after)) item[f.key] = f.key === 'salesperson' && !f.after?.length ? null : (f.after === '' || f.after === undefined ? null : f.after);
  }
  return item;
}

async function execute(ctx, { rows }) {
  const env = await loadContext(ctx);
  const applied = []; const failed = []; const undo = []; const followUp = [];
  for (const row of rows) {
    try {
      const unit = env.data.units.find(u => u.unitId === row.key);
      if (!unit) throw new Error('查無此戶別');
      const item = finalItem(row, unit, env.data);
      const p = hasCore(item) ? await buildProposal(env, draftOf(item), {}) : NONE;
      const problems = [...p.blockers, ...p.missing.filter(m => m.required !== false || (m.field === 'salesperson' && env.data.personnel.length)).map(m => m.label)];
      if (problems.length) throw new Error(problems.join('；'));
      if (!p.actions.length && !item.extras) throw new Error('沒有要修改的內容');
      const spotIds = new Set(p.actions.flatMap(a => a.parkings || []).map(x => x.spotId));
      // 本戶文件＋本次連動到的車位（配置、解除、原本綁在本戶的）
      const unitPath = `salesHouseholds/${ctx.projectId}_${unit.unitId}`;
      const paths = [unitPath, ...env.data.parkings.filter(x => spotIds.has(x.spotId) || x.buyerUnitId === unit.unitId).map(x => `salesParkings/${x.id}`)];
      const before = await snapshot(env, paths);
      const r = p.actions.length
        ? await applyProposal(env, { kind: 'changes', unitId: unit.unitId, actions: p.actions }, { recordSalesStatusChange, buildRemarksSummary: buildRemarksSummaryFromNotes })
        : {};
      const lines = p.diff.map(d => `${d.target.startsWith('車位') ? `${d.target} ` : ''}${d.label} ${show(d.from)} → ${show(d.to)}`);
      if (item.extras) {
        const ref = env.db.collection('salesHouseholds').doc(`${ctx.projectId}_${unit.unitId}`);
        const current = (await ref.get()).data();
        await ref.update({ ...extraUpdate(item.extras, current, ctx.projectId), updatedAt: FieldValue.serverTimestamp() });
        lines.push(...Object.entries(item.extras).map(([k, v]) => `${EXTRA_FIELDS[k].label} ${show(extraValue(k, unit[k]))} → ${show(v)}`));
      }
      const after = await snapshot(env, paths);
      undo.push({ unitId: unit.unitId, docs: diffDocs(before, after, paths) });
      applied.push(`${unit.unitId}：${lines.join('；')}`);
      const n = r.notification;
      if (n?.statusChanged && n.eligibleRecipients?.length) {
        followUp.push({ type: 'salesStatusNotify', projectId: ctx.projectId, projectName: ctx.projectName, unitId: unit.unitId, oldStatus: n.oldStatus, newStatus: n.newStatus, triggerType: 'update', recipients: n.eligibleRecipients });
      }
      // 動到車位時，後續列要看到最新資料（同一車位不可配給兩戶）
      if (spotIds.size) env.data = await D.loadProjectData(env.db, env.projectId);
    } catch (e) {
      failed.push(`${row.title || row.key}：${e.message}`);
    }
  }
  return {
    status: failed.length ? (applied.length ? 'partial' : 'failed') : 'success', applied, failed,
    ...(undo.length ? { undo } : {}), ...(followUp.length ? { followUp } : {}),
  };
}

const show = v => (v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? v.join('、') || '—' : String(v));

async function undo(ctx, list) {
  const env = await loadContext(ctx);
  const skipped = [];
  for (const entry of list) {
    const refs = entry.docs.map(d => env.db.collection(d.path.split('/')[0]).doc(d.path.split('/')[1]));
    const current = await Promise.all(refs.map(r => r.get()));
    const mine = entry.docs.every((d, i) => /^(salesHouseholds|salesParkings)\/[^/]+$/.test(d.path) && current[i].data()?.projectId === ctx.projectId);
    if (!mine) throw new Error('復原資料不屬於這個建案');
    const changed = entry.docs.some((d, i) => d.fields.some(f => stable(current[i].data()?.[f.k]) !== f.to));
    if (changed) { skipped.push(entry.unitId); continue; }
    const batch = env.db.batch();
    entry.docs.forEach((d, i) => batch.update(refs[i], {
      ...Object.fromEntries(d.fields.map(f => [f.k, f.missing ? FieldValue.delete() : decode(f.from)])),
      updatedAt: FieldValue.serverTimestamp(),
    }));
    await batch.commit();
    const status = entry.docs.find(d => d.path.startsWith('salesHouseholds/'))?.fields.find(f => f.k === 'salesStatus_backend');
    if (status) {
      await recordSalesStatusChange(env.db, {
        projectId: ctx.projectId, unitId: entry.unitId, oldStatus: JSON.parse(status.to), newStatus: status.missing ? null : decode(status.from),
        source: 'aiAvatarUndo', operatorName: `${ctx.access.name}（AI 助理復原）`,
      });
    }
  }
  return skipped.length ? { ok: false, message: `${skipped.join('、')} 之後又被修改過，未復原${skipped.length < list.length ? '；其他戶已復原' : ''}` } : { ok: true };
}

const operation = {
  id: 'sales.update_unit', label: '修改戶別銷控', requires: CONTROL, maxItems: 1000,
  description: '修改一戶或多戶的銷控資料：狀態、銷售人員、合約方式、小訂／補足／簽約日期、成交價、買方資料、表價／底價、房土比、價格備註；配置或解除車位；新增備註留言。每一筆是一戶（unitId）。'
    + '批次調價：先用 sales_units 查出戶別，再用 fromDataset（map unitId←戶別）——百分比或每坪加價用 constantsJson 給 listPercent／listPerPing／listDelta（底價為 floor*）；'
    + '或 computed 直接算新價（param price_list_house_only、column 房屋表價；底價 price_floor_house_only←房屋底價）。總表價、總底價由系統計算。'
    + '清空欄位傳 null。附件 Excel 批次更新戶別資料也用這個（fromDataset 把欄位對到參數，面積、戶別基本資料、匯款帳戶、緊急聯絡人等都可改）。改成小訂等成交狀態時，缺少的銷售人員會在預覽卡上要求選擇，不用先問。退戶請用 sales.cancel_purchase。',
  params,
  server: { prepare, execute, undo },
};

module.exports = { operation };
