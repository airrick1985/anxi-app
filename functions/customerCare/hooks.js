// 簽約客戶管理：其他功能發生變動時的銜接（官方 LINE 事件、綁定、退戶）
const { projectRef } = require('./db');
const threads = require('./threads');
const units = require('./units');
const settings = require('./settings');
const bindings = require('../customerLine/store');

const active = new Map();
/** 本案有沒有在使用；沒有使用的建案不儲存客戶對話 */
async function isActive(db, projectId) {
  const hit = active.get(projectId);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = !!(await projectRef(db, projectId).get()).data()?.initializedAt;
  active.set(projectId, { value, until: Date.now() + 60 * 1000 });
  return value;
}

const guard = (label, fn) => async (...args) => {
  try { return await fn(...args); } catch (e) {
    console.error(`[customerCare] ${label}失敗: ${e.message}`);
    return null;
  }
};

const onMessage = async (db, channel, event, client) => { if (await isActive(db, channel.projectId)) await threads.receive(db, channel, event, client); };

const onBound = guard('綁定後處理', async (db, channel, { unitId, profile }) => {
  if (!await isActive(db, channel.projectId)) return;
  await threads.onBound(db, channel, { unitId, profile });
  await settings.applyMenu(db, channel.projectId, profile.lineUserId, true);
});

const onBlockChange = guard('封鎖狀態更新', async (db, channel, lineUserId, blocked) => {
  if (await isActive(db, channel.projectId)) await threads.onBlockChange(db, channel, lineUserId, blocked);
});

/** 解除綁定後：這個 LINE 在本案沒有其他戶別時移除選單 */
const onUnbound = guard('解除綁定後處理', async (db, projectId, binding) => {
  if (!binding?.userHash || !await isActive(db, projectId)) return;
  const others = await threads.unitsOfThread(db, projectId, binding.userHash, binding.botUserId);
  if (others.length) return;
  const profile = await bindings.readProfile(binding);
  await settings.applyMenu(db, projectId, profile?.lineUserId, false);
});

module.exports = { isActive, onMessage, onBound, onBlockChange, onUnbound, addCloseToBatch: units.addCloseToBatch, restoreClosed: guard('復原客服狀態', units.restoreClosed) };
