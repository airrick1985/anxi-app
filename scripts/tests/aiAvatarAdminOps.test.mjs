// AI 助理：後台管理的前端操作（預覽 → 執行 → 復原）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from './helpers/loadClientModule.mjs';

const AI = 'AI 助理';
const BOSS = { key: 'boss', name: '超管', roles: ['超級管理員'] };
const MGR = { key: 'mgr', name: '管理員', roles: [] };
const SYS = { key: 'sys', name: '系統', roles: ['系統管理員'] };
const perms = map => Object.fromEntries(Object.entries(map).map(([id, systems]) => [id, { projectName: id === 'p1' ? '測試一' : '測試二', systems }]));

const seed = () => ({
  'users/boss': { name: '超管', roles: ['超級管理員'], password: 'pw' },
  'users/mgr': { name: '管理員', roles: [], password: 'pw' },
  'users/sys': { name: '系統', roles: ['系統管理員'], password: 'pw' },
  'users/staff': { name: '小陳', roles: ['業務'], email: 'a@x.tw', password: 'Old-secret', companyName: '甲' },
  'userPermissions/boss': { permissions: perms({ p1: [AI, '人員管理', '銷控系統', '報價系統'], p2: [AI] }) },
  'userPermissions/mgr': { permissions: perms({ p1: [AI, '人員管理', '銷控系統', '報價系統'] }) },
  'userPermissions/sys': { permissions: perms({ p1: [AI, '人員管理'] }) },
  'userPermissions/staff': { permissions: perms({ p1: ['銷控系統'], p2: ['銷控系統'] }) },
  'roles/系統管理員': { name: '系統管理員', grantableRoles: ['業務', '櫃台'], fieldPermissions: { UserManagement: { name: 'RU', email: 'RU', password: 'C' } } },
  'roles/業務': { name: '業務', grantableRoles: [], fieldPermissions: { UserManagement: { name: 'R' } } },
  'roles/櫃台': { name: '櫃台' },
  'systemFunctions/sales': { name: '銷控系統', description: '銷', quotaPerProject: {} },
  'systemFunctions/quote': { name: '報價系統', quotaPerProject: { p1: 2 } },
  'systemFunctions/users': { name: '人員管理' },
  'systemFunctions/ai': { name: AI },
  'subscriptions/S1': { projectName: '測試一', systemFunction: '銷控系統', contactName: '王', userLimitTiers: [] },
  'trialLeads/l1': { name: '試用者', status: 'new', tags: ['a'] },
  'prospects/c1': { name: '名單甲', status: 'new', tags: [], events: [] },
  'backupJobs/j1': { jobName: '每日備份', jobType: 'backup', targetCollection: 'users' },
  'announcements/a1': { projectId: 'p1', title: '公告甲', content: '<p>內容</p>', contentFormat: 'html', targets: ['sales'], level: 'info', active: true, pinned: false, popup: false, images: [] },
});

async function setup() {
  const backend = {};
  const client = createClient(seed(), backend);
  const get = k => client.store.get(k);
  const all = prefix => [...client.store.entries()].filter(([k]) => k.startsWith(`${prefix}/`) && k.split('/').length === 2).map(([k, v]) => [k.split('/')[1], v]);
  Object.assign(backend, {
    getUserManagementInitialData: ({ adminKey }) => ({
      status: 'success',
      data: {
        adminScope: Object.fromEntries(Object.entries(get(`userPermissions/${adminKey}`)?.permissions || {}).map(([id, p]) => [id, p])),
        manageableUsers: all('users').map(([phone, u]) => ({ phone, name: u.name, roles: u.roles })),
        roles: all('roles').map(([id, r]) => ({ id, ...r })),
        projects: [{ id: 'p1', name: '測試一' }, { id: 'p2', name: '測試二' }],
        systemFunctions: all('systemFunctions').map(([id, f]) => ({ id, ...f })),
        allUserPermissionsMap: Object.fromEntries(all('userPermissions').map(([id, p]) => [id, p.permissions])),
      },
    }),
    fetchUserDetailsForAdmin: ({ targetUserKey }) => {
      const u = get(`users/${targetUserKey}`);
      if (!u) throw new Error('找不到該使用者');
      return { status: 'success', data: { basicInfo: structuredClone({ ...u, phone: targetUserKey }), permissions: get(`userPermissions/${targetUserKey}`)?.permissions || {}, account: { disabled: !!u.disabled, lineBound: !!u.lineId } } };
    },
    setUserAccountStatus: ({ targetUserKey, disabled, sessionId }) => { assert.equal(sessionId, 's'); get(`users/${targetUserKey}`).disabled = disabled; return { status: 'success' }; },
    unbindLineIdByAdmin: ({ targetUserKey }) => { delete get(`users/${targetUserKey}`).lineId; return { status: 'success' }; },
    sendCustomEmail: () => ({ status: 'success' }),
    createSystemFunction: ({ functionId, ...data }) => { client.store.set(`systemFunctions/${functionId}`, data); return { status: 'success' }; },
    updateSystemFunction: ({ functionId, ...data }) => { Object.assign(get(`systemFunctions/${functionId}`), data); return { status: 'success' }; },
    runBackupJob: () => ({ status: 'success', message: '完成' }),
    deleteBackupFile: () => ({ status: 'success' }),
  });
  const ops = (await client.load('src/aiAvatar/operations/admin.js')).default;
  const run = async (id, items, user = BOSS, patch) => {
    client.activate();
    const ctx = { items, user, sessionId: 's', projectId: 'p1', projectName: '測試一' };
    const card = await ops[id].prepare(ctx);
    patch?.(card);
    const result = await ops[id].execute({ ...ctx, rows: card.rows.filter(r => !r.blocked) });
    return { card, result, undo: () => ops[id].undo({ ...ctx, undo: result.undo }) };
  };
  const prepare = (id, items, user = BOSS) => ops[id].prepare({ items, user, sessionId: 's', projectId: 'p1', projectName: '測試一' });
  return { client, get, ops, run, prepare };
}
const ok = result => assert.deepEqual(result.failed, []);
const systems = (get, user, project) => get(`userPermissions/${user}`).permissions[project]?.systems;
const fill = value => card => { card.rows[0].fields.find(f => f.key === 'password').after = value; };

