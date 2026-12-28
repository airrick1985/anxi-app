// 訂閱管理的儲存規則：訂閱管理頁（PipelineDrawer、SubscriptionManagement）與 AI 分身共用
import {
  INSTALLMENT_STEP_KEYS, STEP_LABELS, isClosed, computeDueDate, subscriptionPeriodFromCycles,
} from '@/utils/subscriptionPipeline';

// 款項請款日可設為這些步驟完成後 N 天
export const DUE_BASE_STEPS = ['signed', 'activated', 'delivered'];

// 回簽／啟用／交付日期變動：重算以該步驟為基準、尚無進度、未手動指定的預計請款日
export function recomputeDueDates(c, baseKey, ctx, clear = false) {
  c.installments = c.installments.map(inst => {
    if (inst.base !== baseKey || inst.dueDateManual || INSTALLMENT_STEP_KEYS.some(k => isClosed(inst.steps[k]))) return inst;
    return { ...inst, dueDate: clear ? '' : computeDueDate(inst, c, ctx) };
  });
  return c;
}

// 系統啟用 → 訂閱期間與人數方案
export function activationFields(userLimitTiers, newCycles, cycleId) {
  const period = subscriptionPeriodFromCycles(newCycles);
  const a = newCycles.find(c => c.id === cycleId).steps.activated;
  const tiers = (userLimitTiers || []).filter(t => t.cycleId !== cycleId);
  if (a.status === 'done') {
    tiers.push({ count: Number(a.userCount) || 0, paymentAmount: 0, paymentDate: '', startDate: a.startDate, endDate: a.endDate, cycleId });
  }
  return { startDate: period.startDate, endDate: period.endDate, userLimitTiers: tiers };
}

/** 步驟送出：skip 略過、draft 暫存、complete 完成／補登、其他為編輯 */
export function nextStepValue(original, step, action, meta) {
  if (action === 'skip') return { ...original, status: 'skipped', skipReason: step.skipReason.trim(), ...meta };
  if (action === 'draft') return { ...step, status: 'pending' };
  if (action === 'complete') return { ...step, status: 'done', skipReason: '', ...meta };
  return { ...step };
}

export function putStep(c, stepKey, instId, next, ctx) {
  if (instId) {
    c.installments = c.installments.map(i => (i.id === instId ? { ...i, steps: { ...i.steps, [stepKey]: next } } : i));
  } else {
    c.steps[stepKey] = next;
    if (DUE_BASE_STEPS.includes(stepKey) && next.status === 'done') recomputeDueDates(c, stepKey, ctx);
  }
  return c;
}

export function resetStep(c, stepKey, instId, ctx) {
  const reset = s => ({ ...s, status: 'pending', skipReason: '' });
  if (instId) {
    c.installments = c.installments.map(i => (i.id === instId ? { ...i, steps: { ...i.steps, [stepKey]: reset(i.steps[stepKey]) } } : i));
  } else {
    c.steps[stepKey] = reset(c.steps[stepKey]);
    if (DUE_BASE_STEPS.includes(stepKey)) recomputeDueDates(c, stepKey, ctx, true);
  }
  return c;
}

export function stepLogText({ stepKey, suffix, backfilled, action, skipReason, originalSkipReason }) {
  const label = STEP_LABELS[stepKey];
  if (backfilled) return `補登「${label}」${suffix}${originalSkipReason ? `（原略過：${originalSkipReason}）` : ''}`;
  if (action === 'complete') return `完成「${label}」${suffix}`;
  if (action === 'skip') return `略過「${label}」${suffix}：${skipReason}`;
  return '';
}

// 新建案的建案 ID 檢核；未啟用前可留空 (required 用於系統啟用時)
export function projectIdError(id, projectName, { projects, subscriptions, selfId = null, required = false }) {
  if (!id) return required ? '請填寫建案 ID' : '';
  if (!/^[a-zA-Z0-9]+$/.test(id)) return '建案 ID 僅能輸入半形英文及數字。';
  const project = projects.find(p => p.id === id);
  if (project && project.name !== projectName) return `此建案 ID 已被「${project.name}」使用。`;
  if (subscriptions.some(s => s.id !== selfId && s.projectId === id && s.projectName !== projectName)) {
    return '此建案 ID 已被其他建案使用。';
  }
  return '';
}

// 同建案名稱、尚未啟用且未設定 (或沿用舊暫定) ID 的其他訂閱
export const projectIdSiblings = (subscriptions, sub, oldId = '') => subscriptions.filter(s => (
  s.id !== sub.id && s.projectName === sub.projectName && !s.startDate && (!s.projectId || (oldId && s.projectId === oldId))
));
