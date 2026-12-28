// 工作台草稿的固定情境：同一份輸入跑一次，回傳送出內容與金額
export function runScenario({ createCommissionDraft }) {
  const ref = value => ({ value });
  const categories = [
    { key: 'sales', label: '銷售獎金', mode: 'individual', ratePct: 0.3, order: 1, enabled: true },
    { key: 'manager', label: '專案獎金', mode: 'role', rolePositions: ['專案'], ratePct: 0.1, order: 2, enabled: true },
  ];
  const settings = { bonusCategories: categories, teamGroups: [], defaultCommissionPct: 3, defaultKeepPct: 5, preferredPaymentFactor: 0.99, claimBasisMethod: 'lower', bonusBasisMethod: 'deal', partyBFeeTiming: 'before', partyALabel: '介紹費A' };
  const unit = (unitId, salesperson) => ({ unitId, buyerName: '王', salesStatus_backend: '已簽約', payment_contract_date: '2026-01-10', salesperson, contractType: '一般合約', price_transaction_house: 1500, price_floor_house_total: 1400, price_list_house: 1600 });
  const personnel = [{ name: '阿一', phone: '0900', positions: ['銷售'] }, { name: '阿二', phone: '0901', positions: ['銷售'] }, { name: '主管', phone: '0902', positions: ['專案'] }];
  const out = {};
  for (const mode of ['claim', 'bonus']) {
    const record = { id: 'k1', unitId: 'A2', period: 1, status: 'active', type: 'claim', ratioPct: 40, commPct: 3, keepPct: 5, note: '', requestDate: '2026/02/01', calc: { dealTotal: 1500, totalFloor: 1400, dealAfter: 1500, realClaim: 180000, claimKeep: 9000, thisClaim: 171000 }, snapshot: { dealTotal: 1500, totalFloor: 1400 }, categories: {} };
    const props = { mode, projectId: 'p1', projectName: '測試', settings, personnel, parkings: [], households: [unit('A1', ['阿一', '阿二']), unit('A2', ['阿一'])], ledgers: { A2: 40 }, nextPeriod: 2, records: [record], claimRecords: mode === 'bonus' ? [record] : [], bonusRecords: [] };
    const entries = ref([]); const refunds = ref([]);
    const isBonus = ref(mode === 'bonus');
    const draft = createCommissionDraft({
      props, plan: ref({ id: 'general', priceBasis: 'house' }), entries, refunds, personProfiles: {}, isBonus,
      enabledCategories: ref(isBonus.value ? categories : []), refundLabel: ref('退'),
      summaryPeriod: ref(2), bonusDate: ref('2026/03/01'), claimPeriod: ref(2), claimDate: ref('2026/03/01'), toast: { info() {}, warning() {} },
    });
    draft.addUnit('A1');
    draft.addRefund('A2');
    const card = entries.value[0];
    card.partyAFee = 1000; card.ratioPct = 50;
    if (isBonus.value) draft.togglePersonInCategory(card, 'sales', { personKey: '0901', name: '阿二' });
    const result = draft.entryResult(card);
    const refund = draft.refundPlan(refunds.value[0]);
    const { blocking } = draft.collectIssues();
    out[mode] = JSON.parse(JSON.stringify({
      claim: result.claim, people: result.people, refund: refund.calc, refundPeople: refund.people, blocking, payload: draft.buildSubmitPayload(),
    }));
    entries.value = []; refunds.value = [];
    draft.loadFromRecords([record], []);
    out[mode].pulledBack = JSON.parse(JSON.stringify(draft.buildSubmitPayload()));
  }
  return out;
}