test('新增人員：密碼由卡片輸入，不進結果；沒填不建立', async () => {
  const s = await setup();
  const items = [{ phone: '0900', name: '新人', permissions: [{ project: 'p1', systems: ['銷控系統'] }] }];
  const empty = await s.run('admin.create_user', items);
  assert.equal(empty.result.failed.length, 1);
  assert.equal(s.get('users/0900'), undefined);
  const { card, result } = await s.run('admin.create_user', items, BOSS, fill('Pa55-word'));
  ok(result);
  assert.equal(s.get('users/0900').password, 'Pa55-word');
  assert.deepEqual(systems(s.get, '0900', 'p1'), ['銷控系統']);
  assert.ok(!JSON.stringify([result, card.rows.map(r => r.data)]).includes('Pa55-word'));
  await assert.rejects(s.prepare('admin.create_user', items), /已被註冊/);
  await assert.rejects(s.prepare('admin.create_user', [{ ...items[0], phone: '0901' }], MGR), /密碼/);
});

test('修改資料：欄位權限、衝突、復原；權限不被洗掉', async () => {
  const s = await setup();
  const { card, result, undo } = await s.run('admin.update_user', [{ phone: 'staff', name: '陳大', email: 'b@x.tw' }]);
  ok(result);
  assert.equal(card.highRisk, true);
  assert.equal(s.get('users/staff').name, '陳大');
  assert.equal(s.get('users/staff').password, 'Old-secret');
  assert.deepEqual(systems(s.get, 'staff', 'p2'), ['銷控系統']);
  assert.ok(!JSON.stringify([card, result.undo]).includes('Old-secret'));
  assert.equal((await undo()).ok, true);
  assert.equal(s.get('users/staff').email, 'a@x.tw');
  const again = await s.run('admin.update_user', [{ phone: 'staff', name: '陳二' }], BOSS, () => { s.get('users/staff').name = '別人改的'; });
  assert.equal(again.result.failed.length, 1);
  assert.equal(s.get('users/staff').name, '別人改的');
  await assert.rejects(s.prepare('admin.update_user', [{ phone: 'staff', name: 'x' }], MGR), /權限/);
});

test('系統權限：保留範圍外建案、名額、不可越權、復原', async () => {
  const s = await setup();
  const { result, undo } = await s.run('admin.set_permissions', [{ phone: 'staff', project: 'p1', add: ['報價系統'], remove: ['銷控系統'] }], MGR);
  ok(result);
  assert.deepEqual(systems(s.get, 'staff', 'p1'), ['報價系統']);
  assert.deepEqual(systems(s.get, 'staff', 'p2'), ['銷控系統']);
  assert.equal((await undo()).ok, true);
  assert.deepEqual(systems(s.get, 'staff', 'p1'), ['銷控系統']);

  await assert.rejects(s.prepare('admin.set_permissions', [{ phone: 'mgr', project: 'p1', add: [AI] }], MGR), /自己/);
  await assert.rejects(s.prepare('admin.set_permissions', [{ phone: 'staff', project: 'p2', add: ['報價系統'] }], MGR), /沒有/);
  const denied = await s.prepare('admin.set_permissions', [{ phone: 'staff', project: 'p1', add: ['不存在的功能'] }], MGR);
  assert.match(denied.rows[0].blocked, /不可授予/);
  s.client.store.set('userPermissions/x1', { permissions: perms({ p1: ['報價系統'] }) });
  s.client.store.set('userPermissions/x2', { permissions: perms({ p1: ['報價系統'] }) });
  const full = await s.prepare('admin.set_permissions', [{ phone: 'staff', project: 'p1', add: ['報價系統'] }], MGR);
  assert.match(full.rows[0].blocked, /名額/);
});

