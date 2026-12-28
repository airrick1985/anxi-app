// 銷控設定：建案設定、狀態參數、銷售人員。儲存函式與 SalesSettings.vue 相同
import { collection, doc, getDoc, getDocs, query, serverTimestamp, where } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  getProjectSettings, updateProjectSalesSettings, addSalesParameter, updateSalesParameter, deleteSalesParameter,
  setSalesPersonnel, deleteSalesPersonnel,
} from '@/api';
import { sameValue } from '../../registry';
import { bonusSegments, buildBonusConfig, validateSegments } from '@/utils/bonusSegments';
import { field, afterOf, conflict, execute, undoSteps, plain } from './common';

const list = async (collectionName, projectId) => (await getDocs(query(collection(db, collectionName), where('projectId', '==', projectId)))).docs.map(d => ({ id: d.id, ...d.data() }));
const read = async (collectionName, id) => {
  const snap = await getDoc(doc(db, collectionName, id));
  return snap.exists() ? { id, ...snap.data() } : null;
};

// ───────── 建案設定（含 AI 助理、AI 知識庫） ─────────

const DIRECT = {
  activityMessageSlideId: ['活動訊息簡報ID', 'activityMessageSlideId', 'text', ''],
  contractTemplateUrl: ['合約書範本網址', 'paymentDocSettings.contractTemplateUrl', 'text', ''],
  loanWarningText: ['貸款警語', 'paymentDocSettings.loanWarningText', 'textarea', ''],
  remitNoteText: ['匯款提醒', 'paymentDocSettings.remitNoteText', 'textarea', ''],
  packageContractTypes: ['配套合約方式', 'packageContractTypes', 'multiselect', []],
  aiAllowWrite: ['允許 AI 修改銷控', 'aiAssistant.allowWrite', 'boolean', false],
  aiAllowCancel: ['允許 AI 建立退戶草案', 'aiAssistant.allowCancel', 'boolean', false],
  aiWriteRoles: ['可修改的角色', 'aiAssistant.writeRoles', 'multiselect', []],
  aiDailyProposalLimit: ['每日草案上限', 'aiAssistant.dailyProposalLimit', 'number', 200],
  aiProjectIntro: ['AI 建案介紹', 'aiAssistant.promptOverride.projectIntro', 'textarea', ''],
  aiExtraRules: ['AI 補充規則', 'aiAssistant.promptOverride.extraRules', 'textarea', ''],
  aiTokenQuota: ['Token 額度上限', 'aiTokenQuota', 'number', null],
};
const KNOWLEDGE = {
  address: '建案地址', projectType: '建案類型', totalUnits: '總戶數', totalFloors: '樓層/棟數說明', deliveryDate: '預估交屋時間', locationAdvantage: '地段優勢',
  architectureFeature: '建築特色', communityFacilities: '社區設施', surroundingAmenities: '周邊生活機能', mainAreaRange: '主力坪數範圍', priceRange: '主力總價範圍',
  specialUnits: '特殊戶型說明', primaryAudience: '主力客群', secondaryAudience: '次要客群', currentPromotion: '目前優惠', salesFocus: '銷售重點', competitorNotes: '競品比較',
};
for (const [k, label] of Object.entries(KNOWLEDGE)) DIRECT[k] = [label, `projectKnowledge.${k}`, k === 'totalUnits' ? 'number' : 'textarea', k === 'totalUnits' ? null : ''];
const PERMISSION_KEYS = ['aiAllowWrite', 'aiAllowCancel', 'aiWriteRoles', 'aiTokenQuota'];
const WRITE_ROLES = ['超級管理員', '系統管理員', '建案主管', '專案經理', '銷售'];

const at = (object, path) => path.split('.').reduce((v, k) => v?.[k], object);
const contractTypes = p => [...new Set(['一般合約', ...(p.contractTypes || [])])];
/** 鍵 → { label, path, type, value }；value 為目前值 */
function specOf(project, key) {
  if (key === 'contractTypes') return { label: '合約方式', path: 'contractTypes', type: 'multiselect', value: contractTypes(project) };
  if (key === 'aiTokenUsed') return { label: '已使用 Token', path: 'aiTokenUsed', type: 'number', value: project.aiTokenUsed ?? 0 };
  const [label, path, type, fallback] = DIRECT[key];
  return { label, path, type, value: at(project, path) ?? fallback };
}
async function loadProject(projectId) {
  const project = await getProjectSettings(projectId);
  if (!project) throw new Error('找不到建案');
  return project;
}
async function writeProject(projectId, values, project) {
  const data = Object.fromEntries(Object.entries(values).map(([k, v]) => [specOf(project, k).path, v]));
  if (Object.keys(values).some(k => KNOWLEDGE[k])) data['projectKnowledge.updatedAt'] = serverTimestamp();
  await updateProjectSalesSettings(projectId, data);
}

