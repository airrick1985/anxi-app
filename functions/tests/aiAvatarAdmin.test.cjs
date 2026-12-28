// AI 分身：後台管理查詢工具與提案限制
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, readLog, dumpAvatar } = require('./helpers/avatarHarness.cjs');
const agent = require('../aiAvatar/agent');
const proposals = require('../aiAvatar/core/proposals');
const domain = require('../aiAvatar/domains/admin');

const quiet = { error: console.error, warn: console.warn };
console.error = () => {}; console.warn = () => {};
test.after(() => Object.assign(console, quiet));

const AI = 'AI 分身';
const MANAGE = '人員管理';
const seed = {
  'users/staff': { name: '小陳', roles: ['業務'], email: 'a@x.tw', companyName: '甲', password: 'secret', lineId: 'U1' },
  'users/gone': { name: '離職', roles: [], password: 'secret', disabled: true },
  'userPermissions/staff': { permissions: { p1: { projectName: '測試一', systems: ['銷控系統'] } } },
  'userPermissions/gone': { permissions: { p2: { projectName: '測試二', systems: ['銷控系統'] } } },
  'roles/系統管理員': { name: '系統管理員', grantableRoles: ['業務'], fieldPermissions: { UserManagement: { name: 'RU' } } },
  'roles/業務': { name: '業務' },
  'systemFunctions/sales': { name: '銷控系統', quotaPerProject: { p1: 1 } },
  'systemFunctions/users': { name: MANAGE },
  'systemFunctions/ai': { name: AI },
  'subscriptions/S1': {
    projectName: '測試一', projectId: 'p1', systemFunction: '銷控系統', startDate: '2020-01-01', endDate: '2099-12-31', contactName: '王',
    attachments: [{ name: '合約.pdf' }], userLimitTiers: [{ count: 3, startDate: '2020-01-01', endDate: '2099-12-31' }],
  },
  'sms_reports/r1': { subject: '測試一 通知', status: 100, charge: 1, name: '客甲', mobile: '0911', receivedAt: '2026-12-01T00:00:00Z' },
  'sms_reports/r2': { subject: '別案', status: 100, charge: 1, name: '客乙', mobile: '0922', receivedAt: '2026-12-02T00:00:00Z' },
  'announcements/a1': { projectId: 'p1', title: '公告甲', content: '內容', targets: ['sales'], active: true },
  'announcements/a2': { projectId: 'p1', title: '停用公告', content: '內容', targets: ['sales'], active: false },
  'trialLeads/l1': { name: '試用者', status: 'new', tags: [] },
  'prospects/c1': { name: '名單甲', category: 'builder', status: 'new', contacts: [{ email: 'c@x.tw' }] },
  'backupJobs/j1': { jobName: '每日備份', jobType: 'backup', targetCollection: 'users' },
  'lineAiChannels/c1': { name: '官方一', channelSecret: 'zzz', channelAccessToken: 'yyy' },
  'lineAiConversations/v1': { type: 'user', name: '王先生' },
  'systemSettings/trial': { accountKey: 'TESTA', password: 'trial-pw' },
  'systemSettings/trialLeadTags': { tags: [{ name: '熱', color: 'red' }] },
  'emailTemplates/t1': { name: '初次', subject: '您好', scope: 'trial' },
  'households/h1': { projectId: 'p1', unitId: 'A1', inspectionReportUrl: ['u'] },
  'appointments/ap1': { projectId: 'p1', unitId: 'A1', bookingType: '初驗', reportUploaded: false, status: '已完成', bookingCode: 'B1' },
};

const harness = () => createHarness({ domains: [domain], seed })
  .user('boss', { roles: ['超級管理員'], permissions: { p1: [AI, MANAGE, '銷控系統', '訂閱查詢'], p2: [AI, MANAGE] } })
  .user('mgr', { permissions: { p1: [AI, MANAGE, '銷控系統'], p2: [AI] } })
  .user('sys', { roles: ['系統管理員'], permissions: { p1: [AI, MANAGE] } })
  .user('plain', { permissions: { p1: [AI, '銷控系統'] } });

const P1 = { projectId: 'p1' };
const denied = async (h, key, name, args = {}, data = P1) => assert.match((await h.tool(key, name, args, data)).error || '', /沒有/, `${key} ${name}`);
const json = JSON.stringify;