test('停用與啟用只經 setUserAccountStatus', async () => {
  const s = await setup();
  const { result, undo } = await s.run('admin.set_account_status', [{ phone: 'staff', status: '停用' }], SYS);
  ok(result);
  assert.equal(s.get('users/staff').disabled, true);
  assert.equal((await undo()).ok, true);
  assert.equal(s.get('users/staff').disabled, false);
  assert.deepEqual(s.client.calls.filter(c => c.name === 'setUserAccountStatus').map(c => c.data.disabled), [true, false]);
  await assert.rejects(s.prepare('admin.set_account_status', [{ phone: 'sys', status: '停用' }], SYS), /自己/);
  await assert.rejects(s.prepare('admin.set_account_status', [{ phone: 'staff', status: '停用' }], MGR), /系統管理員/);
});

test('角色指派：只能指派可授予的角色', async () => {
  const s = await setup();
  const { result, undo } = await s.run('admin.set_roles', [{ phone: 'staff', add: ['櫃台'] }], SYS);
  ok(result);
  assert.deepEqual(s.get('users/staff').roles, ['業務', '櫃台']);
  assert.equal((await undo()).ok, true);
  assert.deepEqual(s.get('users/staff').roles, ['業務']);
  await assert.rejects(s.prepare('admin.set_roles', [{ phone: 'staff', add: ['超級管理員'] }], SYS), /不可指派/);
});

test('解除 LINE 綁定與寄通知信', async () => {
  const s = await setup();
  s.get('users/staff').lineId = 'U1';
  const unbind = await s.run('admin.unbind_line', [{ phone: 'staff' }]);
  ok(unbind.result);
  assert.equal(s.get('users/staff').lineId, undefined);
  await assert.rejects(s.prepare('admin.unbind_line', [{ phone: 'staff' }], SYS), /超級管理員/);

  const mail = await s.run('admin.send_user_email', [{ phone: 'staff', template: '帳號開通通知' }], SYS);
  ok(mail.result);
  const sent = s.client.calls.find(c => c.name === 'sendCustomEmail').data;
  assert.equal(sent.to, 'a@x.tw');
  assert.ok(sent.htmlContent.includes('Old-secret'));
  assert.ok(!JSON.stringify([mail.card, mail.result]).includes('Old-secret'));
  await assert.rejects(s.prepare('admin.send_user_email', [{ phone: 'staff', template: '一般通知', content: 'x' }], MGR), /系統管理員/);
});

test('角色設定：新增／修改／刪除與復原', async () => {
  const s = await setup();
  const created = await s.run('admin.save_role', [{ role: '助理', grantableRoles: ['業務'] }]);
  ok(created.result);
  assert.equal(s.get('roles/助理').fieldPermissions.UserManagement.password, 'C');
  assert.equal((await created.undo()).ok, true);
  assert.equal(s.get('roles/助理'), undefined);

  const changed = await s.run('admin.save_role', [{ role: '業務', fieldPermissions: { name: 'H' } }]);
  ok(changed.result);
  assert.equal(s.get('roles/業務').fieldPermissions.UserManagement.name, 'H');
  assert.equal((await changed.undo()).ok, true);
  assert.equal(s.get('roles/業務').fieldPermissions.UserManagement.name, 'R');
  assert.equal((await s.run('admin.save_role', [{ role: '業務', fieldPermissions: { email: 'H' } }])).result.undo, null);

  const removed = await s.run('admin.delete_role', [{ role: '櫃台' }]);
  ok(removed.result);
  assert.equal(s.get('roles/櫃台'), undefined);
  assert.equal((await removed.undo()).ok, true);
  assert.equal(s.get('roles/櫃台').name, '櫃台');
  assert.match((await s.prepare('admin.delete_role', [{ role: '系統管理員' }])).rows[0].blocked, /內建/);
  await assert.rejects(s.prepare('admin.save_role', [{ role: '助理' }], SYS), /超級管理員/);
});

test('權限功能：新增不可復原，修改可復原', async () => {
  const s = await setup();
  const added = await s.run('admin.save_permission_item', [{ functionId: 'aiAvatar2', name: '新功能' }]);
  ok(added.result);
  assert.equal(added.result.undo, null);
  assert.equal(s.get('systemFunctions/aiAvatar2').name, '新功能');
  const changed = await s.run('admin.save_permission_item', [{ functionId: 'sales', description: '新描述', quotas: [{ project: 'p1', limit: 5 }] }]);
  ok(changed.result);
  assert.equal(s.get('systemFunctions/sales').quotaPerProject.p1, 5);
  assert.equal((await changed.undo()).ok, true);
  assert.equal(s.get('systemFunctions/sales').description, '銷');
  await assert.rejects(s.prepare('admin.save_permission_item', [{ functionId: 'sales', name: '改名' }]), /改名/);
});