const projectSettings = {
  async prepare({ items, projectId, projectName }) {
    const item = items[0];
    const project = await loadProject(projectId);
    const wanted = Object.fromEntries(Object.keys(DIRECT).filter(k => item[k] !== undefined).map(k => [k, item[k]]));
    if (item.addContractType || item.removeContractType) {
      if (item.removeContractType === '一般合約') throw new Error('「一般合約」為預設項目，不可刪除');
      wanted.contractTypes = [...new Set([...contractTypes(project), String(item.addContractType || '').trim()])].filter(t => t && t !== item.removeContractType);
      if (item.removeContractType && (project.packageContractTypes || []).includes(item.removeContractType)) {
        wanted.packageContractTypes = (wanted.packageContractTypes || project.packageContractTypes).filter(t => t !== item.removeContractType);
      }
    }
    if (item.resetAiTokenUsed) wanted.aiTokenUsed = 0;
    const fields = Object.entries(wanted).map(([k, after]) => {
      const spec = specOf(project, k);
      const options = k === 'aiWriteRoles' ? { options: WRITE_ROLES } : ['contractTypes', 'packageContractTypes'].includes(k) ? { options: wanted.contractTypes || contractTypes(project) } : {};
      return field(k, spec.label, spec.value, after, spec.type, options);
    }).filter(f => !sameValue(f.before, f.after));
    return {
      rows: [{ key: 'project', title: `${projectName || projectId} 建案設定`, fields, blocked: fields.length ? undefined : '設定沒有變動', data: {} }],
      highRisk: fields.some(f => PERMISSION_KEYS.includes(f.key)) || undefined,
    };
  },
  async execute({ rows, projectId }) {
    return execute(rows, async (row) => {
      const project = await loadProject(projectId);
      if (row.fields.some(f => !sameValue(specOf(project, f.key).value, f.before))) throw conflict();
      const after = afterOf(row);
      await writeProject(projectId, after, project);
      return { undo: { title: row.title, before: Object.fromEntries(row.fields.map(f => [f.key, f.before])), after } };
    });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      const project = await loadProject(projectId);
      if (Object.entries(s.after).some(([k, v]) => !sameValue(specOf(project, k).value, v))) throw conflict();
      await writeProject(projectId, s.before, project);
    });
  },
};

// ───────── 銷控狀態參數 ─────────

const STATUS_FIELDS = [['statusName', '狀態名稱', 'text'], ['colorCode', '色碼', 'text'], ['order', '排序', 'number'], ['commitmentTier', '確定度層級', 'select']];
const TIERS = [['auto', '依名稱自動'], ['signed', '已簽約'], ['booked', '已訂未簽'], ['held', '暫時保留'], ['guest', '非銷售用'], ['released', '已釋出'], ['available', '可售']]
  .map(([value, title]) => ({ value, title }));
const flatStatus = s => ({ statusName: s.statusName, colorCode: s.colorCode, order: s.order, commitmentTier: s.commitmentTier || 'auto' });
const statusExtra = k => (k === 'commitmentTier' ? { options: TIERS } : {});

