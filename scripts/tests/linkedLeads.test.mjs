import test from 'node:test';
import assert from 'node:assert/strict';
import { isLinkedLead, canReportLeadClient, mergeLeadLogs, logProjectText, linkedLeadLabel } from '../../src/utils/linkedLeads.js';

const base = { id: 'a', projectId: 'p1', phone: '0911000001', assignedTo: 's1' };

test('同客戶名單：同電話、同負責銷售、不在垃圾桶；本筆、未指派、不同銷售都不算', () => {
  assert.equal(isLinkedLead(base, { id: 'b', projectId: 'p2', phone: '0911000001', assignedTo: 's1' }), true);
  assert.equal(isLinkedLead(base, { id: 'c', projectId: 'p1', phone: '0911000001', assignedTo: 's1' }), true);
  assert.equal(isLinkedLead(base, { ...base }), false);
  assert.equal(isLinkedLead(base, { id: 'b', phone: '0911000001', assignedTo: 's2' }), false);
  assert.equal(isLinkedLead(base, { id: 'b', phone: '0911000001', assignedTo: 's1', isDeleted: true }), false);
  assert.equal(isLinkedLead({ ...base, assignedTo: '' }, { id: 'b', phone: '0911000001', assignedTo: '' }), false);
  assert.equal(isLinkedLead({ ...base, phone: '' }, { id: 'b', phone: '', assignedTo: 's1' }), false);
});

test('回報權限與後端相同：管理員、該建案櫃台、負責的銷售', () => {
  const lead = { projectId: 'p2', assignedTo: 's1' };
  assert.equal(canReportLeadClient({ key: 'x', roles: ['系統管理員'] }, lead), true);
  assert.equal(canReportLeadClient({ key: 'x', permissions: { p2: { systems: ['客資系統-櫃台'] } } }, lead), true);
  assert.equal(canReportLeadClient({ key: 's1', permissions: { p2: { systems: ['客資系統-銷售'] } } }, lead), true);
  assert.equal(canReportLeadClient({ key: 's2', permissions: { p2: { systems: ['客資系統-銷售'] } } }, lead), false);
  assert.equal(canReportLeadClient({ key: 's1', permissions: { p1: { systems: ['客資系統-銷售'] } } }, lead), false);
  assert.equal(canReportLeadClient({ key: 's1', roles: ['系統管理員'] }, { ...lead, isDeleted: true }), false);
});

test('合併時間軸：同一次同步只顯示一筆並列出所有建案，依時間新到舊', () => {
  const t = ms => ({ toMillis: () => ms });
  const merged = mergeLeadLogs([
    { id: 'a1', projectName: 'A建案', status: '未接', syncGroupId: 'g1', createdAt: t(200), note: 'A' },
    { id: 'a0', projectName: 'A建案', status: '空號', createdAt: t(100) },
    { id: 'b1', projectName: 'B建案', status: '未接', syncGroupId: 'g1', syncedFromLeadId: 'a', syncedFromProjectName: 'A建案', createdAt: t(200), note: 'A' },
    { id: 'b0', projectName: 'B建案', status: '不考慮', createdAt: t(300) },
  ]);
  assert.deepEqual(merged.map(log => log.id), ['b0', 'a1', 'a0']);
  assert.deepEqual(merged[1].projectNames, ['A建案', 'B建案']);
  assert.equal(logProjectText(merged[1]), 'A建案、B建案');
});

test('合併時間軸：本筆是同步副本時改顯示來源那筆；看不到來源時註明同步自', () => {
  const t = ms => ({ toMillis: () => ms });
  const copy = { id: 'b1', projectName: 'B建案', syncGroupId: 'g1', syncedFromLeadId: 'a', syncedFromProjectName: 'A建案', createdAt: t(1), createdBy: '副本' };
  const [merged] = mergeLeadLogs([copy, { id: 'a1', projectName: 'A建案', syncGroupId: 'g1', createdAt: t(1), createdBy: '原始' }]);
  assert.equal(merged.id, 'a1');
  assert.deepEqual(merged.projectNames, ['B建案', 'A建案']);
  const [alone] = mergeLeadLogs([copy]);
  assert.equal(logProjectText(alone), 'B建案（同步自 A建案）');
});

test('標籤：本案另一筆顯示「本案」', () => {
  assert.equal(linkedLeadLabel({ projectId: 'p1' }, 'p1', 'A建案'), '本案');
  assert.equal(linkedLeadLabel({ projectId: 'p2', projectName: 'B' }, 'p1', 'B建案'), 'B建案');
});