test('訂閱：修改、跟進、刪除', async () => {
  const s = await setup();
  const changed = await s.run('admin.update_subscription', [{ subscriptionId: 'S1', contactName: '李', addUserTier: { count: 3, startDate: '2027-01-01', endDate: '2027-12-31' } }]);
  ok(changed.result);
  assert.equal(s.get('subscriptions/S1').userLimitTiers[0].count, 3);
  assert.equal((await changed.undo()).ok, true);
  assert.deepEqual([s.get('subscriptions/S1').contactName, s.get('subscriptions/S1').userLimitTiers], ['王', []]);

  const follow = await s.run('admin.add_subscription_followup', [{ subscriptionId: 'S1', content: '已電話' }]);
  ok(follow.result);
  const count = () => [...s.client.store.keys()].filter(k => k.startsWith('subscriptions/S1/followups/')).length;
  assert.equal(count(), 1);
  assert.equal((await follow.undo()).ok, true);
  assert.equal(count(), 0);

  await assert.rejects(s.prepare('admin.delete_subscription', [{ subscriptionId: 'S1' }], SYS), /超級管理員/);
  ok((await s.run('admin.delete_subscription', [{ subscriptionId: 'S1' }])).result);
  assert.equal(s.get('subscriptions/S1'), undefined);
});

test('公告：新增、修改、復原、刪除、跨建案擋下', async () => {
  const s = await setup();
  const ids = () => [...s.client.store.keys()].filter(k => k.startsWith('announcements/'));
  const created = await s.run('admin.save_announcement', [{ title: '新公告', content: '第一行' }]);
  ok(created.result);
  assert.equal(ids().length, 2);
  assert.equal((await created.undo()).ok, true);
  assert.equal(ids().length, 1);

  const changed = await s.run('admin.save_announcement', [{ announcementId: 'a1', title: '改標題' }]);
  ok(changed.result);
  assert.equal(s.get('announcements/a1').content, '<p>內容</p>');
  assert.equal((await changed.undo()).ok, true);
  assert.equal(s.get('announcements/a1').title, '公告甲');

  const conflict = await s.run('admin.save_announcement', [{ announcementId: 'a1', title: '再改' }], BOSS, () => { s.get('announcements/a1').title = '別人改的'; });
  assert.equal(conflict.result.failed.length, 1);
  s.get('announcements/a1').projectId = 'p2';
  await assert.rejects(s.prepare('admin.delete_announcement', [{ announcementId: 'a1' }]), /不屬於/);
  s.get('announcements/a1').projectId = 'p1';
  ok((await s.run('admin.delete_announcement', [{ announcementId: 'a1' }])).result);
  assert.equal(ids().length, 0);
});

test('試用留資與客戶開發', async () => {
  const s = await setup();
  const lead = await s.run('admin.update_trial_leads', [{ leadId: 'l1', status: '已聯絡', addTags: ['b'], note: '回電' }]);
  ok(lead.result);
  assert.deepEqual([s.get('trialLeads/l1').status, s.get('trialLeads/l1').tags], ['contacted', ['a', 'b']]);
  assert.equal((await lead.undo()).ok, true);
  assert.deepEqual([s.get('trialLeads/l1').status, s.get('trialLeads/l1').tags], ['new', ['a']]);
  assert.equal([...s.client.store.keys()].filter(k => k.startsWith('trialLeads/l1/')).length, 0);

  const prospect = await s.run('admin.update_prospects', [{ prospectId: 'c1', status: '洽談中', followUpDate: '2027-01-05', note: '約訪' }]);
  ok(prospect.result);
  assert.equal(s.get('prospects/c1').status, 'negotiating');
  assert.equal(s.get('prospects/c1').events.length, 3);
  assert.equal((await prospect.undo()).ok, true);
  assert.deepEqual([s.get('prospects/c1').status, s.get('prospects/c1').followUpAt, s.get('prospects/c1').events], ['new', null, []]);
  await assert.rejects(s.prepare('admin.update_prospects', [{ prospectId: 'c1' }], SYS), /超級管理員/);
});

test('備份：只執行備份任務，只刪 backups/ 內檔案', async () => {
  const s = await setup();
  ok((await s.run('admin.run_backup', [{ jobId: 'j1' }])).result);
  s.client.store.set('backupJobs/j2', { jobType: 'delete' });
  assert.ok((await s.prepare('admin.run_backup', [{ jobId: 'j2' }])).rows[0].blocked);
  const del = await s.run('admin.delete_backup_file', [{ path: 'backups/users.json' }]);
  ok(del.result);
  assert.equal(del.card.irreversible, true);
  assert.ok((await s.prepare('admin.delete_backup_file', [{ path: 'images/a.png' }])).rows[0].blocked);
  await assert.rejects(s.prepare('admin.delete_backup_file', [{ path: 'backups/x' }], SYS), /超級管理員/);
});

// ---------- 第二批：訂閱流程、密碼、任務、名單、LINE AI ----------
globalThis.FileReader ??= class {
  readAsDataURL(file) { file.arrayBuffer().then(b => { this.result = `data:${file.type};base64,${Buffer.from(b).toString('base64')}`; this.onload(); }, e => this.onerror(e)); }
};
const FILES = { img1: new File(['x'], 'a.png', { type: 'image/png' }), doc1: new File(['y'], 'b.pdf', { type: 'application/pdf' }) };

