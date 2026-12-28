// 請佣歷史匯入的列檢查與送出內容（自 CommissionHistoryImport.vue 抽出，匯入畫面與 AI 分身共用）
import { parseImportFinance } from '@/utils/commissionImportFinance';
import { toNum, money, calcClaim, formatDateTW, round2 } from '@/utils/commissionCalculation';

/** 既有有效紀錄（依期別） */
export function groupActiveByPeriod(records) {
  const map = {};
  records.forEach(r => {
    if (r.status === 'voided') return;
    const p = toNum(r.period);
    (map[p] = map[p] || []).push(r);
  });
  return map;
}

/** ctx 的 plan、claimRows 等為 ref 形式（{ value }） */
export function createHistoryParser({ props, plan, mergedSettings, enabledCats, claimRows, bonusRows, replaceExisting, activeByPeriod, conflictPeriods }) {
  // 退佣列：快照金額與試算結果取負值（與工作台退佣 buildRefundPlan 同規則）
  const REFUND_SNAPSHOT_KEYS = ['dealTotal', 'transactionTotal', 'totalFloor', 'spread', 'houseDeal', 'parkDeal', 'houseFloor', 'parkFloor'];
  const REFUND_CALC_KEYS = ['feeWan', 'realSpread', 'baseWan', 'base', 'dealAfter', 'realClaim', 'claimKeep', 'thisClaim'];

  /** 比例基準：以該戶有效紀錄加總（退佣為負）重算，與後端一致；勾選覆蓋時，扣掉將被整期作廢的既有比例 */
  function ledgerBase(unitId) {
    let base = props.records.filter(r => r.unitId === unitId && r.status !== 'voided').reduce((s, r) => s + toNum(r.ratioPct), 0);
    if (replaceExisting.value) {
      conflictPeriods.value.forEach(p => {
        (activeByPeriod.value[p] || []).forEach(r => { if (r.unitId === unitId) base -= toNum(r.ratioPct); });
      });
    }
    return Math.max(0, Math.round(base * 1000) / 1000);
  }

  function cellDate(v) {
    if (v instanceof Date) return formatDateTW(v);
    const s = String(v || '').trim();
    if (!s) return '';
    // 民國格式 115/5/23 → 2026/05/23
    const m = s.match(/^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/);
    if (m && Number(m[1]) < 1000) {
      return `${Number(m[1]) + 1911}/${String(m[2]).padStart(2, '0')}/${String(m[3]).padStart(2, '0')}`;
    }
    return s;
  }

  /** 比例欄位：≤1 視為小數（舊表格式），否則視為 % */
  function pctOf(v, fallback = 0) {
    if (v === '' || v === null || v === undefined) return fallback;
    const n = Number(v);
    if (Number.isNaN(n)) return fallback;
    return Math.abs(n) <= 1 ? round2(n * 100) : round2(n);
  }

  function parseClaims(rows) {
    const s = mergedSettings.value;
    const unitMap = {};
    props.households.forEach(u => { unitMap[String(u.unitId).trim()] = u; });
    const cumulative = {};   // 檔內累計比例

    claimRows.value = rows.map(row => {
      const messages = [];
      let status = 'ok';
      const unitId = String(row['戶別'] ?? '').trim();
      const period = toNum(row['期別']);
      const ratioPct = pctOf(row['請佣比例']);

      if (!unitId) { messages.push('缺少戶別'); status = 'error'; }
      if (!period || period <= 0) { messages.push('期別須為正整數'); status = 'error'; }
      const isRefund = ratioPct < 0;   // 負比例＝退佣列（買方解約），金額反向寫入
      if (!(Math.abs(ratioPct) > 0 && Math.abs(ratioPct) <= 100)) { messages.push('請佣比例須介於 0～100（退佣填負數）'); status = 'error'; }

      const unit = unitMap[unitId];
      if (unitId && !unit) { messages.push('戶別不存在於本案銷控資料'); status = 'error'; }

      const finance = unit ? parseImportFinance(row, unit, props.parkings, plan.value, { refund: isRefund }) : null;
      if (finance?.errors.length) { messages.push(...finance.errors); status = 'error'; }
      if (finance?.warnings?.length) { messages.push(...finance.warnings); if (status === 'ok') status = 'warn'; }

      const isPreferred = !!unit?.isPreferredPayment;
      const defaultComm = isPreferred
        ? round2(toNum(s.defaultCommissionPct) * toNum(s.preferredPaymentFactor ?? 0.5))
        : toNum(s.defaultCommissionPct);
      const commPct = pctOf(row['佣金比例'], defaultComm);
      const keepPct = row['保留款(%)'] === '' || row['保留款(%)'] === undefined ? toNum(s.defaultKeepPct) : pctOf(row['保留款(%)']);
      const partyAFee = toNum(row[s.partyALabel]);
      const partyBFee = toNum(row[s.partyBLabel]);

      let calcResult = null;
      if (finance && status !== 'error') {
        calcResult = calcClaim(finance, { commPct, keepPct, partyAFee, partyBFee, claimBasisMethod: s.claimBasisMethod, bonusBasisMethod: s.bonusBasisMethod, partyBFeeTiming: s.partyBFeeTiming });
        if (isRefund) REFUND_CALC_KEYS.forEach(k => { calcResult[k] = -toNum(calcResult[k]); });
      }

      // 比例累計檢查（既有 ledger + 檔內累計）
      if (status !== 'error' && unitId) {
        const before = ledgerBase(unitId) + (cumulative[unitId] || 0);
        if (before + ratioPct > 100.0001) {
          messages.push(`累計比例將達 ${Math.round((before + ratioPct) * 10) / 10}%，超過 100%`);
          status = 'error';
        } else {
          if (before + ratioPct < -0.0001) {
            messages.push(`退佣後累計比例為 ${Math.round((before + ratioPct) * 10) / 10}%，查無對應原請佣，已請比例以 0% 計`);
            if (status === 'ok') status = 'warn';
          }
          cumulative[unitId] = (cumulative[unitId] || 0) + ratioPct;
        }
      }

      const snapshot = unit ? {
        planName: plan.value.name, priceBasis: plan.value.priceBasis, contractType: finance?.contractType || '',
        ...(finance?.priceSource ? { priceSource: finance.priceSource, manualFloor: finance.manualFloorRequired ? finance.houseFloor : null } : {}),
        buyerName: String(row['買方姓名'] ?? '').trim() || unit.buyerName || '',
        salesperson: String(row['銷售人員'] ?? '').trim()
          ? String(row['銷售人員']).split(/[、,，\/\s]+/).filter(Boolean)
          : (Array.isArray(unit.salesperson) ? unit.salesperson : []),
        parkingSpots: plan.value.priceBasis === 'package' ? '' : (String(row['持有車位'] ?? '').trim() || finance?.parkingSpots || ''),
        isPreferredPayment: isPreferred,
        contractDate: cellDate(row['簽約日期']) || formatDateTW(unit.payment_contract_date),
        depositDate: cellDate(row['小訂日期']) || formatDateTW(unit.payment_deposit_date),
        salesStatus: unit.salesStatus_backend || '',
        remarks: unit.remarks || '',
        dealTotal: finance?.dealTotal || 0, transactionTotal: finance?.transactionTotal || 0, totalFloor: finance?.totalFloor || 0, spread: finance?.spread || 0,
        houseDeal: finance?.houseDeal || 0, parkDeal: finance?.parkDeal || 0,
        houseFloor: finance?.houseFloor || 0, parkFloor: finance?.parkFloor || 0,
      } : {};
      if (isRefund) REFUND_SNAPSHOT_KEYS.forEach(k => { if (k in snapshot) snapshot[k] = -toNum(snapshot[k]); });

      return {
        status, messages,
        unitId, period, requestDate: cellDate(row['請佣日期']),
        ratioPct, commPct, keepPct, partyAFee, partyBFee,
        claimBasisMethod: s.claimBasisMethod, bonusBasisMethod: s.bonusBasisMethod, partyBFeeTiming: s.partyBFeeTiming,
        note: String(row['備註'] ?? '').trim(),
        snapshot, calc: calcResult || {},
        ...(isRefund ? { type: 'refund', refundRatioPct: -ratioPct } : {}),
      };
    });
  }

  function parseBonuses(rows) {
    const cats = enabledCats.value;
    const personByName = {};
    props.personnel.forEach(p => { personByName[p.name] = p; });

    bonusRows.value = rows.map(row => {
      const messages = [];
      let status = 'ok';
      const unitId = String(row['戶別'] ?? '').trim();
      const period = toNum(row['期別']);
      const name = String(row['人員姓名'] ?? '').trim();
      if (!unitId || !period) { messages.push('缺少期別或戶別'); status = 'error'; }
      if (!name) { messages.push('缺少人員姓名'); status = 'error'; }

      // 對應請佣紀錄列
      const claimIndex = claimRows.value.findIndex(c => c.status !== 'error' && c.unitId === unitId && toNum(c.period) === period);
      if (status !== 'error' && claimIndex < 0) {
        messages.push('找不到對應的請佣紀錄（期別＋戶別）');
        status = 'error';
      }
      const claim = claimIndex >= 0 ? claimRows.value[claimIndex] : null;

      // personKey：電話優先，其次比對本案人員名單
      let personKey = String(row['人員電話'] ?? '').trim();
      if (!personKey && name) {
        const p = personByName[name];
        if (p?.phone) personKey = p.phone;
        else { personKey = `ext:${name}`; if (status !== 'error') { messages.push('查無電話，以姓名識別（無法跨案彙總）'); status = 'warn'; } }
      }

      // 各類別金額（實際發放）＋回推 100%；退佣列金額一律轉為負值（追回）
      const isRefund = claim?.type === 'refund';
      const signed = v => (isRefund ? -Math.abs(Math.round(v)) : Math.round(v));
      const amounts = {};
      const amountsFull = {};
      const ratio = Math.abs(toNum(claim?.ratioPct)) || 100;
      cats.forEach(c => {
        const v = toNum(row[c.label]);
        if (v) {
          amounts[c.key] = signed(v);
          amountsFull[c.key] = ratio < 100 ? signed(v * 100 / ratio) : signed(v);
        }
      });
      const amountSum = Object.values(amounts).reduce((s, v) => s + v, 0);
      const subtotal = row['獎金小計'] !== '' && row['獎金小計'] !== undefined ? signed(toNum(row['獎金小計'])) : amountSum;
      if (status !== 'error' && subtotal !== amountSum && amountSum !== 0) {
        messages.push(`獎金小計(${money(subtotal)})與各類合計(${money(amountSum)})不一致，以表格小計為準`);
        if (status === 'ok') status = 'warn';
      }
      const keep = signed(toNum(row['保留款']));
      const tax = signed(toNum(row['稅金']));
      const nhi = signed(toNum(row['二代健保']));
      const net = row['實發金額'] !== '' && row['實發金額'] !== undefined
        ? signed(toNum(row['實發金額']))
        : subtotal - keep - tax - nhi;

      return {
        status, messages, claimIndex,
        unitId, period, requestDate: cellDate(row['請佣日期']) || claim?.requestDate || '',
        personKey, name, role: String(row['職務'] ?? '').trim(),
        sourceProjectName: String(row['來源建案'] ?? '').trim(),
        amounts, amountsFull,
        subtotal,
        keepPct: subtotal ? round2(keep / subtotal * 100) : 0,
        taxPct: subtotal ? round2(tax / subtotal * 100) : 0,
        nhiPct: subtotal ? round2(nhi / subtotal * 100) : 0,
        keep, tax, nhi, net,
        remark: String(row['備註'] ?? '').trim(),
        ...(isRefund ? { type: 'refund' } : {}),
      };
    });
  }

  /** 送給 importCommissionHistory 的 claims／bonuses（只含沒有錯誤的列） */
  function importPayload() {
    const validClaims = claimRows.value.filter(r => r.status !== 'error');
    // claimIndex 需對應過濾後的陣列
    const idxMap = {};
    let newIdx = 0;
    claimRows.value.forEach((r, i) => { if (r.status !== 'error') idxMap[i] = newIdx++; });
    const validBonuses = bonusRows.value
      .filter(r => r.status !== 'error' && idxMap[r.claimIndex] !== undefined)
      .map(r => ({ ...r, claimIndex: idxMap[r.claimIndex], status: undefined, messages: undefined }));

    return { claims: validClaims.map(r => ({ ...r, status: undefined, messages: undefined })), bonuses: validBonuses };
  }

  return { ledgerBase, parseClaims, parseBonuses, importPayload };
}
