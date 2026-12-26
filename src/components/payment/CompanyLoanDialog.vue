<!-- 公司借貸：交屋後把一筆總額展開成分期；已展開的可以提前還清 -->
<template>
  <v-dialog :model-value="true" max-width="640" persistent scrollable content-class="mac-dialog-fit">
    <v-card class="mac-sheet cl">
      <div class="mac-sheet-head"><v-icon size="18">mdi-hand-coin-outline</v-icon><span>{{ unitId }} 公司借貸</span><button type="button" class="mac-sheet-close" aria-label="關閉" :disabled="saving" @click="emit('close')"><v-icon size="18">mdi-close</v-icon></button></div>
      <v-card-text class="mac-form cl-body">
        <div v-if="!info && !error" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="3" color="#0071e3" /></div>

        <template v-else-if="info && loan">
          <div class="cl-sum"><div><small>剩餘期數</small><b>{{ loan.count }} 期</b></div><div><small>剩餘本金</small><b>{{ money(loan.principal) }}</b></div></div>
          <div class="mac-form-group mac-form-pad pay-grid">
            <div class="pay-field"><span class="pay-label">還款日</span><MacDateInput v-model="off.date" class="pay-date" aria-label="還款日" /></div>
            <div class="pay-field"><label for="cl-off-principal">本金</label><input id="cl-off-principal" v-model="off.principal" class="pay-input pay-input--num" inputmode="numeric" /></div>
            <div class="pay-field"><label for="cl-off-interest">利息</label><input id="cl-off-interest" v-model="off.interest" class="pay-input pay-input--num" inputmode="numeric" /></div>
            <div class="pay-field"><span class="pay-label">合計</span><div class="cl-total">{{ money(num(off.principal) + num(off.interest)) }} 元</div></div>
            <div class="pay-field cl-wide"><label for="cl-off-note">備註</label><input id="cl-off-note" v-model="off.note" class="pay-input" maxlength="200" /></div>
          </div>
          <div class="cl-note">{{ loan.count }} 期未繳會改為一筆已繳的「提前還清」</div>
        </template>

        <template v-else-if="info">
          <div class="mac-form-group mac-form-pad cl-form">
            <div v-if="info.templates.length" class="pay-field"><span class="pay-label">借貸方案</span><div class="cl-chips"><button v-for="t in info.templates" :key="t.id" type="button" :class="{ 'is-active': form.templateId === t.id }" @click="choose(t)">{{ t.name || `${t.years} 年 ${t.periods} 期` }}</button></div></div>
            <div class="pay-grid">
              <div class="pay-field"><label for="cl-principal">借貸金額</label><input id="cl-principal" v-model="form.principal" class="pay-input pay-input--num" inputmode="numeric" /></div>
              <div class="pay-field"><span class="pay-label">第一期日期</span><MacDateInput v-model="form.firstDate" class="pay-date" aria-label="第一期日期" /></div>
              <div class="pay-field"><label for="cl-years">年數</label><input id="cl-years" v-model="form.years" class="pay-input pay-input--num" inputmode="decimal" /></div>
              <div class="pay-field"><label for="cl-periods">期數</label><input id="cl-periods" v-model="form.periods" class="pay-input pay-input--num" inputmode="numeric" /></div>
              <div class="pay-field"><label for="cl-rate">年利率 %</label><input id="cl-rate" v-model="form.annualRate" class="pay-input pay-input--num" inputmode="decimal" /></div>
              <div class="pay-field"><span class="pay-label">攤還方式</span><div class="mac-form-seg mac-form-seg--block"><button v-for="t in LOAN_AMORTIZATION_TYPES" :key="t" type="button" class="mac-form-seg-btn" :class="{ 'is-active': form.amortizationType === t }" @click="form.amortizationType = t">{{ t.replace('攤還', '') }}</button></div></div>
            </div>
          </div>
          <div v-if="rows.length" class="cl-table">
            <div class="cl-tr cl-th"><span>期</span><span>約定繳款日</span><span>本金</span><span>利息</span><span>應繳</span></div>
            <div v-for="r in rows" :key="r.period" class="cl-tr"><span>{{ r.period }}</span><span>{{ r.date.replace(/-/g, '/') }}</span><span>{{ money(r.principal) }}</span><span>{{ money(r.interest) }}</span><b>{{ money(r.payment) }}</b></div>
            <div class="cl-tr cl-foot"><span></span><span>合計</span><span>{{ money(schedule.totals.principal) }}</span><span>{{ money(schedule.totals.interest) }}</span><b>{{ money(schedule.totals.payment) }}</b></div>
          </div>
        </template>

        <div v-if="error" class="mac-callout mac-callout--error cl-error"><v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span></div>
      </v-card-text>
      <div class="mac-sheet-foot">
        <span class="mac-spacer"></span><button type="button" class="mac-btn" :disabled="saving" @click="emit('close')">取消</button>
        <button v-if="info" type="button" class="mac-btn mac-btn--primary" :disabled="saving || !ready" @click="submit"><v-progress-circular v-if="saving" indeterminate size="14" width="2" />{{ loan ? '確認還清' : `建立 ${rows.length || ''} 期` }}</button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import MacDateInput from '@/components/MacDateInput.vue';
import { useToast } from '@/components/customerCare/careToast';
import { callPayments } from '@/utils/paymentRecordActions';
import { buildCompanyLoanSchedule } from '@/utils/companyLoanCalculation';
import { LOAN_AMORTIZATION_TYPES } from '@/utils/companyLoanQuote';
import { applyNewRounding } from '@/utils/paymentCalculation';
import { isValidYmd, taipeiToday } from '@/utils/paymentRecordStatus';
import './payment.css';