async function setup2(extra = {}) {
  const s = await setup();
  for (const [k, v] of Object.entries(extra)) s.client.store.set(k, v);
  const line = {
    global: { appUrl: 'https://x.tw', liffId: 'L', notifyDelayMinutes: 2, retentionMonths: 12, claimerKeys: [], keys: [{ name: 'K1', label: '主要', provider: 'gemini' }] },
    channels: [{ id: 'chan01', name: '官方一', enabled: true, defaultAgentId: 'ag1', joinMessage: '' }],
    agents: [{ id: 'ag1', name: '助理一', enabled: true, provider: 'gemini', model: 'm', secretName: 'K1', styleIds: ['st1'], defaultStyleId: 'st1', sendMode: 'manual' }],
    styles: [{ id: 'st1', name: '親切', instruction: '親切', example: '', enabled: true }],
    sharedSources: [{ id: 'src1', name: '手冊' }],
    conversations: [{ id: 'conv1', type: 'user', name: '王先生', agentId: null, manualViewerKeys: [], assignedKey: null }],
  };
  let n = 0;
  const upsert = (list, id, data) => {
    const found = list.find(x => x.id === id);
    if (found) return Object.assign(found, data);
    const made = { id: id || `new${++n}`, ...data };
    list.push(made);
    return made;
  };
  const drop = (key, id) => { line[key] = line[key].filter(x => x.id !== id); };
  const sent = [];
  Object.assign(s.client.callables, {
    lineAiAdmin: d => {
      assert.equal(d.userKey, 'boss');
      sent.push(d);
      const ok_ = extra_ => ({ status: 'success', ...extra_ });
      switch (d.action) {
        case 'getSettings': return ok_(structuredClone(line));
        case 'listConversations': return ok_({ conversations: structuredClone(line.conversations) });
        case 'saveGlobal': line.global = { ...line.global, ...d.global }; return ok_();
        case 'saveChannel': upsert(line.channels, d.channelId, d.channel); return ok_();
        case 'deleteChannel': drop('channels', d.channelId); return ok_();
        case 'setChannelWebhook': return ok_({ test: { success: true } });
        case 'saveAgent': return ok_({ agentId: upsert(line.agents, d.agentId, d.agent).id });
        case 'deleteAgent': drop('agents', d.agentId); return ok_();
        case 'saveStyle': return ok_({ styleId: upsert(line.styles, d.styleId, d.style).id });
        case 'reorderStyles': line.styles = d.styleIds.map(id => line.styles.find(x => x.id === id)); return ok_();
        case 'deleteStyle': drop('styles', d.styleId); return ok_();
        case 'updateConversation': { const c = line.conversations[0]; for (const k of ['agentId', 'manualViewerKeys', 'assignedKey']) if (d[k] !== undefined) c[k] = d[k]; return ok_(); }
        case 'addSharedDrive': upsert(line.sharedSources, null, { name: d.name }); return ok_();
        case 'removeSharedSource': drop('sharedSources', d.sourceId); return ok_();
        default: return ok_();
      }
    },
    sendMarketingEmail: d => ({ sent: d.recipients.length, failed: 0 }),
    snapshotTrialSandbox: () => ({ counts: { salesHouseholds: 2, quotes: 3 } }),
    resetTrialSandboxNow: () => ({}),
    prospectHarvest: () => ({ jobId: 'h1' }),
    runDeleteJob: d => ({ status: 'success', docsAffected: 4, message: d.isDryRun || d.dryRun ? '預覽' : '已刪除 4 筆' }),
    fixReportUploadMismatch: ({ appointmentIds }) => { appointmentIds.forEach(id => { s.get(`appointments/${id}`).reportUploaded = true; }); return { successCount: appointmentIds.length, failureCount: 0 }; },
    handleSalesImageUpload: d => ({ status: 'success', downloadURL: `https://fake/${d.fileName}` }),
    uploadBytes: () => {},
    deleteObject: () => {},
  });
  const run = async (id, items, user = BOSS, patch) => {
    s.client.activate();
    const ctx = { items, user, sessionId: 's', projectId: 'p1', projectName: '測試一', loadFile: async x => FILES[x] };
    const card = await s.ops[id].prepare(ctx);
    patch?.(card);
    const result = await s.ops[id].execute({ ...ctx, rows: card.rows.filter(r => !r.blocked) });
    ok(result);
    return { card, result, undo: async () => { const u = await s.ops[id].undo({ ...ctx, undo: result.undo }); assert.equal(u.ok, true, u.message); } };
  };
  const keys = prefix => [...s.client.store.keys()].filter(k => k.startsWith(`${prefix}/`) && k.split('/').length === prefix.split('/').length + 1);
  const called = name => s.client.calls.filter(c => c.name === name);
  return { ...s, run, keys, line, sent, called };
}
const onlySuper = (s, id, items) => assert.rejects(s.prepare(id, items, SYS), /超級管理員/, id);

