// 繳款紀錄批次匯入：比對、檢查、寫入、整批復原都走 paymentRecordsApi（與 Excel 上傳視窗相同）
import { callPayments } from '@/utils/paymentRecordActions';
import { field, execute, undoSteps } from './common';

const target = projectId => ({ scope: 'sales', projectId });
const COLUMNS = ['unitId', 'action', 'period', 'note', 'expectedDate', 'expectedAmount', 'date', 'amount', 'interest', 'key'];
const KIND = { add: '新增', edit: '修改', delete: '刪除' };
const LABEL = { period: '期別', note: '備註', expectedDate: '預計日', expectedAmount: '預計金額', date: '繳款日', amount: '實繳金額', interest: '利息' };
const rowsOf = items => items.map((item, i) => ({ ...Object.fromEntries(COLUMNS.map(c => [c, item[c] === undefined || item[c] === null ? '' : String(item[c])])), row: i + 1 }));
const show = record => (record ? Object.keys(LABEL).filter(k => record[k] !== null && record[k] !== '').map(k => `${LABEL[k]} ${record[k]}`).join('、') : '');

export default {
  'finance.import_payments': {
    async prepare({ items, projectId }) {
      const rows = rowsOf(items);
      const res = await callPayments(target(projectId), 'importPreview', { rows });
      const reason = items.map(i => i.reason).find(Boolean) || null;
      const cards = res.items.map((item) => {
        const fields = item.kind === 'error' ? [] : [field('change', KIND[item.kind], show(item.before) || null, item.kind === 'delete' ? '刪除' : show(item.after), 'text', { editable: false })];
        if (item.paid) fields.push(field('reason', '修改原因', null, reason, 'text', { required: true }));
        return {
          key: `r${item.row}`, title: `第${item.row}列 ${item.unitId} ${item.period || ''}`, subtitle: item.buyerName || '', fields,
          blocked: item.kind === 'error' ? item.error : undefined,
          data: { row: rows[item.row - 1], ver: item.ver },
        };
      });
      if (!cards.length) throw new Error('檔案內容與目前紀錄相同，沒有要寫入的資料');
      const warnings = res.totals.map(t => `${t.unitId} 各期合計 ${t.total.toLocaleString('zh-TW')} 與成交價 ${t.deal.toLocaleString('zh-TW')} 不同`);
      if (res.same) warnings.push(`${res.same} 列沒有變動，略過`);
      return { rows: cards, warnings, highRisk: res.items.some(i => i.paid || i.kind === 'delete') || undefined };
    },
    async execute({ rows, projectId }) {
      let result = null;
      let failure = null;
      try {
        result = await callPayments(target(projectId), 'importApply', {
          clientId: `ai-${crypto.randomUUID()}`, fileName: 'AI 助理匯入',
          reason: rows.map(r => r.fields.find(f => f.key === 'reason')?.after).find(Boolean) || '',
          rows: rows.map(r => r.data.row), accept: rows.map(r => ({ row: r.data.row.row, ver: r.data.ver })),
        });
      } catch (e) { failure = e; }
      const out = await execute(rows, async (row) => {
        if (failure) throw failure;
        const skipped = result.skipped.find(s => s.row === row.data.row.row);
        if (skipped) throw new Error(skipped.reason);
        return { text: `${row.title}：已寫入` };
      });
      if (result?.batchId && out.applied.length) out.undo = { steps: [{ title: '整批匯入', batchId: result.batchId }] };
      return out;
    },
    async undo({ undo, projectId }) {
      return undoSteps(undo, async (s) => {
        const res = await callPayments(target(projectId), 'importUndo', { batchId: s.batchId });
        if (res.skipped?.length) throw new Error(`${res.skipped.length} 筆之後又改過，沒有復原`);
      });
    },
  },

  'finance.undo_payment_import': {
    async prepare({ items, projectId }) {
      const { imports, batches } = await callPayments(target(projectId), 'imports');
      const list = imports || batches || [];
      const batch = items[0].batchId ? list.find(b => b.id === items[0].batchId) : list.find(b => b.undoable);
      if (!batch || !batch.undoable) throw new Error('沒有可復原的上傳紀錄');
      const counts = batch.counts || {};
      return {
        rows: [{
          key: batch.id, title: `${batch.fileName || '上傳'}（${String(batch.at || '').slice(0, 10)} ${batch.operatorName || ''}）`,
          fields: [field('batch', '整批復原', null, `新增 ${counts.add || 0}、修改 ${counts.edit || 0}、刪除 ${counts.delete || 0}`, 'text', { editable: false })],
          data: { batchId: batch.id },
        }],
        warnings: ['之後又改過的紀錄不會蓋掉'], highRisk: true, irreversible: true,
      };
    },
    async execute({ rows, projectId }) {
      return execute(rows, async (row) => {
        const res = await callPayments(target(projectId), 'importUndo', { batchId: row.data.batchId });
        return { text: `${row.title}：已復原${res.skipped?.length ? `，${res.skipped.length} 筆之後改過未復原` : ''}` };
      });
    },
  },
};
