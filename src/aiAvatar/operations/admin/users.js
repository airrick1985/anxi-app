// 人員、角色、權限功能。儲存一律呼叫人員管理頁使用的同一支函式。
import { getFunctions, httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  fetchUserDetailsForAdmin, updateUserDetailsForAdmin, updateUserRoles, updateRole, deleteRole,
  createSystemFunction, updateSystemFunction, unbindLineIdByAdmin, setUserAccountStatus,
} from '@/api';
import { emailTemplates, fillEmailTemplate } from '@/services/admin/userEmailTemplates.js';
import { runRows, sameValue, changedFields, describeRow } from '../../registry.js';
import { loadScope, loadTarget, sameList, isAdminRoles, SUPER_ADMIN, SYSTEM_ADMIN } from './scope.js';

const PROFILE = { name: '姓名', email: 'Email', companyName: '公司名稱', companyTaxId: '統一編號' };
const after = (row, key) => row.fields.find(f => f.key === key)?.after;
const conflict = () => new Error('資料已被其他人修改');
const systemsOf = (perms, id) => perms?.[id]?.systems || [];
const str = v => String(v ?? '').trim();

async function save(scope, target, { basicInfo = {}, permissions, isNewUser = false }) {
  const result = await updateUserDetailsForAdmin({
    targetUserKey: target.phone, adminKey: scope.user.key, adminName: scope.user.name,
    basicInfo: { phone: target.phone, name: target.name, ...basicInfo }, permissions, isNewUser,
  });
  if (result.status !== 'success') throw new Error(result.message || '儲存失敗');
}

/** 依勾選結果組出整份權限（該函式整份覆寫，沒動到的建案要原樣帶回） */
function mergePermissions(current, changes) {
  const next = JSON.parse(JSON.stringify(current || {}));
  for (const { projectId, projectName, systems } of changes) {
    if (systems.length) next[projectId] = { ...next[projectId], projectName: next[projectId]?.projectName || projectName, systems };
    else delete next[projectId];
  }
  return next;
}

const permissionField = (scope, project, before, next) => ({
  key: `project:${project.id}`, label: `${project.name} 權限`, type: 'multiselect',
  options: [...new Set([...scope.grantable(project), ...before])], before, after: next,
});
const projectFields = row => row.fields.filter(f => f.key.startsWith('project:'));

/** 檢查一組權限變動：範圍與名額。take 為 scope.quota() */
function checkChange(scope, take, project, before, next, targetRoles) {
  const added = next.filter(s => !before.includes(s));
  const removed = before.filter(s => !next.includes(s));
  const grantable = scope.grantable(project);
  const denied = [...added, ...removed].filter(s => !grantable.includes(s));
  if (denied.length) throw new Error(`不可授予或移除：${denied.join('、')}`);
  if (!isAdminRoles(targetRoles)) {
    for (const system of added) {
      const full = take(system, project);
      if (full) throw new Error(full);
    }
  }
}

function assertPermissionAccess(scope, phone) {
  if (!scope.canEditPermissions) throw new Error('沒有修改系統權限的權限');
  if (phone === scope.user.key && !scope.isSuper) throw new Error('不可調整自己的權限');
}

// ------------------------------------------------------------------
// 新增人員
// ------------------------------------------------------------------
async function assertNewPhone(scope, phone) {
  const result = await fetchUserDetailsForAdmin(phone, scope.user.key);
  if (result.status === 'success' || !String(result.message).includes('找不到')) throw new Error(`${phone}：此手機號碼已被註冊`);
}