const manageStatus = {
  async prepare({ items, projectId }) {
    const statuses = await list('salesParameters', projectId);
    const warnings = ['銷控畫面與報表的顏色、排序會跟著改變'];
    const rows = await Promise.all(items.map(async (item) => {
      const { action } = item;
      const current = statuses.find(s => s.statusName === item.statusName);
      if (action !== 'create' && !current) throw new Error(`沒有「${item.statusName}」這個狀態`);
      if (action === 'create' && current) throw new Error(`「${item.statusName}」已存在`);
      if (action === 'delete' || item.newName) {
        const used = await getDocs(query(collection(db, 'salesHouseholds'), where('projectId', '==', projectId), where('salesStatus_backend', '==', item.statusName)));
        if (used.size) warnings.push(`有 ${used.size} 戶目前是「${item.statusName}」，戶別上的狀態文字不會跟著改`);
      }
      if (action === 'delete') {
        return { key: current.id, title: current.statusName, fields: [field('statusName', '狀態', current.statusName, '刪除', 'text', { editable: false })], data: { action, id: current.id, before: flatStatus(current) } };
      }
      const changes = Object.fromEntries(STATUS_FIELDS.filter(([k]) => k !== 'statusName' && item[k] !== undefined).map(([k]) => [k, item[k]]));
      if (item.newName) changes.statusName = item.newName;
      const base = current ? flatStatus(current) : { statusName: item.statusName, colorCode: '#FFFFFF', order: (statuses.length + 1) * 10, commitmentTier: 'auto' };
      const next = { ...base, ...changes };
      if (!/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(next.colorCode || '')) throw new Error('色碼格式為 #RRGGBB');
      const fields = STATUS_FIELDS.filter(([k]) => action === 'create' || !sameValue(base[k], next[k]))
        .map(([k, label, type]) => field(k, label, action === 'create' ? null : base[k], next[k], type, statusExtra(k)));
      return { key: current?.id || item.statusName, title: item.statusName, fields, blocked: fields.length ? undefined : '內容沒有變動', data: { action, id: current?.id || null, before: current ? base : null } };
    }));
    return { rows, warnings, highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const { action, id, before } = row.data;
      if (action === 'create') {
        const data = afterOf(row);
        if ((await list('salesParameters', projectId)).some(s => s.statusName === data.statusName)) throw new Error('這個狀態已存在');
        await addSalesParameter(projectId, data);
        const created = (await list('salesParameters', projectId)).find(s => s.statusName === data.statusName);
        return { undo: { title: row.title, action, id: created?.id, after: data }, text: `已新增狀態「${data.statusName}」` };
      }
      const current = await read('salesParameters', id);
      if (!current || !sameValue(flatStatus(current), before)) throw conflict();
      if (action === 'delete') {
        const { id: _, ...data } = current;
        await deleteSalesParameter(id);
        return { undo: { title: row.title, action, data: JSON.parse(JSON.stringify(data)) }, text: `已刪除狀態「${row.title}」` };
      }
      const data = afterOf(row);
      await updateSalesParameter(id, data);
      return { undo: { title: row.title, action, id, before: Object.fromEntries(Object.keys(data).map(k => [k, before[k]])), after: data }, text: `已修改狀態「${row.title}」` };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      if (s.action === 'delete') {
        if ((await list('salesParameters', projectId)).some(x => x.statusName === s.data.statusName)) throw conflict();
        const { projectId: _, ...data } = s.data;
        return addSalesParameter(projectId, data);
      }
      const current = s.id ? await read('salesParameters', s.id) : null;
      if (!current || Object.entries(s.after).some(([k, v]) => !sameValue(flatStatus(current)[k], v))) throw conflict();
      return s.action === 'create' ? deleteSalesParameter(s.id) : updateSalesParameter(s.id, s.before);
    });
  },
};

// ───────── 銷售人員 ─────────

const PERSON_FIELDS = [['name', '姓名', 'text'], ['phone', '電話', 'text'], ['email', 'Email', 'text'], ['positions', '職務', 'text']];
const joined = v => (Array.isArray(v) ? v.join('、') : v || '');
const SEGMENT = { inDate: '進場', outDate: '結案', keepPct: '保留款%', taxPct: '稅金%', nhiPct: '二代健保%', teamGroupKeys: '團獎案場', remark: '備註' };
const segmentText = config => bonusSegments(config).map(s => Object.entries(SEGMENT).filter(([k]) => (Array.isArray(s[k]) ? s[k].length : s[k])).map(([k, label]) => `${label} ${joined(s[k]) || s[k]}`).join('、')).join('；');
const flatPerson = p => ({ name: p.name || '', phone: p.phone || '', email: p.email || '', positions: joined(p.positions) });
function bonusConfigOf(segments) {
  const errors = validateSegments(segments);
  if (errors) throw new Error(errors);
  return buildBonusConfig(segments);
}
const toPerson = flat => ({ ...flat, ...(flat.positions !== undefined ? { positions: String(flat.positions || '').split(/[、,，]/).map(s => s.trim()).filter(Boolean) } : {}) });