test('人員清單：範圍、欄位權限、不含密碼與 LINE ID', async () => {
  const h = harness();
  const boss = await h.tool('boss', 'admin_find_users');
  assert.ok(['小陳', '離職'].every(n => boss.all.some(r => r.姓名 === n)));
  assert.ok(!/secret|U1/.test(json(boss.all)));
  assert.deepEqual((await h.tool('boss', 'admin_find_users', { status: '已停用' })).all.map(r => r.姓名), ['離職']);
  const mgr = await h.tool('mgr', 'admin_find_users');
  assert.ok(mgr.all.some(r => r.姓名 === '小陳'));
  assert.ok(!mgr.all.some(r => r.姓名 === '離職'));
  assert.ok(!mgr.all.some(r => '角色' in r));
  await denied(h, 'plain', 'admin_find_users');
});

test('系統權限與可授權項目', async () => {
  const h = harness();
  const who = await h.tool('mgr', 'admin_user_permissions', { system: '銷控系統' });
  assert.ok(who.all.some(r => r.姓名 === '小陳' && r.建案編號 === 'p1'));
  const options = await h.tool('mgr', 'admin_permission_options', { system: '銷控系統' });
  const row = options.all.find(r => r.建案編號 === 'p1');
  assert.deepEqual([row.可授予, row.名額上限], ['是', 1]);
  assert.ok(row.已使用 >= 1);
  await denied(h, 'plain', 'admin_user_permissions', { system: '銷控系統' });
  await denied(h, 'plain', 'admin_permission_options');
});

test('超級管理員專用查詢：內容正確、他人被拒、不含金鑰與密碼', async () => {
  const h = harness();
  const roles = await h.tool('boss', 'admin_roles');
  assert.ok(roles.all.some(r => r.角色 === '業務'));
  const subs = await h.tool('boss', 'admin_subscriptions');
  const s1 = subs.all.find(r => r.訂閱編號 === 'S1');
  assert.deepEqual([s1.使用者上限, s1.狀態], [3, '啟用中']);
  const flow = await h.tool('boss', 'admin_subscriptions', { detail: '流程' });
  assert.ok(flow.all.some(r => r.訂閱編號 === 'S1' && r.類別 === '步驟' && r.項目 === '報價'));
  assert.ok(flow.all.some(r => r.類別 === '附件' && r.項目 === '合約.pdf'));
  assert.ok((await h.tool('boss', 'admin_trial_leads')).all.some(r => r.姓名 === '試用者'));
  assert.equal((await h.tool('boss', 'admin_trial_leads', { kind: '標籤' })).all[0].名稱, '熱');
  assert.equal((await h.tool('boss', 'admin_trial_leads', { kind: '範本' })).all[0].範本編號, 't1');
  const trial = await h.tool('boss', 'admin_trial_leads', { kind: '設定' });
  assert.equal(trial.all[0].試用帳號, 'TESTA');
  assert.ok(!json(trial.all).includes('trial-pw'));
  const prospect = (await h.tool('boss', 'admin_prospects')).all.find(r => r.編號 === 'c1');
  assert.deepEqual([prospect.類型, prospect.Email], ['建商', 'c@x.tw']);
  assert.equal((await h.tool('boss', 'admin_prospects', { kind: '設定' })).all[0].冷卻天數, 30);
  assert.ok((await h.tool('boss', 'admin_backups')).all.some(r => r.任務編號 === 'j1'));
  const line = await h.tool('boss', 'admin_line_ai_settings');
  assert.ok(line.all.some(r => r.編號 === 'c1'));
  assert.ok(!/zzz|yyy/.test(json(line.all)));
  assert.ok((await h.tool('boss', 'admin_line_ai_settings', { kind: '對話' })).all.some(r => r.編號 === 'v1'));
  for (const key of ['sys', 'mgr']) {
    for (const name of ['admin_roles', 'admin_subscriptions', 'admin_trial_leads', 'admin_prospects', 'admin_backups', 'admin_line_ai_settings']) await denied(h, key, name);
  }
});

test('訂閱狀態、建案、簡訊、公告、報告上傳檢查', async () => {
  const h = harness();
  assert.ok((await h.tool('boss', 'admin_subscription_status', {}, P1)).all.some(r => r.系統功能 === '銷控系統'));
  await denied(h, 'mgr', 'admin_subscription_status');
  assert.equal((await h.tool('sys', 'admin_projects', {}, P1)).all[0].建案編號, 'p1');
  await denied(h, 'mgr', 'admin_projects');
  const all = (await h.tool('boss', 'admin_sms_reports')).all;
  assert.ok(['客甲', '客乙'].every(n => all.some(r => r.姓名 === n)));
  assert.ok(!(await h.tool('sys', 'admin_sms_reports')).all.some(r => r.姓名 === '客乙'));
  await denied(h, 'mgr', 'admin_sms_reports');
  assert.equal((await h.tool('mgr', 'admin_announcements', {}, P1)).all.filter(r => ['a1', 'a2'].includes(r.公告編號)).length, 2);
  h.user('viewer', { permissions: { p1: [AI, '報價系統'] } });
  assert.ok(!(await h.tool('viewer', 'admin_announcements', {}, P1)).all?.length);
  assert.ok((await h.tool('sys', 'admin_report_upload_check', {}, P1)).all.some(r => r.預約編號 === 'ap1'));
  await denied(h, 'mgr', 'admin_report_upload_check');
});