test('改密碼（卡片輸入）與角色改名', async () => {
  const s = await setup2();
  const { card, result } = await s.run('admin.set_password', [{ phone: 'staff' }], BOSS, fill('N3w-secret'));
  assert.equal(s.get('users/staff').password, 'N3w-secret');
  assert.deepEqual(systems(s.get, 'staff', 'p2'), ['銷控系統']);
  assert.equal(card.irreversible, true);
  assert.ok(!JSON.stringify([result, card.rows.map(r => r.data)]).includes('N3w-secret'));
  await assert.rejects(s.prepare('admin.set_password', [{ phone: 'staff' }], MGR), /密碼/);

  const renamed = await s.run('admin.rename_role', [{ role: '櫃台', newName: '櫃檯' }]);
  assert.equal(s.get('roles/櫃台'), undefined);
  assert.equal(s.get('roles/櫃檯').name, '櫃檯');
  await renamed.undo();
  assert.equal(s.get('roles/櫃台').name, '櫃台');
  await onlySuper(s, 'admin.rename_role', [{ role: '櫃台', newName: 'x' }]);
});

test('訂閱：新增、流程步驟、輪次、款項、報價單', async () => {
  const s = await setup2();
  const created = await s.run('admin.create_subscription', [{ projectName: '新建案', projectId: 'n1', systems: ['銷控系統'], contactName: '林' }]);
  const newIds = () => s.keys('subscriptions').filter(k => k !== 'subscriptions/S1');
  assert.equal(newIds().length, 1);
  if (created.result.undo) { await created.undo(); assert.equal(newIds().length, 0); }

  const sub = () => s.get('subscriptions/S1');
  const step = await s.run('admin.subscription_step', [{ subscriptionId: 'S1', step: '報價', action: '完成', date: '2027-01-02' }]);
  assert.equal(sub().cycles[0].steps.quote.status, 'done');
  await step.undo();
  assert.notEqual(sub().cycles?.[0]?.steps?.quote?.status, 'done');

  const inst = await s.run('admin.save_installment', [{ subscriptionId: 'S1', cycleNo: 1, label: '訂金', amount: 1000, dueDate: '2027-02-01' }]);
  assert.equal(sub().cycles[0].installments.length, 1);
  await s.run('admin.subscription_step', [{ subscriptionId: 'S1', step: '報價', action: '略過', skipReason: '舊約' }, { subscriptionId: 'S1', step: '回簽', action: '略過', skipReason: '舊約' }, { subscriptionId: 'S1', step: '啟用', action: '略過', skipReason: '舊約' }]);
  const paid = await s.run('admin.subscription_step', [{ subscriptionId: 'S1', step: '開票', action: '完成', installmentNo: 1, invoiceNo: 'AB1', invoiceAmount: 1000, date: '2027-02-01' }]);
  assert.equal(sub().cycles[0].installments[0].steps.invoice.invoiceNo, 'AB1');
  await paid.undo();
  const removed = await s.run('admin.delete_installment', [{ subscriptionId: 'S1', cycleNo: 1, installmentNo: 1 }]);
  assert.equal(sub().cycles[0].installments.length, 0);
  await removed.undo();
  assert.equal(sub().cycles[0].installments.length, 1);
  assert.ok(inst.result.undo);
  s.client.store.set('subscriptions/S1', { ...sub(), cycles: [] });

  await s.run('admin.subscription_step', [{ subscriptionId: 'S1', step: '報價', action: '完成', date: '2027-01-02' }]);
  const lost = await s.run('admin.subscription_cycle', [{ subscriptionId: 'S1', action: '標記未成交', reason: '預算' }]);
  assert.ok(sub().cycles.at(-1).lost);
  await lost.undo();
  assert.ok(!sub().cycles?.at(-1)?.lost);

  const quote = await s.run('admin.save_subscription_quote', [{ subscriptionId: 'S1', cycleNo: 1, title: '年費', items: [{ name: '銷控', amount: 12000 }] }]);
  assert.equal(sub().cycles[0].quote.title, '年費');
  await quote.undo();
  assert.notEqual(sub().cycles?.[0]?.quote?.title, '年費');
  for (const id of ['admin.create_subscription', 'admin.subscription_step', 'admin.subscription_cycle', 'admin.save_installment', 'admin.delete_installment', 'admin.save_subscription_quote']) {
    await assert.rejects(s.prepare(id, [{ subscriptionId: 'S1', projectName: 'x', systems: ['銷控系統'], step: '報價', action: '完成' }], SYS), undefined, id);
  }
});

