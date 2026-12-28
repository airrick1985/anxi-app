// 請佣／獎金工作台的草稿邏輯（自 CommissionWorkbench.vue 抽出，工作台與 AI 助理共用）
// ctx 的 entries／refunds／plan 等皆為 ref 形式（{ value }），元件傳 ref，其他呼叫端傳一般物件即可
import { computePlanFinance, defaultPriceSource, defaultManualFloor, isNonGeneralContract } from '@/utils/commissionPlans';
import { refundableRecordsByUnit, buildRefundEntryPlan } from '@/components/commission/refundEntry';
import { normalizeSalesNames } from '@/utils/commissionDraftRecords';
import {
  calcUnitBonus, computeUnitFinance, resolveCommPct, money, toNum, evenShares, matchesRolePositions, isHandoverCategory,
  resolveSplitMode, categoryDefaultPersons, basisMethodOf, feeTimingOf,
} from '@/utils/commissionCalculation';
import { classifySalesStatus } from '@/utils/salesStatusGroups';
import { listFeeGiftEntries } from '@/utils/unitFeeGifts';
import { bonusSegments, segmentForDate, segmentId, segmentLabel } from '@/utils/bonusSegments';

/** 可請佣的戶別：已成交且有簽約日；配套方案另需配套價低於總價 */
export function isEligibleUnit(u, plan, parkings) {
  return classifySalesStatus(u.salesStatus_backend) === 'deal' && !!u.payment_contract_date
    && (plan.priceBasis !== 'package' || (isNonGeneralContract(u) && Number(u.price_package_deal) > 0 && computeUnitFinance(u, parkings).dealTotal > Number(u.price_package_deal)));
}