const createUser = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    if (!scope.canWrite('password', true)) throw new Error('沒有設定密碼的權限，無法新增人員');
    if (!scope.canEditPermissions) throw new Error('沒有指派系統權限的權限');
    const rows = [];
    for (const item of items) {
      const phone = str(item.phone);
      if (!/^[^/]{1,64}$/.test(phone)) throw new Error('手機號碼格式不正確');
      await assertNewPhone(scope, phone);
      const denied = Object.keys(PROFILE).filter(k => k !== 'name' && item[k] !== undefined && !scope.canWrite(k, true));
      if (denied.length) throw new Error(`沒有填寫${denied.map(k => PROFILE[k]).join('、')}的權限`);
      const projects = new Map();
      for (const p of item.permissions) {
        const project = scope.project(p.project);
        projects.set(project.id, { project, systems: [...new Set([...(projects.get(project.id)?.systems || []), ...p.systems])] });
      }
      rows.push({
        key: phone, title: `新增 ${item.name}`, subtitle: phone,
        fields: [
          { key: 'phone', label: '手機號碼', type: 'text', before: null, after: phone, editable: false },
          ...Object.entries(PROFILE).filter(([k]) => k === 'name' || scope.canWrite(k, true))
            .map(([key, label]) => ({ key, label, type: 'text', before: null, after: item[key] || '', required: key === 'name' })),
          // 由使用者在卡片上自行輸入；只在確認時送出，後端紀錄一律遮蔽
          { key: 'password', label: '初始密碼', type: 'text', before: null, after: '', required: true },
          ...[...projects.values()].map(x => permissionField(scope, x.project, [], x.systems)),
        ],
      });
    }
    return { rows, warnings: ['會建立可登入的帳號；建立後無法復原（可改用停用帳號）', '初始密碼請在卡片上自行輸入'] };
  },
  async execute({ rows, user, onProgress }) {
    const scope = await loadScope(user);
    const take = scope.quota();
    const { applied, failed } = await runRows(rows, async row => {
      const phone = row.key;
      const name = str(after(row, 'name'));
      const password = str(after(row, 'password'));
      if (!name) throw new Error('請填寫姓名');
      if (!password || password === '•••') throw new Error('請填寫初始密碼');
      if (!scope.canWrite('password', true) || !scope.canEditPermissions) throw new Error('沒有新增人員的權限');
      const changes = projectFields(row).map(f => {
        const project = scope.project(f.key.slice('project:'.length));
        const systems = f.after || [];
        checkChange(scope, take, project, [], systems, []);
        return { projectId: project.id, projectName: project.name, systems };
      });
      const permissions = mergePermissions({}, changes);
      if (!Object.keys(permissions).length) throw new Error('請至少指派一項系統權限');
      await assertNewPhone(scope, phone);
      const profile = Object.fromEntries(Object.keys(PROFILE).filter(k => k !== 'name' && scope.canWrite(k, true)).map(k => [k, str(after(row, k))]));
      await save(scope, { phone, name }, { basicInfo: { ...profile, password, roles: [], allowMultiLogin: false }, permissions, isNewUser: true });
      return `${name}（${phone}）：已建立，${Object.values(permissions).map(p => `${p.projectName} ${p.systems.join('、')}`).join('；')}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ------------------------------------------------------------------
// 修改基本資料
// ------------------------------------------------------------------
const profileValue = (info, key) => (key === 'allowMultiLogin' ? info.allowMultiLogin === true : str(info[key]));

async function applyProfile(scope, target, values) {
  for (const key of Object.keys(values)) {
    const ok = key === 'allowMultiLogin' ? scope.isSuper : scope.canWrite(key);
    if (!ok) throw new Error(`沒有修改${PROFILE[key] || '重複登入'}的權限`);
  }
  if (values.name !== undefined && !str(values.name)) throw new Error('姓名不可空白');
  // 改名時權限文件的姓名要一起更新
  const renaming = values.name !== undefined && scope.canEditPermissions && Object.keys(target.permissions).length;
  await save(scope, { phone: target.phone, name: values.name ?? target.name }, {
    basicInfo: { ...values, name: values.name ?? target.name },
    permissions: renaming ? target.permissions : undefined,
  });
}

const updateUser = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    const rows = [];
    for (const item of items) {
      const target = await loadTarget(scope, item.phone);
      const keys = [...Object.keys(PROFILE), 'allowMultiLogin'].filter(k => item[k] !== undefined);
      if (!keys.length) throw new Error(`${target.name}：沒有要修改的內容`);
      const denied = keys.filter(k => (k === 'allowMultiLogin' ? !scope.isSuper : !scope.canWrite(k)));
      if (denied.length) throw new Error(`沒有修改${denied.map(k => PROFILE[k] || '重複登入').join('、')}的權限`);
      rows.push({
        key: target.phone, title: target.name, subtitle: target.phone,
        fields: keys.map(k => ({
          key: k, label: PROFILE[k] || '允許重複登入', type: k === 'allowMultiLogin' ? 'boolean' : 'text',
          before: profileValue(target.info, k), after: item[k],
        })),
      });
    }
    const emailChanged = rows.some(r => changedFields(r).some(f => f.key === 'email'));
    return { rows, highRisk: emailChanged, warnings: emailChanged ? ['通知信與 LINE 綁定驗證信會改寄到新的 Email'] : [] };
  },
  async execute({ rows, user, onProgress }) {
    const scope = await loadScope(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const target = await loadTarget(scope, row.key);
      const changes = changedFields(row);
      if (!changes.length) throw new Error('沒有變更');
      if (changes.some(f => !sameValue(profileValue(target.info, f.key), f.before))) throw conflict();
      await applyProfile(scope, target, Object.fromEntries(changes.map(f => [f.key, f.after])));
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ phone: row.key, changes: changedFields(row).map(f => ({ key: f.key, before: f.before, after: f.after })) })) : null };
  },
  async undo({ undo, user }) {
    const scope = await loadScope(user);
    const targets = [];
    for (const u of undo) {
      const target = await loadTarget(scope, u.phone);
      if (u.changes.some(c => !sameValue(profileValue(target.info, c.key), c.after))) return { ok: false, message: `${target.name} 的資料之後又被修改過，未復原` };
      targets.push({ target, u });
    }
    for (const { target, u } of targets) await applyProfile(scope, target, Object.fromEntries(u.changes.map(c => [c.key, c.before])));
    return { ok: true };
  },
};

// ------------------------------------------------------------------
// 系統權限
// ------------------------------------------------------------------
const setPermissions = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    const take = scope.quota();
    const byUser = new Map();
    for (const item of items) byUser.set(item.phone, [...(byUser.get(item.phone) || []), item]);
    const rows = [];
    for (const [phone, list] of byUser) {
      assertPermissionAccess(scope, phone);
      const target = await loadTarget(scope, phone);
      const fields = new Map();
      for (const item of list) {
        const project = scope.project(item.project);
        const before = systemsOf(target.permissions, project.id);
        const current = fields.get(project.id)?.after || before;
        const next = [...new Set([...current, ...(item.add || [])])].filter(s => !(item.remove || []).includes(s));
        fields.set(project.id, permissionField(scope, project, before, next));
      }
      const row = { key: phone, title: target.name, subtitle: phone, fields: [...fields.values()] };
      try {
        for (const f of row.fields) checkChange(scope, take, scope.project(f.key.slice(8)), f.before, f.after, target.info.roles);
        if (row.fields.every(f => sameList(f.before, f.after))) row.blocked = '權限沒有變動';
      } catch (e) { row.blocked = e.message; }
      rows.push(row);
    }
    return { rows, warnings: ['權限變更會立即影響對方可使用的功能'] };
  },
  async execute({ rows, user, onProgress }) {
    const scope = await loadScope(user);
    const take = scope.quota();
    const { applied, failed, done } = await runRows(rows, async row => {
      assertPermissionAccess(scope, row.key);
      const target = await loadTarget(scope, row.key);
      const changes = [];
      const notes = [];
      for (const f of projectFields(row)) {
        const project = scope.project(f.key.slice(8));
        const current = systemsOf(target.permissions, project.id);
        const next = f.after || [];
        if (sameList(f.before, next)) continue;
        if (!sameList(current, f.before)) throw conflict();
        checkChange(scope, take, project, current, next, target.info.roles);
        changes.push({ projectId: project.id, projectName: project.name, before: current, systems: next });
        const added = next.filter(s => !current.includes(s));
        const removed = current.filter(s => !next.includes(s));
        notes.push(`${project.name}${added.length ? ` 新增 ${added.join('、')}` : ''}${removed.length ? ` 移除 ${removed.join('、')}` : ''}`);
      }
      if (!changes.length) throw new Error('權限沒有變動');
      const permissions = mergePermissions(target.permissions, changes);
      // 儲存函式對非超級管理員不寫入空白權限
      if (!Object.keys(permissions).length && !scope.isSuper) throw new Error('不可移除全部權限，請改用停用帳號');
      await save(scope, target, { permissions });
      row.changes = changes;
      return `${target.name}：${notes.join('；')}`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ phone: row.key, changes: row.changes })) : null };
  },
  async undo({ undo, user }) {
    const scope = await loadScope(user);
    const targets = [];
    for (const u of undo) {
      assertPermissionAccess(scope, u.phone);
      const target = await loadTarget(scope, u.phone);
      if (u.changes.some(c => !sameList(systemsOf(target.permissions, c.projectId), c.systems))) return { ok: false, message: `${target.name} 的權限之後又被修改過，未復原` };
      targets.push({ target, u });
    }
    for (const { target, u } of targets) {
      await save(scope, target, { permissions: mergePermissions(target.permissions, u.changes.map(c => ({ ...c, systems: c.before }))) });
    }
    return { ok: true };
  },
};

// ------------------------------------------------------------------
// 停用／啟用（只能經 setUserAccountStatus）
// ------------------------------------------------------------------
const STATUS = disabled => (disabled ? '停用' : '啟用');

async function statusTarget(scope, phone) {
  if (!scope.god) throw new Error('僅限系統管理員以上停用／啟用帳號');
  if (phone === scope.user.key) throw new Error('不可停用自己的帳號');
  return loadTarget(scope, phone);
}

const setStatus = (scope, sessionId, phone, disabled) => setUserAccountStatus({ adminKey: scope.user.key, sessionId, targetUserKey: phone, disabled });

const setAccountStatus = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    const rows = [];
    for (const item of items) {
      const target = await statusTarget(scope, item.phone);
      const before = STATUS(target.account.disabled === true);
      rows.push({
        key: target.phone, title: target.name, subtitle: target.phone, blocked: before === item.status ? `目前已是${before}` : undefined,
        fields: [{ key: 'status', label: '帳號狀態', type: 'select', options: ['停用', '啟用'], before, after: item.status }],
      });
    }
    return { rows, warnings: rows.some(r => after(r, 'status') === '停用') ? ['停用後立即登出，LINE 入口與通知失效；權限保留'] : [] };
  },
  async execute({ rows, user, sessionId, onProgress }) {
    const scope = await loadScope(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const target = await statusTarget(scope, row.key);
      const next = after(row, 'status');
      if (STATUS(target.account.disabled === true) !== row.fields[0].before) throw conflict();
      if (next === row.fields[0].before) throw new Error('沒有變更');
      const result = await setStatus(scope, sessionId, row.key, next === '停用');
      return `${describeRow(row)}${result.lineConflict ? '（LINE 已綁定其他帳號，需重新綁定）' : ''}`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ phone: row.key, disabled: after(row, 'status') === '停用' })) : null };
  },
  async undo({ undo, user, sessionId }) {
    const scope = await loadScope(user);
    for (const u of undo) {
      const target = await statusTarget(scope, u.phone);
      if ((target.account.disabled === true) !== u.disabled) return { ok: false, message: `${target.name} 的帳號狀態之後又變更過，未復原` };
    }
    for (const u of undo) await setStatus(scope, sessionId, u.phone, !u.disabled);
    return { ok: true };
  },
};

// ------------------------------------------------------------------
// 角色指派
// ------------------------------------------------------------------
async function roleTarget(scope, phone, changed) {
  if (!scope.god) throw new Error('僅限系統管理員以上指派角色');
  if (phone === scope.user.key) throw new Error('不可變更自己的角色');
  const denied = changed.filter(r => !scope.assignableRoles.includes(r));
  if (denied.length) throw new Error(`不可指派或移除角色：${denied.join('、')}`);
  return loadTarget(scope, phone);
}
const diffList = (a, b) => [...a.filter(x => !b.includes(x)), ...b.filter(x => !a.includes(x))];

const setRoles = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    const rows = [];
    for (const item of items) {
      const target = await roleTarget(scope, item.phone, []);
      const before = target.info.roles || [];
      const next = [...new Set([...before, ...(item.add || [])])].filter(r => !(item.remove || []).includes(r));
      await roleTarget(scope, item.phone, diffList(before, next));
      rows.push({
        key: target.phone, title: target.name, subtitle: target.phone, blocked: sameList(before, next) ? '角色沒有變動' : undefined,
        fields: [{ key: 'roles', label: '角色', type: 'multiselect', options: [...new Set([...scope.assignableRoles, ...before])], before, after: next }],
      });
    }
    return { rows, warnings: ['角色會決定對方的管理權限'] };
  },
  async execute({ rows, user, onProgress }) {
    const scope = await loadScope(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const { before } = row.fields[0];
      const next = after(row, 'roles') || [];
      if (sameList(before, next)) throw new Error('沒有變更');
      const target = await roleTarget(scope, row.key, diffList(before, next));
      if (!sameList(target.info.roles, before)) throw conflict();
      await updateUserRoles(row.key, next);
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ phone: row.key, before: row.fields[0].before, after: after(row, 'roles') || [] })) : null };
  },
  async undo({ undo, user }) {
    const scope = await loadScope(user);
    for (const u of undo) {
      const target = await roleTarget(scope, u.phone, diffList(u.before, u.after));
      if (!sameList(target.info.roles, u.after)) return { ok: false, message: `${target.name} 的角色之後又變更過，未復原` };
    }
    for (const u of undo) await updateUserRoles(u.phone, u.before);
    return { ok: true };
  },
};

// ------------------------------------------------------------------
// LINE 解除綁定、通知信
// ------------------------------------------------------------------
const unbindLine = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    if (!scope.isSuper) throw new Error('僅限超級管理員解除 LINE 綁定');
    const rows = [];
    for (const item of items) {
      const target = await loadTarget(scope, item.phone);
      const bound = target.account.lineBound || target.account.lineSuspended;
      rows.push({
        key: target.phone, title: target.name, subtitle: target.phone, blocked: bound ? undefined : '目前沒有綁定 LINE',
        fields: [{ key: 'line', label: 'LINE', type: 'text', before: bound ? '已綁定' : '未綁定', after: '未綁定', editable: false }],
      });
    }
    return { rows, irreversible: true, warnings: ['解除後需本人重新綁定 LINE'] };
  },
  async execute({ rows, user, onProgress }) {
    const scope = await loadScope(user);
    if (!scope.isSuper) throw new Error('僅限超級管理員解除 LINE 綁定');
    const { applied, failed } = await runRows(rows, async row => {
      await unbindLineIdByAdmin({ adminKey: user.key, targetUserKey: row.key });
    }, { onProgress });
    return { applied, failed };
  },
};

const TEMPLATE = { 帳號開通通知: 'activation', 一般通知: 'general' };
const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const sendUserEmail = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    if (!scope.god) throw new Error('僅限系統管理員以上寄送通知信');
    const rows = [];
    for (const item of items) {
      const target = await loadTarget(scope, item.phone);
      const key = TEMPLATE[item.template];
      const general = key === 'general';
      const email = str(target.info.email);
      const blocked = !email ? '沒有 Email' : general && !item.content ? '缺少信件內容' : !general && !target.info.password ? '帳號沒有密碼' : undefined;
      rows.push({
        key: `${target.phone}:${key}`, title: target.name, subtitle: email, blocked, data: { phone: target.phone, template: key, email },
        fields: [
          { key: 'template', label: '範本', type: 'text', before: null, after: emailTemplates[key].name, editable: false },
          { key: 'subject', label: '主旨', type: 'text', before: null, after: item.subject || fillEmailTemplate(emailTemplates[key].subject, { name: target.name }), required: true },
          ...(general ? [{ key: 'content', label: '內容', type: 'textarea', before: null, after: item.content || '', required: true }] : []),
        ],
      });
    }
    return {
      rows, irreversible: true,
      warnings: [`會寄 Email 給 ${rows.filter(r => !r.blocked).map(r => `${r.title}（${r.subtitle}）`).join('、')}`, ...(items.some(i => i.template === '帳號開通通知') ? ['帳號開通通知含登入帳號與初始密碼'] : [])],
    };
  },
  async execute({ rows, user, sessionId, onProgress }) {
    const scope = await loadScope(user);
    if (!scope.god) throw new Error('僅限系統管理員以上寄送通知信');
    const send = httpsCallable(getFunctions(undefined, 'asia-east1'), 'sendCustomEmail');
    const { applied, failed } = await runRows(rows, async row => {
      const target = await loadTarget(scope, row.data.phone);
      const to = str(target.info.email);
      if (to !== row.data.email) throw new Error('收件人 Email 已變更');
      const values = { name: target.name, phone: target.phone, password: String(target.info.password || '') };
      const template = emailTemplates[row.data.template];
      const htmlContent = row.data.template === 'general'
        ? `<p>${escapeHtml(target.name)} 您好：</p><p>${escapeHtml(str(after(row, 'content'))).replace(/\n/g, '<br>')}</p>`
        : fillEmailTemplate(template.content, values);
      const result = await send({ to, subject: str(after(row, 'subject')).replace(/\s*\n\s*/g, ' '), htmlContent, adminKey: user.key, sessionId, attachments: [] });
      if (result.data.status !== 'success') throw new Error(result.data.message || '寄送失敗');
      return `${target.name}：已寄出「${template.name}」至 ${to}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ------------------------------------------------------------------
// 角色設定、權限功能（僅超級管理員）
// ------------------------------------------------------------------
const FIELD_KEYS = { phone: '手機欄位', name: '姓名欄位', email: 'Email 欄位', password: '密碼欄位', companyName: '公司名稱欄位', companyTaxId: '統一編號欄位', roles: '角色指派欄位', permissions: '系統權限欄位' };
const FIELD_OPTIONS = [{ title: '可讀寫', value: 'RU' }, { title: '唯讀', value: 'R' }, { title: '僅供建立', value: 'C' }, { title: '隱藏', value: 'H' }];
// 新角色的預設值與人員管理頁一致
const defaultPerm = key => (key === 'phone' ? 'R' : key === 'password' ? 'C' : 'RU');

async function readRole(name) {
  const snap = await getDoc(doc(db, 'roles', name));
  return snap.exists() ? { grantableRoles: snap.data().grantableRoles || [], fieldPermissions: snap.data().fieldPermissions || {} } : null;
}
const roleShape = role => JSON.stringify([[...role.grantableRoles].sort(), Object.keys(FIELD_KEYS).map(k => role.fieldPermissions.UserManagement?.[k] || '')]);

function assertSuper(user) {
  if (!user.roles?.includes(SUPER_ADMIN)) throw new Error('僅限超級管理員');
}
function roleName(value) {
  const name = str(value);
  if (!name || name.includes('/')) throw new Error('角色名稱不正確');
  return name;
}

const saveRole = {
  async prepare({ items, user }) {
    assertSuper(user);
    const scope = await loadScope(user);
    const rows = [];
    for (const item of items) {
      const name = roleName(item.role);
      const role = await readRole(name);
      const perms = role?.fieldPermissions.UserManagement || {};
      rows.push({
        key: name, title: role ? name : `新增角色 ${name}`, data: { isNew: !role },
        fields: [
          { key: 'grantableRoles', label: '可指派角色', type: 'multiselect', options: [...new Set([...scope.roleDefs.map(r => r.name), name])], before: role?.grantableRoles || [], after: item.grantableRoles ?? role?.grantableRoles ?? [] },
          ...Object.entries(FIELD_KEYS).map(([key, label]) => ({
            key, label, type: 'select', options: FIELD_OPTIONS, before: perms[key] || null,
            after: item.fieldPermissions?.[key] ?? perms[key] ?? (role ? null : defaultPerm(key)),
          })),
        ],
      });
    }
    return { rows, warnings: ['會影響所有擁有該角色的人員'] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const name = row.key;
      const role = await readRole(name);
      if (!role !== row.data.isNew) throw conflict();
      const value = key => row.fields.find(f => f.key === key);
      if (role && !(sameList(role.grantableRoles, value('grantableRoles').before) && Object.keys(FIELD_KEYS).every(k => sameValue(role.fieldPermissions.UserManagement?.[k] || null, value(k).before)))) throw conflict();
      const perms = { ...(role?.fieldPermissions.UserManagement || {}) };
      for (const k of Object.keys(FIELD_KEYS)) if (value(k).after) perms[k] = value(k).after;
      const next = { grantableRoles: value('grantableRoles').after || [], fieldPermissions: { ...(role?.fieldPermissions || {}), UserManagement: perms } };
      await updateRole(name, { name, ...next });
      // 角色文件是合併寫入，原本沒有的欄位無法靠寫回舊值移除
      const added = role && Object.keys(perms).some(k => !role.fieldPermissions.UserManagement?.[k]);
      row.data = { ...row.data, before: role, after: next, noUndo: added };
    }, { onProgress });
    return { applied, failed, undo: done.length && !done.some(d => d.row.data.noUndo) ? done.map(({ row }) => ({ name: row.key, before: row.data.before, after: row.data.after })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) {
      const role = await readRole(u.name);
      if (!role || roleShape(role) !== roleShape(u.after)) return { ok: false, message: `角色「${u.name}」之後又被修改過，未復原` };
    }
    for (const u of undo) {
      if (u.before) await updateRole(u.name, { name: u.name, ...u.before });
      else await deleteRole(u.name);
    }
    return { ok: true };
  },
};

const removeRole = {
  async prepare({ items, user }) {
    assertSuper(user);
    const scope = await loadScope(user);
    const rows = [];
    for (const item of items) {
      const name = roleName(item.role);
      const role = await readRole(name);
      if (!role) throw new Error(`找不到角色「${name}」`);
      const holders = [...scope.users.values()].filter(u => u.roles?.includes(name)).length;
      rows.push({
        key: name, title: name, blocked: [SUPER_ADMIN, SYSTEM_ADMIN].includes(name) ? '內建角色不可刪除' : undefined,
        fields: [{ key: 'role', label: '角色', type: 'text', before: `${name}（${holders} 人使用）`, after: '刪除', editable: false }],
      });
    }
    return { rows, warnings: ['刪除後，擁有該角色的人員會失去對應的欄位權限'] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      if ([SUPER_ADMIN, SYSTEM_ADMIN].includes(row.key)) throw new Error('內建角色不可刪除');
      const role = await readRole(row.key);
      if (!role) throw conflict();
      await deleteRole(row.key);
      row.data = { before: role };
      return `已刪除角色「${row.key}」`;
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => ({ name: row.key, before: row.data.before })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) if (await readRole(u.name)) return { ok: false, message: `角色「${u.name}」已重新建立，未復原` };
    for (const u of undo) await updateRole(u.name, { name: u.name, ...u.before });
    return { ok: true };
  },
};

async function readFunction(id) {
  if (!id || id.includes('/')) throw new Error('功能 ID 不正確');
  const snap = await getDoc(doc(db, 'systemFunctions', id));
  return snap.exists() ? snap.data() : null;
}
const quotaOf = (fn, id) => Number(fn?.quotaPerProject?.[id]) || 0;
const itemShape = fn => JSON.stringify([fn.name, fn.description || '', Object.entries(fn.quotaPerProject || {}).filter(([, v]) => v > 0).sort()]);
const checkResult = r => { if (r.status !== 'success') throw new Error(r.message || '儲存失敗'); };

const savePermissionItem = {
  async prepare({ items, user }) {
    assertSuper(user);
    const scope = await loadScope(user);
    const rows = [];
    for (const item of items) {
      const id = str(item.functionId);
      const current = await readFunction(id);
      const isNew = !current;
      const name = isNew ? str(item.name) : current.name;
      if (!isNew && item.name && item.name !== current.name) throw new Error('既有權限功能不可改名（已授予的權限是以名稱比對）');
      if (isNew && !name) throw new Error('新增權限功能需要顯示名稱');
      if (isNew && scope.functions.some(f => f.name === name)) throw new Error(`權限功能「${name}」已存在`);
      const quotas = new Map((item.quotas || []).map(q => [scope.project(q.project).id, q.limit]));
      rows.push({
        key: id, title: isNew ? `新增權限功能「${name}」` : name, data: { isNew, name },
        fields: [
          { key: 'description', label: '描述', type: 'text', before: current?.description || '', after: item.description ?? current?.description ?? '' },
          ...(isNew ? [{ key: 'isCore', label: '核心功能', type: 'boolean', before: false, after: item.isCore === true }] : []),
          ...[...quotas].map(([projectId, limit]) => ({
            key: `quota:${projectId}`, label: `${scope.project(projectId).name} 名額（0 不限）`, type: 'number', before: quotaOf(current, projectId), after: limit,
          })),
        ],
      });
    }
    const hasNew = rows.some(r => r.data.isNew);
    return { rows, irreversible: hasNew, warnings: hasNew ? ['新增的權限功能無法刪除；新訂閱啟用時會自動授予超級管理員'] : ['名額只限制之後的授權，已授權的人員不受影響'] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const current = await readFunction(row.key);
      if (!current !== row.data.isNew) throw conflict();
      const quotaPerProject = { ...(current?.quotaPerProject || {}) };
      for (const f of row.fields.filter(x => x.key.startsWith('quota:'))) {
        const id = f.key.slice(6);
        if (current && quotaOf(current, id) !== Number(f.before)) throw conflict();
        const n = parseInt(f.after, 10);
        if (n > 0) quotaPerProject[id] = n; else delete quotaPerProject[id];
      }
      const description = str(after(row, 'description'));
      if (current) {
        if (!sameValue(current.description, row.fields[0].before)) throw conflict();
        checkResult(await updateSystemFunction({ functionId: row.key, name: current.name, description, quotaPerProject }));
        row.data = { ...row.data, before: { name: current.name, description: current.description || '', quotaPerProject: current.quotaPerProject || {} }, after: { name: current.name, description, quotaPerProject } };
      } else {
        checkResult(await createSystemFunction({ functionId: row.key, name: row.data.name, description, isCore: after(row, 'isCore') === true, quotaPerProject }));
      }
    }, { onProgress });
    const updates = done.filter(({ row }) => row.data.before);
    return { applied, failed, undo: updates.length === done.length && done.length ? updates.map(({ row }) => ({ id: row.key, before: row.data.before, after: row.data.after })) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) {
      const current = await readFunction(u.id);
      if (!current || itemShape(current) !== itemShape(u.after)) return { ok: false, message: `「${u.after.name}」之後又被修改過，未復原` };
    }
    for (const u of undo) checkResult(await updateSystemFunction({ functionId: u.id, ...u.before }));
    return { ok: true };
  },
};

// ------------------------------------------------------------------
// 修改密碼、角色改名
// ------------------------------------------------------------------
const setPassword = {
  async prepare({ items, user }) {
    const scope = await loadScope(user);
    if (!scope.canWrite('password')) throw new Error('沒有修改密碼的權限');
    const rows = [];
    for (const item of items) {
      const target = await loadTarget(scope, item.phone);
      rows.push({
        key: target.phone, title: target.name, subtitle: target.phone,
        // 由使用者在卡片上自行輸入；只在確認時送出，後端紀錄一律遮蔽
        fields: [{ key: 'password', label: '新密碼', type: 'text', before: null, after: '', required: true }],
      });
    }
    return { rows, irreversible: true, warnings: ['舊密碼立即失效，請自行通知本人', '新密碼請在卡片上自行輸入'] };
  },
  async execute({ rows, user, onProgress }) {
    const scope = await loadScope(user);
    if (!scope.canWrite('password')) throw new Error('沒有修改密碼的權限');
    const { applied, failed } = await runRows(rows, async row => {
      const password = str(after(row, 'password'));
      if (!password || password === '•••') throw new Error('請填寫新密碼');
      const target = await loadTarget(scope, row.key);
      await save(scope, target, { basicInfo: { password } });
      return `${target.name}：密碼已更新`;
    }, { onProgress });
    return { applied, failed };
  },
};

// 角色文件以名稱為 ID，改名與人員管理頁相同：刪掉舊的再寫入新的
async function moveRole(from, to) {
  const role = await readRole(from);
  if (!role || await readRole(to)) throw conflict();
  await deleteRole(from);
  await updateRole(to, { name: to, ...role });
}

const renameRole = {
  async prepare({ items, user }) {
    assertSuper(user);
    const scope = await loadScope(user);
    const rows = [];
    for (const item of items) {
      const name = roleName(item.role);
      const next = roleName(item.newName);
      if (!await readRole(name)) throw new Error(`找不到角色「${name}」`);
      if (await readRole(next)) throw new Error(`角色「${next}」已存在`);
      const holders = [...scope.users.values()].filter(u => u.roles?.includes(name)).length;
      rows.push({
        key: name, title: name, blocked: [SUPER_ADMIN, SYSTEM_ADMIN].includes(name) ? '內建角色不可改名' : undefined, data: { holders },
        fields: [{ key: 'name', label: '角色名稱', type: 'text', before: name, after: next, required: true }],
      });
    }
    const holders = rows.reduce((n, r) => n + r.data.holders, 0);
    return { rows, warnings: holders ? [`有 ${holders} 人指派了舊名稱，不會自動更新，需重新指派`] : [] };
  },
  async execute({ rows, user, onProgress }) {
    assertSuper(user);
    const { applied, failed, done } = await runRows(rows, async row => {
      const next = roleName(after(row, 'name'));
      if ([SUPER_ADMIN, SYSTEM_ADMIN].includes(row.key)) throw new Error('內建角色不可改名');
      await moveRole(row.key, next);
      row.data = { from: row.key, to: next };
    }, { onProgress });
    return { applied, failed, undo: done.length ? done.map(({ row }) => row.data) : null };
  },
  async undo({ undo, user }) {
    assertSuper(user);
    for (const u of undo) if (!await readRole(u.to) || await readRole(u.from)) return { ok: false, message: `角色「${u.to}」之後又有變更，未復原` };
    for (const u of undo) await moveRole(u.to, u.from);
    return { ok: true };
  },
};

export default {
  'admin.create_user': createUser,
  'admin.update_user': updateUser,
  'admin.set_permissions': setPermissions,
  'admin.set_account_status': setAccountStatus,
  'admin.set_roles': setRoles,
  'admin.unbind_line': unbindLine,
  'admin.send_user_email': sendUserEmail,
  'admin.set_password': setPassword,
  'admin.rename_role': renameRole,
  'admin.save_role': saveRole,
  'admin.delete_role': removeRole,
  'admin.save_permission_item': savePermissionItem,
};