test('資料庫任務：新增、修改、刪除與執行刪除', async () => {
  const s = await setup2({ 'backupJobs/del': { jobName: '清舊資料', jobType: 'delete', targetCollection: 'logs', status: 'enabled', scheduleType: 'manual' } });
  const jobs = () => s.keys('backupJobs');
  const created = await s.run('admin.save_backup_job', [{ jobName: '新任務', jobType: '備份', targetCollection: 'projects', scheduleType: '每日', scheduleTime: '02:00' }]);
  assert.equal(jobs().length, 3);
  await created.undo();
  assert.equal(jobs().length, 2);
  const changed = await s.run('admin.save_backup_job', [{ jobId: 'del', jobName: '改名' }]);
  assert.equal(s.get('backupJobs/del').jobName, '改名');
  await changed.undo();
  assert.equal(s.get('backupJobs/del').jobName, '清舊資料');
  const removed = await s.run('admin.delete_backup_job', [{ jobId: 'del' }]);
  assert.equal(s.get('backupJobs/del'), undefined);
  await removed.undo();
  assert.equal(s.get('backupJobs/del').jobName, '清舊資料');
  const executed = await s.run('admin.run_delete_job', [{ jobId: 'del' }]);
  assert.equal(executed.card.irreversible, true);
  for (const id of ['admin.save_backup_job', 'admin.delete_backup_job', 'admin.run_delete_job']) await onlySuper(s, id, [{ jobId: 'del' }]);
});

test('公告圖片、名單擴充欄位、匯入與刪除', async () => {
  const s = await setup2();
  const added = await s.run('admin.save_announcement', [{ announcementId: 'a1', addImages: ['img1'] }]);
  assert.equal(s.get('announcements/a1').images.length, 1);
  await added.undo();
  assert.equal(s.get('announcements/a1').images.length, 0);

  const lead = await s.run('admin.update_trial_leads', [{ leadId: 'l1', name: '新名', company: '乙', useType: '公司使用' }]);
  assert.equal(s.get('trialLeads/l1').useType, 'company');
  await lead.undo();
  assert.equal(s.get('trialLeads/l1').name, '試用者');

  const prospect = await s.run('admin.update_prospects', [{ prospectId: 'c1', priority: '高', owner: '超管', memo: '重要', addContact: { name: '張', email: 'c@x.tw' }, eventType: '對方回覆', eventText: '有興趣' }]);
  assert.deepEqual([s.get('prospects/c1').priority, s.get('prospects/c1').owner, s.get('prospects/c1').status], [1, 'boss', 'replied']);
  await prospect.undo();
  assert.deepEqual([s.get('prospects/c1').status, s.get('prospects/c1').contacts], ['new', []]);

  const one = await s.run('admin.create_prospects', [{ category: '建商', name: '大建設', email: 'd@x.tw' }]);
  assert.equal(s.keys('prospects').length, 2);
  await one.undo();
  assert.equal(s.keys('prospects').length, 1);
  const many = await s.run('admin.create_prospects', [{ category: '建案', name: '案一', builder: '大建設' }, { category: '代銷', name: '代銷一' }]);
  assert.equal(s.keys('prospects').length, 3);
  await many.undo();
  assert.equal(s.keys('prospects').length, 1);
  const gone = await s.run('admin.delete_prospects', [{ prospectId: 'c1' }]);
  assert.equal(gone.card.irreversible, true);
  assert.equal(s.keys('prospects').length, 0);
  for (const id of ['admin.create_prospects', 'admin.delete_prospects']) await onlySuper(s, id, [{ prospectId: 'c1', category: '建商', name: 'x' }]);
});

test('寄信、標籤、範本、設定、沙盒、蒐集', async () => {
  const s = await setup2({ 'trialLeads/l2': { name: '有信', email: 'l@x.tw', status: 'new' }, 'trialLeads/l3': { name: '不聯絡', email: 'm@x.tw', tags: ['不聯絡'] }, 'systemSettings/trial': { password: 'TESTA', resetHour: 4 } });
  const mail = await s.run('admin.send_marketing_email', [{ target: '試用留資', recipientId: 'l2', subject: '邀請', content: '您好' }, { target: '試用留資', recipientId: 'l3' }]);
  assert.equal(mail.card.highRisk ?? true, true);
  assert.equal(mail.card.irreversible, true);
  assert.ok(mail.card.rows[1].blocked);
  assert.deepEqual(s.called('sendMarketingEmail')[0].data.recipients.map(r => r.email), ['l@x.tw']);

  const tag = await s.run('admin.save_marketing_tag', [{ target: '試用留資', action: '新增', name: '熱' }]);
  const tags = () => s.get('systemSettings/trialLeadTags').tags.map(t => t.name);
  assert.ok(tags().includes('熱'));
  await tag.undo();
  assert.ok(!tags().includes('熱'));

  const template = await s.run('admin.save_email_template', [{ target: '客戶開發', name: '初次', subject: '您好', content: '內容', attachmentFiles: ['doc1'] }]);
  const [templateKey] = s.keys('emailTemplates');
  assert.equal(s.get(templateKey).attachments.length, 1);
  await template.undo();
  assert.equal(s.keys('emailTemplates').length, 0);
  s.client.store.set('emailTemplates/t1', { name: '舊', subject: 's', html: '<p>h</p>', scope: 'trial', attachments: [] });
  const removed = await s.run('admin.delete_email_template', [{ templateId: 't1' }]);
  assert.equal(s.get('emailTemplates/t1'), undefined);
  await removed.undo();
  assert.equal(s.get('emailTemplates/t1').name, '舊');

  const trial = await s.run('admin.save_trial_settings', [{ resetHour: 6 }]);
  assert.deepEqual([s.get('systemSettings/trial').resetHour, s.get('systemSettings/trial').password], [6, 'TESTA']);
  assert.ok(!JSON.stringify([trial.card, trial.result]).includes('TESTA'));
  await trial.undo();
  assert.equal(s.get('systemSettings/trial').resetHour, 4);
  const settings = await s.run('admin.save_prospect_settings', [{ emailCooldownDays: 10 }]);
  assert.equal(s.get('systemSettings/prospecting').emailCooldownDays, 10);
  await settings.undo();
  assert.equal(s.get('systemSettings/prospecting').emailCooldownDays, 30);

  await s.run('admin.trial_sandbox', [{ action: '建立快照' }]);
  assert.deepEqual(s.called('snapshotTrialSandbox').map(c => c.data.dryRun), [true, false]);
  await s.run('admin.prospect_harvest', [{ action: '開始' }]);
  assert.equal(s.called('prospectHarvest')[0].data.action, 'start');
  for (const id of ['admin.send_marketing_email', 'admin.save_marketing_tag', 'admin.save_email_template', 'admin.delete_email_template', 'admin.save_trial_settings', 'admin.save_prospect_settings', 'admin.trial_sandbox', 'admin.prospect_harvest']) {
    await onlySuper(s, id, [{ target: '試用留資', action: '開始', templateId: 't1' }]);
  }
});