const props = defineProps({ target: { type: Object, required: true }, unitId: { type: String, required: true } });
const emit = defineEmits(['close', 'saved']);
const toast = useToast();
const info = ref(null);
const error = ref('');
const saving = ref(false);
const form = reactive({ templateId: '', name: '', principal: '', firstDate: '', years: '', periods: '', annualRate: '', amortizationType: LOAN_AMORTIZATION_TYPES[0] });
const off = reactive({ date: taipeiToday(), principal: '', interest: '', note: '' });

const num = value => Number(String(value ?? '').replace(/,/g, '')) || 0;
const money = value => Number(value || 0).toLocaleString('en-US');
const loan = computed(() => info.value?.loans[0] || null);
const config = computed(() => ({ years: num(form.years), periods: num(form.periods), annualRate: num(form.annualRate), amortizationType: form.amortizationType }));
const schedule = computed(() => (Number.isInteger(num(form.principal)) ? buildCompanyLoanSchedule(num(form.principal), { ...config.value, ratioPercent: 100, roundingMethod: '四捨五入', roundingValue: 1 }) : null));

/** 往後推幾個月；該月沒有這一天時取月底（與後端 loan.js 相同） */
function addMonths(ymd, months) {
  const [y, m, d] = ymd.split('-').map(Number);
  const index = y * 12 + (m - 1) + Math.round(months);
  const last = new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0)).getUTCDate();
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
const rows = computed(() => (schedule.value && isValidYmd(form.firstDate) ? schedule.value.rows.map(r => ({ ...r, date: addMonths(form.firstDate, schedule.value.intervalMonths * (r.period - 1)) })) : []));
const ready = computed(() => (loan.value ? isValidYmd(off.date) && num(off.principal) > 0 : rows.value.length > 0));

function choose(t) {
  Object.assign(form, { templateId: t.id, name: t.name, years: t.years, periods: t.periods, annualRate: t.annualRate, amortizationType: LOAN_AMORTIZATION_TYPES.includes(t.amortizationType) ? t.amortizationType : LOAN_AMORTIZATION_TYPES[1] });
  // 已有「公司借貸」總額時以該金額為準；沒有才用方案的成數計算
  if (!info.value.lump?.amount) form.principal = info.value.dealYuan ? applyNewRounding(info.value.dealYuan * t.ratioPercent / 100, t.roundingMethod, t.roundingValue) : '';
}
onMounted(async () => {
  try {
    info.value = await callPayments(props.target, 'loanInfo', { unitId: props.unitId });
    if (loan.value) { Object.assign(off, { principal: loan.value.principal, interest: loan.value.interest }); return; }
    form.principal = info.value.lump?.amount || '';
    if (info.value.templates.length) choose(info.value.templates[0]);
  } catch (e) { error.value = e.message; }
});

async function submit() {
  saving.value = true;
  error.value = '';
  try {
    const result = loan.value
      ? await callPayments(props.target, 'loanPayoff', { unitId: props.unitId, loanId: loan.value.loanId, date: off.date, principal: num(off.principal), interest: num(off.interest), note: off.note })
      : await callPayments(props.target, 'loanExpand', { unitId: props.unitId, recordId: info.value.lump?.id, ver: info.value.lump?.ver, principal: num(form.principal), config: config.value, firstDate: form.firstDate, name: form.name });
    toast.success(loan.value ? '已還清' : `已建立 ${rows.value.length} 期`);
    emit('saved', result.records);
    emit('close');
  } catch (e) { error.value = e.message; } finally { saving.value = false; }
}
</script>

<style scoped>
.cl-body { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px !important; }
.cl-body > * { flex-shrink: 0; }
.cl-form { display: flex; flex-direction: column; gap: 12px; }
.cl-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.cl-chips button { min-height: 32px; padding: 4px 13px; border: 0; border-radius: 16px; background: #eeeef1; color: #1d1d1f; font: inherit; font-size: 13.5px; cursor: pointer; }
.cl-chips .is-active { background: #0071e3; color: #fff; }
.cl-sum { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.cl-sum div { padding: 10px 14px; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.09); }
.cl-sum small { display: block; color: #6e6e73; font-size: 12.5px; }
.cl-sum b { font-size: 19px; font-variant-numeric: tabular-nums; }
.cl-wide { grid-column: 1 / -1; }
.cl-total { display: flex; align-items: center; justify-content: flex-end; height: 36px; font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
.cl-note { color: #6e6e73; font-size: 13px; }
.cl-table { overflow: hidden; border-radius: 10px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.09); font-size: 13.5px; font-variant-numeric: tabular-nums; letter-spacing: 0; white-space: nowrap; }
.cl-tr { display: grid; grid-template-columns: 34px minmax(86px, 1.2fr) repeat(3, minmax(0, 1fr)); gap: 8px; padding: 7px 12px; text-align: right; }
.cl-tr > :nth-child(-n+2) { text-align: left; }
.cl-tr + .cl-tr { border-top: 1px solid #f0f0f3; }
.cl-th { background: #f7f7f9; color: #6e6e73; font-size: 12.5px; font-weight: 600; }
.cl-foot { background: #f7f7f9; font-weight: 700; }
@media (max-width: 480px) { .cl-table { font-size: 12.5px; } .cl-tr { grid-template-columns: 16px 70px minmax(0, 1fr) minmax(0, 0.72fr) minmax(0, 1.1fr); gap: 4px; padding: 8px 8px; } }
</style>