export function createCommissionDraft({
  props, plan, entries, refunds, personProfiles, isBonus, enabledCategories, refundLabel,
  summaryPeriod, bonusDate, claimPeriod, claimDate, selectedId = { value: null }, toast,
}) {
  let seq = 0;
  const refundableByUnit = { get value() { return refundableRecordsByUnit(props.records, isBonus.value); } };

  // ---------- 已請比例（ledger + 本場已送出即時更新由父層 refresh） ----------
  function claimedPctOf(unitId) {
    return Math.round(toNum(props.ledgers[unitId]) * 10) / 10;
  }

  /** 該戶「請佣」已請比例合計（未作廢、未退佣的請佣紀錄）；獎金編輯用來提醒請佣不足 100% */
  function unitClaimedPct(unitId) {
    const sum = props.claimRecords
      .filter(r => r.unitId === unitId && r.status === 'active' && r.type !== 'refund' && !r.refundedBy)
      .reduce((s, r) => s + toNum(r.ratioPct), 0);
    return Math.round(sum * 100) / 100;
  }

  /** 同一戶在本批退佣／退獎金卡片要退回的比例合計（送出時先回溯，該戶可再請）；拉回編輯的退佣扣掉原退回比例 */
  function pendingRefundPct(unitId) {
    return refunds.value.filter(e => e.unitId === unitId).reduce((s, e) => s + toNum(refundPlan(e).refundRatioPct) - toNum(e.replaceRatioPct), 0);
  }

  /** 扣掉本批退佣後的已請比例 */
  function effectiveClaimedPct(unitId) {
    return Math.max(0, Math.round((claimedPctOf(unitId) - pendingRefundPct(unitId)) * 10) / 10);
  }

  /**
   * 卡片實際適用的已請比例：先扣掉同一戶本批退佣與所有拉回編輯原紀錄的比例（送出時回溯／作廢），
   * 再加上同一戶其他卡片的本次比例（同批送出同戶多筆時，與後端 ledger 驗證一致）。
   */
  function entryClaimedPct(e) {
    const siblings = entries.value.filter(x => x.unitId === e.unitId);
    const replaced = siblings.reduce((s, x) => s + toNum(x.replaceRatioPct), 0);
    const others = siblings.filter(x => x !== e).reduce((s, x) => s + toNum(x.ratioPct), 0);
    return Math.max(0, Math.round((effectiveClaimedPct(e.unitId) - replaced + others) * 10) / 10);
  }

  // ---------- 建立退佣卡片 ----------
  function addRefund(unitId) {
    const candidates = (refundableByUnit.value[unitId] || []).slice();
    if (!candidates.length) return;
    refunds.value.push({
      id: `r${seq++}`,
      kind: 'refund',
      unitId,
      unit: props.households.find(u => u.unitId === unitId) || null,
      period: isBonus.value ? (Number(summaryPeriod.value) || props.nextPeriod) : claimPeriod.value,
      requestDate: isBonus.value ? bonusDate.value : claimDate.value,
      reason: '買方解約',
      note: '',
      refundRatioPct: null,   // 本次退回比例（null＝已勾選來源比例合計，即全額退回）
      includeKeep: false,
      refundBonus: isBonus.value,   // 退獎金：只追回獎金明細；請佣的退佣不追回獎金（各自獨立）
      candidates,
      selectedIds: candidates.map(r => r.id),
      people: null,           // 逐人調整（null＝原數反向）
      collapsed: true,
    });
    selectedId.value = refunds.value[refunds.value.length - 1].id;
  }

  /** 拉回編輯退佣：來源＝該戶可退回紀錄＋原本由此退佣退回的紀錄，預帶原設定，送出時覆寫原退佣紀錄 */
  function addRefundFromRecord(record) {
    const own = new Set((record.sourceRecordIds || []).map(String));
    const candidates = [
      ...(refundableByUnit.value[record.unitId] || []),
      ...props.records.filter(r => own.has(r.id) && r.status === 'active' && r.refundedBy === record.id),
    ].sort((a, b) => toNum(a.period) - toNum(b.period));
    const selectedIds = candidates.filter(r => own.has(r.id)).map(r => r.id);
    if (!selectedIds.length) return false;
    const refundPct = toNum(record.refundRatioPct ?? -toNum(record.ratioPct));
    const fullPct = candidates.filter(r => own.has(r.id)).reduce((s, r) => s + toNum(r.ratioPct), 0);
    refunds.value.push({
      id: `r${seq++}`,
      kind: 'refund',
      unitId: record.unitId,
      unit: props.households.find(u => u.unitId === record.unitId) || null,
      period: claimPeriod.value,
      requestDate: claimDate.value,
      reason: String(record.reason || ''),
      note: String(record.note || ''),
      refundRatioPct: Math.abs(refundPct - fullPct) < 0.0001 ? null : refundPct,
      includeKeep: !!record.includeKeep,
      refundBonus: false,
      candidates,
      selectedIds,
      people: null,
      collapsed: false,
      replaceRecordId: record.id,
      replaceRatioPct: -toNum(record.ratioPct),   // 原退回比例（已請比例顯示時先加回）
    });
    selectedId.value = refunds.value[refunds.value.length - 1].id;
    return true;
  }

  function refundPlan(e) {
    return buildRefundEntryPlan(e, props.bonusRecords);
  }

  function refundIssueCount(e) {
    return (e.selectedIds.length ? 0 : 1) + (toNum(e.period) > 0 ? 0 : 1) + (e.selectedIds.length ? refundPlan(e).errors.length : 0);
  }

  // ---------- 建立戶別卡片 ----------
  function personKeyOf(p) { return p.phone || `ext:${p.name}`; }

  /** profile 鍵：一人多段進退場時以「電話@進場日」區分，同段的戶共用一組費率；單段沿用電話 */
  function profileKeyFor(personKey, contractDate) {
    const p = props.personnel.find(x => personKeyOf(x) === personKey);
    const segs = bonusSegments(p?.bonusConfig);
    if (segs.length <= 1) return personKey;
    return `${personKey}@${segmentId(segmentForDate(segs, contractDate).segment)}`;
  }

  function ensureProfile(personKey, name, contractDate, rates = null) {
    const key = profileKeyFor(personKey, contractDate);
    if (personProfiles[key]) return;
    const p = props.personnel.find(x => personKeyOf(x) === personKey || x.name === name);
    const segs = bonusSegments(p?.bonusConfig);
    const seg = segmentForDate(segs, contractDate).segment || {};
    personProfiles[key] = {
      name: p?.name || name,
      role: (p?.positions || []).join('、'),
      keepPct: toNum(seg.keepPct),
      taxPct: toNum(seg.taxPct),
      nhiPct: toNum(seg.nhiPct),
      remark: '',
      segmentLabel: segs.length > 1 ? segmentLabel(seg) : '',
      sourceProjectId: props.projectId,
      sourceProjectName: props.projectName,
    };
    // 獎金類別「預設人員」的扣款比例覆寫（設定頁有填者優先）
    if (rates) ['keepPct', 'taxPct', 'nhiPct'].forEach(k => { if (rates[k] !== undefined) personProfiles[key][k] = toNum(rates[k]); });
  }

  /** 本戶參與人員的 profile（personKey → 依簽約日解析的段落費率） */
  function entryProfiles(e) {
    const map = {};
    const contractDate = e.unit?.payment_contract_date;
    Object.values(e.categories).forEach(c => c.allocations.forEach(a => {
      const prof = personProfiles[profileKeyFor(a.personKey, contractDate)] || personProfiles[a.personKey];
      if (prof) map[a.personKey] = prof;
    }));
    return map;
  }

  function evenAlloc(persons) {
    const allocations = persons.map(p => ({
      personKey: p.personKey,
      name: p.name,
      sourceProjectId: props.projectId,
      sourceProjectName: props.projectName,
      isExternal: !!p.isExternal,
      mode: 'pct',
      sharePct: 0,
      lockedAmount: null,
    }));
    const shares = evenShares(allocations.length);
    allocations.forEach((a, i) => { a.sharePct = shares[i]; });
    return allocations;
  }

  /**
   * 加入戶別卡片。
   * @param {string} unitId
   * @param {object|null} fromRecord - 拉回編輯：以既有請佣紀錄預帶所有設定與人員分配，送出時取代該紀錄
   * @param {Array} bonusRows - 該紀錄的獎金明細（帶回每人扣款比例／備註）
   */
  function addUnit(unitId, fromRecord = null, bonusRows = []) {
    const unit = props.households.find(u => u.unitId === unitId);
    if (!unit) return false;
    if (unit.noCommission === true && !fromRecord) return false; // 銷控標記「不可請佣」者不可加入（請佣與獎金皆同）
    // 沿用先前紀錄的價格來源／房屋底價時，排除已退佣與「本批正在退佣」的紀錄：
    // 退戶後重新請佣（新買方／新價格）一律以銷控目前資料為準，不沿用退戶前的歷史紀錄
    const refundingIds = new Set(refunds.value.flatMap(e => e.selectedIds || []));
    const previous = props.records.filter(r => r.unitId === unitId && r.status === 'active' && r.type !== 'refund' && !r.refundedBy && !refundingIds.has(r.id))
      .slice().sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) || Number(b.period) - Number(a.period))
      .find(r => r.snapshot?.priceSource);
    const priceSource = previous?.snapshot?.priceSource || defaultPriceSource(unit, plan.value);
    const manualFloor = previous?.snapshot?.manualFloor ?? defaultManualFloor(unit, computeUnitFinance(unit, props.parkings).parkFloor, priceSource);
    const claimed = effectiveClaimedPct(unitId);   // 扣掉本批退佣後的已請比例

    // 團獎案場：拉回編輯沿用原紀錄；新增戶別預設勾選目前所在建案（需在建案設定的團獎分組中）
    const teamSiteKeys = Array.isArray(fromRecord?.teamSiteKeys)
      ? [...fromRecord.teamSiteKeys]
      : ((props.settings.teamGroups || []).some(g => g.key === props.projectId) ? [props.projectId] : []);

    const categories = {};
    enabledCategories.value.forEach(cat => {
      let allocations = [];
      const defaultPersons = categoryDefaultPersons(cat, props.personnel);
      if (defaultPersons.length) {
        // 設定頁指定「預設人員」：不看對應職務／團獎分組，直接帶入這些人並均分
        defaultPersons.forEach(dp => ensureProfile(dp.personKey, dp.name, unit.payment_contract_date, dp.rates));
        allocations = evenAlloc(defaultPersons);
      } else if (cat.mode === 'individual') {
        const names = normalizeSalesNames(unit.salesperson);
        const persons = names.map(nm => {
          const p = props.personnel.find(x => x.name === nm);
          const personKey = p ? personKeyOf(p) : `ext:${nm}`;
          ensureProfile(personKey, nm, unit.payment_contract_date);
          return { personKey, name: nm, isExternal: !p };
        });
        allocations = evenAlloc(persons);
      } else if (cat.mode === 'role') {
        const pool = props.personnel.filter(p => matchesRolePositions(p.positions, cat.rolePositions));
        if (pool.length === 1) {
          const personKey = personKeyOf(pool[0]);
          ensureProfile(personKey, pool[0].name, unit.payment_contract_date);
          allocations = evenAlloc([{ personKey, name: pool[0].name }]);
        }
      } else if (cat.mode === 'team' && teamSiteKeys.length) {
        // 團隊類別：依預設勾選的團獎案場 + 簽約日進退場資格帶入人員（與卡片切換案場的邏輯相同）
        const persons = props.personnel.filter(p => {
          const { segment: seg, matched } = segmentForDate(bonusSegments(p?.bonusConfig), unit.payment_contract_date);
          const groups = Array.isArray(seg?.teamGroupKeys) ? seg.teamGroupKeys : [];
          const inSite = groups.some(g => teamSiteKeys.includes(g));
          const roleOk = (cat.rolePositions || []).length ? matchesRolePositions(p.positions, cat.rolePositions) : true;
          return inSite && matched && roleOk;
        }).map(p => {
          const personKey = personKeyOf(p);
          ensureProfile(personKey, p.name, unit.payment_contract_date);
          return { personKey, name: p.name };
        });
        allocations = evenAlloc(persons);
      }
      categories[cat.key] = {
        key: cat.key,
        label: cat.label,
        mode: cat.mode,
        ratePct: toNum(cat.ratePct),
        sourceCatKey: cat.sourceCatKey || '',   // 提撥類別的來源類別（其他類別為空）
        enabled: true,                          // 提撥類別：本戶是否提撥（工作台可關閉）
        splitMode: resolveSplitMode(props.settings, cat),   // 均分尾差處理（建案設定；隨紀錄快照）
        allocMode: cat.allocMode === 'each' ? 'each' : 'even',   // 分配方式：均分／單獨（設定頁預設；卡片可改自訂）
        allocations,                            // 提撥類別不分配人員，恆為空
      };
    });

    // 拉回編輯：以原紀錄覆蓋類別分配與每人扣款比例
    if (fromRecord) {
      Object.keys(categories).forEach(key => {
        const rc = fromRecord.categories?.[key];
        if (!rc) return;
        categories[key].allocations = JSON.parse(JSON.stringify(rc.allocations || []));
        categories[key].ratePct = toNum(rc.ratePct);
        if (rc.enabled !== undefined) categories[key].enabled = rc.enabled !== false;
        if (rc.splitMode) categories[key].splitMode = rc.splitMode;
        if (rc.allocMode) categories[key].allocMode = rc.allocMode;
        if (rc.sourceCatKey) categories[key].sourceCatKey = rc.sourceCatKey;
      });
      (bonusRows || []).filter(b => b.commissionRecordId === fromRecord.id).forEach(b => {
        personProfiles[profileKeyFor(b.personKey, unit.payment_contract_date)] = {
          name: b.name, role: b.role || '',
          keepPct: toNum(b.keepPct), taxPct: toNum(b.taxPct), nhiPct: toNum(b.nhiPct),
          remark: '', segmentLabel: '',
          sourceProjectId: b.sourceProjectId || props.projectId,
          sourceProjectName: b.sourceProjectName || '',
        };
      });
    }
    // 獎金基準（佣金比例／介紹費／保留款）取該戶最近一筆「未退佣」的請佣紀錄；已退佣者不再沿用
    const basis = fromRecord || (isBonus.value ? props.claimRecords.filter(r => r.unitId === unitId && r.status === 'active' && r.type !== 'refund' && !r.refundedBy).slice().sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) || toNum(b.period) - toNum(a.period))[0] : null);
    const snap = (fromRecord || basis)?.snapshot || {};

    entries.value.push({
      id: `e${seq++}`,
      unitId,
      unit,
      priceSource: fromRecord ? (snap.priceSource || priceSource) : priceSource,
      manualFloor: fromRecord ? (snap.manualFloor ?? manualFloor) : manualFloor,
      note: fromRecord ? String(fromRecord.note || '') : (isNonGeneralContract(unit) ? String(unit.contractType).trim() : ''),   // 請佣備註：非一般合約先帶合約方式
      get finance() { return computePlanFinance(unit, props.parkings, plan.value, this); },
      period: isBonus.value ? (Number(summaryPeriod.value) || props.nextPeriod) : claimPeriod.value,
      requestDate: isBonus.value ? bonusDate.value : claimDate.value,
      ratioPct: fromRecord ? toNum(fromRecord.ratioPct) : Math.max(0, Math.round((100 - claimed) * 10) / 10),
      commPct: basis?.commPct != null ? toNum(basis.commPct) : resolveCommPct(props.settings, !!unit.isPreferredPayment),
      keepPct: basis?.keepPct != null ? toNum(basis.keepPct) : toNum(props.settings.defaultKeepPct),
      partyAFee: toNum(basis?.partyAFee),
      partyBFee: toNum(basis?.partyBFee),
      // 介紹費／贈品逐筆帶入 A／B 的選擇（沿用基準紀錄；已刪除的明細不保留）
      feePicks: sanitizeFeePicks(basis?.feePicks, unit),
      // 基準法：請佣基準／介紹費 B 時機隨請佣紀錄（獎金模式唯讀）；獎金基準可於獎金編輯依當期改選；無紀錄採方案設定預設
      claimBasisMethod: basisMethodOf(basis?.claimBasisMethod) || basisMethodOf(props.settings.claimBasisMethod) || 'lower',
      partyBFeeTiming: feeTimingOf(basis?.partyBFeeTiming) || feeTimingOf(props.settings.partyBFeeTiming) || 'before',
      bonusBasisMethod: basisMethodOf(fromRecord?.bonusBasisMethod) || basisMethodOf(basis?.bonusBasisMethod) || basisMethodOf(props.settings.bonusBasisMethod) || 'deal',
      teamSiteKeys,
      categories,
      collapsed: !fromRecord,
      replaceRecordId: fromRecord?.id || null,
      replaceLegacyBonus: isBonus.value && !!fromRecord && fromRecord.submissionType !== 'bonus',        // 拉回編輯：送出時取代此原紀錄
      replaceRatioPct: fromRecord ? toNum(fromRecord.ratioPct) : 0,   // 原紀錄比例（已請比例顯示時先扣除）
    });
    selectedId.value = entries.value[entries.value.length - 1].id;
    return true;
  }

  /**
   * 拉回編輯：把已送出的請佣紀錄載回工作台（每筆一張卡片，預帶原設定），送出時取代原紀錄。
   * 同一戶同期有多筆紀錄時每筆各一張卡片；已載回的同一筆、找不到戶別資料者略過並提示。
   * 請佣的退佣紀錄載回成退佣卡片，送出時直接覆寫原退佣紀錄（含追回獎金明細、無來源紀錄者不可拉回）。
   */
  function loadFromRecords(records, bonusRows = []) {
    const skipped = [];
    let added = 0;
    if (!entries.value.length && !refunds.value.length) {
      const first = (records || []).find(r => r && r.status === 'active' && (r.type !== 'refund' || !isBonus.value));
      if (first) {
        if (isBonus.value) {
          if (toNum(first.period) > 0) summaryPeriod.value = toNum(first.period);
          if (first.requestDate) bonusDate.value = first.requestDate;
        } else {
          if (toNum(first.period) > 0) claimPeriod.value = toNum(first.period);
          if (first.requestDate) claimDate.value = first.requestDate;
        }
      }
    }
    (records || []).forEach(r => {
      if (r?.type === 'refund' && r.status === 'active' && !isBonus.value) {
        if (refunds.value.some(e => e.replaceRecordId === r.id)) { skipped.push(`${r.unitId}（已在工作台）`); return; }
        if (bonusRows.some(b => b.commissionRecordId === r.id && b.status !== 'voided')) { skipped.push(`${r.unitId}（退佣含追回獎金）`); return; }
        if (addRefundFromRecord(r)) added++;
        else skipped.push(`${r.unitId}（找不到退佣來源紀錄）`);
        return;
      }
      if (!r || r.status !== 'active' || r.type === 'refund' || (isBonus.value ? r.bonusRefundedBy : r.refundedBy)) { skipped.push(`${r?.unitId || '?'}（不可拉回）`); return; }
      if (entries.value.some(e => e.replaceRecordId === r.id)) { skipped.push(`${r.unitId}（已在工作台）`); return; }
      if (!props.households.find(u => u.unitId === r.unitId)) { skipped.push(`${r.unitId}（找不到戶別資料）`); return; }
      if (addUnit(r.unitId, r, bonusRows)) added++;
    });
    if (added) toast.info(`已拉回 ${added} 筆，修改後送出會取代原紀錄`);
    if (skipped.length) toast.warning(`略過：${skipped.join('、')}`);
    return added;
  }

  /** 介紹費／贈品帶入選擇：只保留該戶現有明細、值為 A 或 B */
  function sanitizeFeePicks(picks, unit) {
    const ids = new Set(listFeeGiftEntries(unit).map(g => g.id));
    const out = {};
    Object.entries(picks || {}).forEach(([id, v]) => {
      if (ids.has(id) && (v === 'A' || v === 'B')) out[id] = v;
    });
    return out;
  }

  // ---------- 計算 ----------
  function entryInput(e) {
    return {
      ratioPct: toNum(e.ratioPct),
      commPct: toNum(e.commPct),
      keepPct: toNum(e.keepPct),
      partyAFee: toNum(e.partyAFee),
      partyBFee: toNum(e.partyBFee),
      claimBasisMethod: e.claimBasisMethod,
      bonusBasisMethod: e.bonusBasisMethod,
      partyBFeeTiming: e.partyBFeeTiming,
      categories: isBonus.value ? e.categories : {},
    };
  }

  function entryResult(e) {
    return calcUnitBonus(e.finance, entryInput(e), entryProfiles(e));
  }

  /** 該戶待處理項目數（與卡片標頭一致）：未選人類別 + 分配錯誤 + 比例問題 */
  function entryIssueCount(e) {
    const r = entryResult(e);
    const claimed = entryClaimedPct(e);
    const missing = enabledCategories.value.filter(cat => {
      if (isHandoverCategory(cat)) return false;
      const c = e.categories[cat.key];
      return c && toNum(c.ratePct) > 0 && c.allocations.length === 0;
    }).length;
    const ratioBad = (claimed + toNum(e.ratioPct) > 100.0001) || !(toNum(e.ratioPct) > 0);
    return missing + r.errors.length + e.finance.errors.length + (ratioBad ? 1 : 0);
  }

  // ---------- 送出 ----------
  function collectIssues() {
    const blocking = [];
    const warnings = [];
    const feeMiss = [];
    const ratioMismatch = [];   // 獎金編輯：請佣不足 100% 但本次獎金比例 100%

    entries.value.forEach(e => {
      if (!Number.isInteger(Number(e.period)) || Number(e.period) < 1) blocking.push(`${e.unitId}：期別須為正整數`);
      e.finance.errors.forEach(message => blocking.push(`${e.unitId}：${message}`));
      const claimed = entryClaimedPct(e);
      if (claimed + toNum(e.ratioPct) > 100.0001) {
        blocking.push(`${e.unitId}：已請 ${claimed}% ＋ 本次 ${e.ratioPct}% 超過 100%`);
      }
      if (!(toNum(e.ratioPct) > 0)) {
        blocking.push(`${e.unitId}：本次請佣比例須大於 0`);
      }
      const r = entryResult(e);
      r.errors.forEach(err => {
        const label = e.categories[err.catKey]?.label || err.catKey;
        blocking.push(`${e.unitId}／${label}：${err.error}`);
      });

      // 提醒：類別無人勾選（僅提醒有候選人的類別）
      const missCats = [];
      enabledCategories.value.forEach(cat => {
        if (isHandoverCategory(cat)) return;   // 提撥類別不勾人
        const c = e.categories[cat.key];
        if (c && c.allocations.length === 0 && toNum(c.ratePct) > 0) missCats.push(cat.label);
      });
      if (missCats.length) {
        // 帶 entry 與類別，確認對話框可直接點選人員加入
        const cats = enabledCategories.value.filter(cat => missCats.includes(cat.label));
        warnings.push({ text: `${e.unitId}：${missCats.join('、')} 尚未勾選人員`, entry: e, cats });
      }
      if (props.settings.teamGroups.length && e.teamSiteKeys.length === 0) {
        const hasTeamCat = enabledCategories.value.some(c => c.mode === 'team');
        if (hasTeamCat) warnings.push(`${e.unitId}：未勾選團獎案場`);
      }

      const note = String(e.unit.remarks || '');
      // 以下兩項為紅底白字提醒（不擋流程）；帶 entry 與欄位名，確認對話框可直接輸入
      const feeGifts = listFeeGiftEntries(e.unit);
      if ((/介紹|贈品/.test(note) || feeGifts.length) && toNum(e.partyAFee) === 0 && toNum(e.partyBFee) === 0) {
        const giftText = feeGifts.map(g => `${g.title} ${g.amount.toLocaleString('zh-TW')}元`).join('、');
        feeMiss.push({ text: `${e.unitId}：${[giftText, note].filter(Boolean).join('；')}`, entry: e, field: 'partyAFee', label: `${props.settings.partyALabel}(元)` });
      }
      if (isBonus.value) {
        const claimTotal = unitClaimedPct(e.unitId);
        if (claimTotal < 100 && toNum(e.ratioPct) >= 100) {
          ratioMismatch.push({ text: `${e.unitId}：請佣僅 ${claimTotal}%，本次獎金比例 100%`, entry: e, field: 'ratioPct', label: '本次獎金比例(%)', suggest: claimTotal });
        }
      }
    });

    const refundNotes = [];
    const pickedSources = new Set();
    refunds.value.forEach(e => {
      if (!e.selectedIds.length) blocking.push(`${refundLabel.value} ${e.unitId}：未勾選要退回的原${isBonus.value ? '獎金' : '請佣'}紀錄`);
      if (e.selectedIds.some(id => pickedSources.has(id))) blocking.push(`${refundLabel.value} ${e.unitId}：與其他${refundLabel.value}卡片勾選了同一筆原紀錄`);
      e.selectedIds.forEach(id => pickedSources.add(id));
      if (!(toNum(e.period) > 0)) blocking.push(`${refundLabel.value} ${e.unitId}：期別須為正整數`);
      const pl = refundPlan(e);
      if (e.selectedIds.length) pl.errors.forEach(err => blocking.push(`${refundLabel.value} ${e.unitId}：${err}`));
      const status = e.unit?.salesStatus_backend || '';
      const released = classifySalesStatus(status) === 'released';
      const bonusText = e.refundBonus ? `追回獎金 ${money(pl.people.reduce((s, p) => s + p.net, 0))} 元` : '不追回獎金';
      const claimText = isBonus.value ? '' : `退回 ${money(pl.calc.thisClaim)} 元、`;
      refundNotes.push(`${e.unitId}（${status || '狀態不明'}）：${e.replaceRecordId ? '覆寫原退佣、' : ''}${claimText}${bonusText}${released ? '' : '；⚠ 銷控狀態非解約／退戶'}`);
    });

    return { blocking, warnings, feeMiss, ratioMismatch, refundNotes };
  }

  /**
   * 確認對話框「尚未勾選人員」：某戶某類別的候選人員（與卡片「獎金人員與分配」候選相同）
   * 預設人員 → 只列預設人員；依職務 → 職務符合者；團隊 → 團獎職務符合者（附進退場提示）；個人 → 銷售職務者＋本戶銷售
   */
  function categoryCandidates(e, cat) {
    const contractDate = e.unit?.payment_contract_date;
    const defaultPersons = categoryDefaultPersons(cat, props.personnel);
    if (defaultPersons.length) return defaultPersons.map(dp => ({ personKey: dp.personKey, name: dp.name, isExternal: dp.isExternal, rates: dp.rates, hint: '預設人員' }));
    if (cat.mode === 'role') {
      return props.personnel.filter(p => matchesRolePositions(p.positions, cat.rolePositions)).map(p => ({ personKey: personKeyOf(p), name: p.name, hint: '' }));
    }
    if (cat.mode === 'team') {
      const roleOk = p => ((cat.rolePositions || []).length ? matchesRolePositions(p.positions, cat.rolePositions) : (p.positions || []).some(pos => ['專案', '副專', '銷售'].some(r => String(pos).includes(r))));
      return props.personnel.filter(roleOk).map(p => {
        const { matched } = segmentForDate(bonusSegments(p?.bonusConfig), contractDate);
        return { personKey: personKeyOf(p), name: p.name, hint: matched ? '' : '資格不符' };
      });
    }
    const unitSales = normalizeSalesNames(e.unit?.salesperson);
    const list = props.personnel.filter(p => (p.positions || []).some(pos => String(pos).includes('銷售')))
      .map(p => ({ personKey: personKeyOf(p), name: p.name, hint: unitSales.includes(p.name) ? '本戶銷售' : '' }));
    unitSales.forEach(nm => { if (!list.some(o => o.name === nm)) list.push({ personKey: `ext:${nm}`, name: nm, isExternal: true, hint: '本戶銷售' }); });
    return list;
  }

  function isPersonInCategory(e, catKey, personKey) {
    return (e.categories[catKey]?.allocations || []).some(a => a.personKey === personKey);
  }

  /** 確認對話框點選人員：加入／移除該類別分配，並依目前分配方式維持均分（鎖定額不動） */
  function togglePersonInCategory(e, catKey, cand) {
    const cat = e.categories[catKey];
    if (!cat) return;
    const idx = cat.allocations.findIndex(a => a.personKey === cand.personKey);
    if (idx >= 0) cat.allocations.splice(idx, 1);
    else {
      ensureProfile(cand.personKey, cand.name, e.unit?.payment_contract_date, cand.rates || null);
      cat.allocations.push({
        personKey: cand.personKey, name: cand.name,
        sourceProjectId: props.projectId, sourceProjectName: props.projectName,
        isExternal: !!cand.isExternal, mode: 'pct', sharePct: 0, lockedAmount: null,
      });
    }
    const pcts = cat.allocations.filter(a => a.mode !== 'locked');
    const shares = evenShares(pcts.length);
    pcts.forEach((a, i) => { a.sharePct = shares[i]; });
  }

  /** 送出給 submitCommissionEntries 的 entries／refunds */
  function buildSubmitPayload() {
    const payloadEntries = entries.value.map(e => {
      // 只帶本戶有參與的人員 profile（依本戶簽約日解析段落費率；鍵仍為 personKey）
      const profiles = {};
      Object.entries(entryProfiles(e)).forEach(([k, v]) => {
        const { segmentLabel: _label, ...rest } = v;
        profiles[k] = { ...rest };
      });
      return {
        unitId: e.unitId,
        priceSource: e.priceSource,
        manualFloor: e.finance.manualFloorRequired ? e.manualFloor : null,
        note: String(e.note || '').trim(),
        period: Number(e.period) || 0,
        requestDate: e.requestDate,
        ratioPct: toNum(e.ratioPct),
        commPct: toNum(e.commPct),
        keepPct: toNum(e.keepPct),
        partyAFee: toNum(e.partyAFee),
        partyBFee: toNum(e.partyBFee),
        feePicks: sanitizeFeePicks(e.feePicks, e.unit),
        claimBasisMethod: e.claimBasisMethod,
        bonusBasisMethod: e.bonusBasisMethod,
        partyBFeeTiming: e.partyBFeeTiming,
        teamSiteKeys: [...e.teamSiteKeys],
        categories: isBonus.value ? JSON.parse(JSON.stringify(e.categories)) : {},
        personProfiles: profiles,
        replaceRecordId: e.replaceRecordId || null,
        replaceLegacyBonus: !!e.replaceLegacyBonus,
      };
    });

    const payloadRefunds = refunds.value.map(e => ({
      unitId: e.unitId,
      period: Number(e.period) || 0,
      requestDate: e.requestDate,
      reason: String(e.reason || ''),
      note: String(e.note || '').trim(),
      refundRatioPct: e.refundRatioPct ?? null,
      includeKeep: !!e.includeKeep,
      refundBonus: isBonus.value,
      sourceRecordIds: [...e.selectedIds],
      people: e.people ? JSON.parse(JSON.stringify(e.people)) : null,
      replaceRecordId: e.replaceRecordId || null,
    }));

    return { entries: payloadEntries, refunds: payloadRefunds };
  }

  return { claimedPctOf, unitClaimedPct, pendingRefundPct, effectiveClaimedPct, entryClaimedPct, addRefund, addRefundFromRecord, refundPlan, refundIssueCount, personKeyOf, profileKeyFor, ensureProfile, entryProfiles, evenAlloc, addUnit, loadFromRecords, sanitizeFeePicks, entryInput, entryResult, entryIssueCount, collectIssues, categoryCandidates, isPersonInCategory, togglePersonInCategory, buildSubmitPayload };
}