test('LINE AI 設定與報告上傳修復', async () => {
  const s = await setup2({ 'appointments/ap1': { unitId: 'A1', bookingType: '初驗', reportUploaded: false, status: '已完成' } });
  const g = await s.run('admin.save_line_ai_global', [{ notifyDelayMinutes: 5 }]);
  assert.equal(s.line.global.notifyDelayMinutes, 5);
  await g.undo();
  assert.equal(s.line.global.notifyDelayMinutes, 2);
  const ch = await s.run('admin.save_line_ai_channel', [{ channelId: 'chan01', joinMessage: '嗨' }]);
  assert.equal(s.line.channels[0].joinMessage, '嗨');
  await ch.undo();
  assert.equal(s.line.channels[0].joinMessage, '');
  const agent = await s.run('admin.save_line_ai_agent', [{ agentId: 'ag1', temperature: 0.2 }]);
  assert.equal(s.line.agents[0].temperature, 0.2);
  await agent.undo();
  const made = await s.run('admin.save_line_ai_agent', [{ name: '助理二' }]);
  assert.equal(s.line.agents.length, 2);
  await made.undo();
  assert.equal(s.line.agents.length, 1);
  const style = await s.run('admin.save_line_ai_style', [{ name: '專業', instruction: '專業', position: 1 }]);
  assert.equal(s.line.styles[0].name, '專業');
  await style.undo();
  assert.deepEqual(s.line.styles.map(x => x.name), ['親切']);
  const conv = await s.run('admin.update_line_ai_conversation', [{ conversationId: 'conv1', agentName: '助理一', assignedKey: 'staff' }]);
  assert.equal(s.line.conversations[0].agentId, 'ag1');
  await conv.undo();
  assert.equal(s.line.conversations[0].agentId, null);
  await s.run('admin.set_line_ai_webhook', [{ channelId: 'chan01' }]);
  await s.run('admin.save_line_ai_source', [{ action: '新增', link: 'https://drive/x', name: '型錄' }]);
  await s.run('admin.delete_line_ai_agent', [{ agentId: 'ag1' }]);
  await s.run('admin.delete_line_ai_style', [{ styleId: 'st1' }]);
  await s.run('admin.delete_line_ai_channel', [{ channelId: 'chan01' }]);
  assert.deepEqual([s.line.agents.length, s.line.styles.length, s.line.channels.length], [0, 0, 0]);
  assert.ok(!s.sent.some(d => /secret|token/i.test(Object.keys(d).join() + Object.keys(d.channel || {}).join())));
  for (const id of ['admin.save_line_ai_global', 'admin.save_line_ai_channel', 'admin.delete_line_ai_channel', 'admin.set_line_ai_webhook', 'admin.save_line_ai_agent', 'admin.delete_line_ai_agent', 'admin.save_line_ai_style', 'admin.delete_line_ai_style', 'admin.update_line_ai_conversation', 'admin.save_line_ai_source']) {
    await onlySuper(s, id, [{ channelId: 'chan01', action: '新增' }]);
  }

  await s.run('admin.fix_report_upload', [{ appointmentId: 'ap1' }]);
  assert.equal(s.get('appointments/ap1').reportUploaded, true);
  await assert.rejects(s.prepare('admin.fix_report_upload', [{ appointmentId: 'ap1' }], MGR), /管理員/);
});
