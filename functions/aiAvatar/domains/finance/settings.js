// 銷控設定頁各分頁、期款範本、合約範本
const { SALES, text, natural, docsOf, contains } = require('./common');
const { normalizePaymentReminderSettings } = require('../../../utils/paymentRecordStatus');

const projectData = async ctx => (await ctx.db.collection('projects').doc(ctx.projectId).get()).data() || {};
const yes = v => (v ? '是' : '否');

const KNOWLEDGE = {
  address: '建案地址', projectType: '建案類型', totalUnits: '總戶數', totalFloors: '樓層/棟數說明', deliveryDate: '預估交屋時間', locationAdvantage: '地段優勢',
  architectureFeature: '建築特色', communityFacilities: '社區設施', surroundingAmenities: '周邊生活機能', mainAreaRange: '主力坪數範圍', priceRange: '主力總價範圍',
  specialUnits: '特殊戶型說明', primaryAudience: '主力客群', secondaryAudience: '次要客群', currentPromotion: '目前優惠', salesFocus: '銷售重點', competitorNotes: '競品比較',
};

/** 設定分頁 → [{ 項目, 內容 }]；只列白名單欄位，不外流金鑰或內部 ID 以外的東西 */
const SECTIONS = {
  project: (p) => ({
    建案名稱: p.name, 活動訊息簡報ID: p.activityMessageSlideId, 合約方式: (p.contractTypes || ['一般合約']).join('、'), 配套合約: (p.packageContractTypes || []).join('、'),
    合約書範本網址: p.paymentDocSettings?.contractTemplateUrl, 貸款警語: p.paymentDocSettings?.loanWarningText, 匯款提醒: p.paymentDocSettings?.remitNoteText,
    '付款表 logo': p.paymentDocSettings?.logoUrl ? '已上傳' : '未上傳', 房土比公式: p.priceFormulaSettings?.housePriceFormula ? '已自訂' : '系統預設',
    ...Object.fromEntries(Object.entries(p.quoteFieldDefaults || {}).map(([k, v]) => [`報價顯示 ${k}`, yes(v)])),
  }),
  reminder: (p) => {
    const s = normalizePaymentReminderSettings(p.paymentReminderSettings);
    return {
      啟用繳款提醒: yes(s.enabled), 到期前天數: s.offsetDays.join('、'), 發送時間: `${s.sendHour} 點`, 逾期提醒: s.overdue.enabled ? `每 ${s.overdue.intervalDays} 天` : '關閉',
      管理人員通知方式: s.managers.channels.join('、'), 銷售人員通知方式: s.salespersons.channels.join('、'),
    };
  },
  ai_assistant: (p) => {
    const a = p.aiAssistant || {};
    return {
      '允許 AI 透過草案修改銷控': yes(a.allowWrite), '允許 AI 建立退戶草案': yes(a.allowCancel), 限制可修改的角色: (a.writeRoles || []).join('、') || '不限', 每日草案上限: a.dailyProposalLimit ?? 200,
      建案介紹: a.promptOverride?.projectIntro, 補充規則: a.promptOverride?.extraRules, 'Token 額度上限': p.aiTokenQuota ?? null, '已使用 Token': p.aiTokenUsed ?? null,
    };
  },
  ai_knowledge: (p) => ({
    ...Object.fromEntries(Object.entries(KNOWLEDGE).map(([k, label]) => [label, p.projectKnowledge?.[k]])),
    ...Object.fromEntries((p.projectKnowledge?.faqs || []).map((f, i) => [`常見問題${i + 1}`, `${f.question}｜${f.answer}`])),
  }),
  sheet_sync: (p) => ({ 銷控同步試算表: p.salesSheetUrl, 分頁名稱: p.salesSheetTabName, 退戶同步試算表: p.cancelledSyncConfig?.sheetUrl, 退戶分頁名稱: p.cancelledSyncConfig?.sheetName }),
};