test('提案限制：越權一律擋下，停用啟用屬高風險', async () => {
  const h = harness();
  const fails = async (key, op, item, pattern, data = P1) => {
    const r = await h.propose(key, op, [item], data);
    assert.ok(!r.proposal, `${key} ${op} 不該建立預覽卡`);
    assert.match(json([r.error, r.details]), pattern, `${key} ${op}`);
  };
  await fails('mgr', 'admin.set_permissions', { phone: 'mgr', project: 'p1', add: [AI] }, /自己/);
  await fails('mgr', 'admin.set_permissions', { phone: 'staff', project: 'p2', add: [MANAGE] }, /管理範圍|權限/);
  await fails('mgr', 'admin.set_permissions', { phone: 'staff', project: 'p1', add: ['不存在'] }, /不可授予/);
  await fails('sys', 'admin.set_roles', { phone: 'staff', add: ['超級管理員'] }, /不可指派/);
  await fails('sys', 'admin.set_roles', { phone: 'sys', add: ['業務'] }, /自己/);
  await fails('mgr', 'admin.set_roles', { phone: 'staff', add: ['業務'] }, /沒有|管理員/);
  await fails('mgr', 'admin.set_account_status', { phone: 'staff', status: '停用' }, /沒有|管理員/);
  await fails('sys', 'admin.delete_subscription', { subscriptionId: 'S1' }, /沒有|管理員/);
  await fails('mgr', 'admin.update_user', { phone: 'staff', email: 'b@x.tw' }, /Email/);
  await fails('mgr', 'admin.create_user', { phone: '0900', name: '新人', permissions: [{ project: 'p1', systems: ['銷控系統'] }] }, /密碼/);
  for (const [op, item] of [
    ['admin.set_password', { phone: 'staff' }], ['admin.rename_role', { role: '業務', newName: 'x' }], ['admin.subscription_step', { subscriptionId: 'S1', step: '報價', action: '完成' }],
    ['admin.run_delete_job', { jobId: 'j1' }], ['admin.send_marketing_email', { target: '試用留資', recipientId: 'l1' }], ['admin.save_line_ai_global', { notifyDelayMinutes: 1 }],
  ]) {
    const r = await h.propose('mgr', op, [item], P1);
    assert.ok(!r.proposal, op);
  }
  const off = await h.propose('boss', 'admin.set_account_status', [{ phone: 'staff', status: '停用' }], P1);
  assert.equal(off.proposal.risk, 'high');
});

test('密碼不進對話紀錄：確認與完成後一律遮蔽', async () => {
  for (const [op, item] of [
    ['admin.create_user', { phone: '0900', name: '新人', permissions: [{ project: 'p1', systems: [AI] }] }],
    ['admin.set_password', { phone: 'staff' }],
  ]) {
    const h = harness();
    const { proposal, error, details } = await h.propose('boss', op, [item], P1);
    assert.ok(proposal, `${op} ${error} ${json(details)}`);
    // 前端預覽後使用者在卡片上輸入密碼
    const rows = [{ key: 'x', title: '新人', fields: [{ key: 'password', label: op === 'admin.create_user' ? '初始密碼' : '新密碼', before: null, after: 'Pa55-word' }] }];
    const proposalId = proposal.proposalId || proposal.id;
    await proposals.authorize(await h.context('boss'), { proposalId, rows, password: 'pw' });
    await agent.handleComplete(await h.context('boss'), { proposalId, result: { status: 'success', applied: ['完成'], failed: [], rows } });
    const leaked = [...h.store].filter(([k]) => !k.startsWith('users/')).filter(([, v]) => json(v).includes('Pa55-word')).map(([k]) => k);
    assert.deepEqual(leaked, []);
    assert.ok(!(await dumpAvatar(h.store)).includes('Pa55-word'), '解密後也不可有密碼');
    assert.ok(json((await readLog(h.store, proposalId)).rows).includes('•••'));
  }
});