const managePersonnel = {
  async prepare({ items, projectId }) {
    const people = await list('salesPersonnel', projectId);
    const rows = items.map((item) => {
      const { action } = item;
      const changes = Object.fromEntries(PERSON_FIELDS.filter(([k]) => item[k] !== undefined).map(([k]) => [k, k === 'positions' ? joined(item[k]) : String(item[k]).trim()]));
      const config = item.bonusSegments ? bonusConfigOf(item.bonusSegments) : null;
      const configField = before => field('bonus', '請佣扣款設定', before, segmentText(config), 'textarea', { editable: false });
      if (action === 'create') {
        if (!changes.name || !changes.phone) throw new Error('姓名和電話為必填欄位');
        const next = { email: '', positions: '銷售', ...changes };
        return {
          key: `${changes.name}_${changes.phone}`, title: changes.name, fields: [...PERSON_FIELDS.map(([k, label]) => field(k, label, null, next[k])), ...(config ? [configField(null)] : [])],
          blocked: people.some(p => p.phone === changes.phone) ? '這支電話已在本案名單中' : undefined, data: { action, config },
        };
      }
      const current = people.find(p => p.id === item.personId);
      if (!current) throw new Error('找不到這位人員，請先用 finance_personnel 查人員ID');
      if (action === 'delete') {
        return { key: current.id, title: current.name, fields: [field('name', '銷售人員', current.name, '刪除', 'text', { editable: false })], data: { action, id: current.id, before: flatPerson(current) } };
      }
      if (changes.phone && changes.phone !== current.phone) throw new Error('電話是人員識別，不能在這裡修改');
      const base = flatPerson(current);
      const fields = PERSON_FIELDS.filter(([k]) => changes[k] !== undefined && !sameValue(base[k], changes[k])).map(([k, label]) => field(k, label, base[k], changes[k]));
      if (config && segmentText(config) !== segmentText(current.bonusConfig)) fields.push(configField(segmentText(current.bonusConfig)));
      return { key: current.id, title: current.name, fields, blocked: fields.length ? undefined : '內容沒有變動', data: { action, id: current.id, before: base, config, oldConfig: current.bonusConfig ?? null } };
    });
    return { rows, highRisk: items.some(i => i.action === 'delete') || undefined };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const { action, id, before } = row.data;
      if (action === 'create') {
        const { bonus: _text, ...flat } = afterOf(row);
        const data = { ...toPerson(flat), ...(row.data.config ? { bonusConfig: row.data.config } : {}) };
        const people = await list('salesPersonnel', projectId);
        const newId = `${projectId}_${data.name}_${data.phone}`;
        if (!data.name || !data.phone || people.some(p => p.id === newId || p.phone === data.phone)) throw new Error('姓名、電話必填，且電話不可重複');
        const order = (people.length ? Math.max(...people.map(p => p.order || 0)) : 0) + 10;
        await setSalesPersonnel(newId, { ...data, projectId, order, createdAt: serverTimestamp() });
        return { undo: { title: row.title, action, id: newId, after: flatPerson(data) }, text: `已新增人員「${data.name}」` };
      }
      const current = await read('salesPersonnel', id);
      if (!current || !sameValue(flatPerson(current), before)) throw conflict();
      if (action === 'delete') {
        await deleteSalesPersonnel(id);
        return { undo: { title: row.title, action, id, data: plain(current) }, text: `已刪除人員「${row.title}」` };
      }
      const { bonus: _text, ...flat } = afterOf(row);
      const data = { ...toPerson(flat), ...(row.data.config ? { bonusConfig: row.data.config } : {}) };
      if (row.data.config && !sameValue(current.bonusConfig ?? null, row.data.oldConfig)) throw conflict();
      await setSalesPersonnel(id, { ...data, projectId });
      return { undo: { title: row.title, action, id, before: Object.fromEntries(Object.keys(data).map(k => [k, current[k] ?? (k === 'positions' ? [] : k === 'bonusConfig' ? {} : '')])), after: flatPerson({ ...current, ...data }) }, text: `已更新「${row.title}」` };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      const current = await read('salesPersonnel', s.id);
      if (s.action === 'delete') {
        if (current) throw conflict();
        return setSalesPersonnel(s.id, { ...s.data, createdAt: serverTimestamp() });
      }
      if (!current || !sameValue(flatPerson(current), s.after)) throw conflict();
      return s.action === 'create' ? deleteSalesPersonnel(s.id) : setSalesPersonnel(s.id, { ...s.before, projectId });
    });
  },
};

export default {
  'finance.update_project_settings': projectSettings,
  'finance.manage_sales_status': manageStatus,
  'finance.manage_personnel': managePersonnel,
};