const tools = [
  {
    name: 'finance_sales_settings', label: '查詢銷控設定',
    description: '讀銷控設定頁。section：project 建案設定、status 銷控狀態名稱與顏色、reminder 繳款提醒、ai_assistant 銷控 AI 助理、ai_knowledge AI 知識庫、sheet_sync 試算表同步。',
    requires: SALES,
    parameters: { type: 'object', properties: { section: { type: 'string', enum: ['project', 'status', 'reminder', 'ai_assistant', 'ai_knowledge', 'sheet_sync'] } }, required: ['section'] },
    handler: async (ctx, a) => {
      if (a.section === 'status') {
        const list = (await docsOf(ctx, 'salesParameters')).sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
        return { rows: list.map(s => ({ 狀態ID: s.id, 狀態名稱: s.statusName, 色碼: s.colorCode, 排序: s.order, 確定度層級: s.commitmentTier || 'auto' })) };
      }
      const data = SECTIONS[a.section](await projectData(ctx));
      return { rows: Object.entries(data).map(([k, v]) => ({ 項目: k, 內容: v ?? '' })) };
    },
  },
  {
    name: 'finance_personnel', label: '查詢銷售人員',
    description: '銷控設定「銷售人員管理」的名單：姓名、電話、Email、職務、人員ID。',
    requires: SALES,
    parameters: { type: 'object', properties: { keyword: { type: 'string', description: '姓名、電話或職務' } } },
    handler: async (ctx, a) => {
      const list = (await docsOf(ctx, 'salesPersonnel'))
        .filter(p => contains([p.name, p.phone, ...(p.positions || [])], a.keyword))
        .sort((x, y) => (x.order ?? 0) - (y.order ?? 0) || natural(x.name, y.name));
      return { rows: list.map(p => ({ 人員ID: p.id, 姓名: p.name, 電話: p.phone, Email: p.email || '', 職務: (p.positions || []).join('、') })) };
    },
  },
  {
    name: 'finance_payment_terms', label: '查詢付款條件',
    description: '期款範本與公司借貸範本。kind=templates 範本清單(含範本ID)；items 某些範本的期款項目與公式；loans 公司借貸方案。',
    requires: SALES,
    parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['templates', 'items', 'loans'] }, name: { type: 'string', description: '範本名稱關鍵字' } }, required: ['kind'] },
    handler: async (ctx, a) => {
      if (a.kind === 'loans') {
        const loans = (await docsOf(ctx, 'companyLoanTemplates')).filter(l => contains(l.loanName, a.name));
        return { rows: loans.map(l => ({ 借貸範本ID: l.id, 名稱: l.loanName, '成數%': l.ratioPercent, 年限: l.years, 期數: l.periods, '年利率%': l.annualRate, 攤還方式: l.amortizationType, 進位: `${l.roundingMethod || ''}${l.roundingValue || ''}`, 備註: l.note || '' })) };
      }
      const list = (await docsOf(ctx, 'paymentTermTemplates')).filter(t => contains(t.templateName, a.name)).sort((x, y) => natural(x.templateName, y.templateName));
      if (a.kind === 'templates') {
        return {
          rows: list.map(t => ({
            範本ID: t.id, 範本名稱: t.templateName, 啟用: yes(t.enabled !== false), 期款類別: t.paymentCategory || '一般期款', 物件類型: t.propertyType || '住家',
            買家類型: [].concat(t.buyerType || '非首購').join('、'), '最低價(萬)': t.minPrice ?? null, '最高價(萬)': t.maxPrice ?? null, 項目數: (t.items || []).length,
            '比例合計%': (t.items || []).filter(i => !i.parentId).reduce((s, i) => s + (Number(i.conditionalValue) || 0), 0), 套用說明: t.applyNote || '', 公司借貸範本ID: t.companyLoanTemplateId || '',
          })),
        };
      }
      return {
        rows: list.flatMap(t => (t.items || []).map(i => ({
          範本ID: t.id, 範本名稱: t.templateName, 項目ID: i.id, 項目名稱: i.name, 上層項目: (t.items.find(p => p.id === i.parentId) || {}).name || '',
          '比例%': Number(i.conditionalValue) || 0, 公式: i.formula || '', 進位方式: i.roundingMethod || '', 進位單位: i.roundingValue ?? null,
        }))),
      };
    },
  },
  {
    name: 'finance_contract_templates', label: '查詢合約範本',
    description: '合約相關範本清單。kind=contract_print 本建案的合約套印範本；contract_doc 全系統的「合約製作資料範本」。',
    requires: SALES,
    parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['contract_print', 'contract_doc'] } }, required: ['kind'] },
    handler: async (ctx, a) => {
      if (a.kind === 'contract_doc') {
        const snap = await ctx.db.collection('contractDocTemplates').get();
        return { rows: snap.docs.map(d => ({ 範本ID: d.id, 範本名稱: d.data().name, 描述: text(d.data().description) })).sort((x, y) => natural(x.範本名稱, y.範本名稱)) };
      }
      return {
        rows: (await docsOf(ctx, 'contractPrintTemplates')).map(t => {
          const removed = new Set(t.removedPages || []);
          const objects = (t.objects || []).filter(o => !removed.has(o?.page));
          return { 範本ID: t.id, 範本名稱: t.name, PDF檔名: t.pdfName || '', 頁數: Math.max(0, (t.pages || 0) - removed.size), 欄位數: objects.length, 待設定: objects.filter(o => o?.todo).length };
        }).sort((x, y) => natural(x.範本名稱, y.範本名稱)),
      };
    },
  },
];

module.exports = { tools, KNOWLEDGE };
