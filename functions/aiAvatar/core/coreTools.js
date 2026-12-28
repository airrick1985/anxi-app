// 與領域無關的工具：分析、呈現、詢問、導頁、操作提案、知識庫、附件
const { analyze, attachRows, preview, rowsToItems } = require('./datasets');
const { validate } = require('./schema');
const proposals = require('./proposals');
const attachments = require('./attachments');
const knowledge = require('./knowledge');

const FILTERS = {
  type: 'array', description: '篩選條件，全部成立才算',
  items: {
    type: 'object',
    properties: {
      column: { type: 'string' },
      op: { type: 'string', enum: ['eq', 'ne', 'contains', 'not_contains', 'in', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty'] },
      value: { type: 'string', description: '比較值；op 為 in 時用 values' },
      values: { type: 'array', items: { type: 'string' } },
    },
    required: ['column', 'op'],
  },
};
const normalizeFilters = list => (list || []).map(f => ({ ...f, value: f.op === 'in' ? (f.values || f.value) : f.value }));
const pairs = list => Object.fromEntries((list || []).map(p => [p.param, p]));

const TABLE_ROWS = 2000;
const CHART_POINTS = 60;

const CORE_TOOLS = [
  {
    name: 'analyze_data', label: '統計資料',
    description: '對已查到的資料集做篩選、分組、統計、排序，產生新的資料集。任何加總、平均、筆數、排名都必須用這個工具，不可自己心算。columns 只取部分欄位。',
    parameters: {
      type: 'object',
      properties: {
        datasetId: { type: 'string' },
        filters: FILTERS,
        groupBy: { type: 'array', items: { type: 'string' } },
        metrics: { type: 'array', items: { type: 'object', properties: { op: { type: 'string', enum: ['count', 'sum', 'avg', 'min', 'max', 'count_distinct'] }, column: { type: 'string' }, as: { type: 'string', description: '結果欄名' } }, required: ['op'] } },
        sort: { type: 'array', items: { type: 'object', properties: { column: { type: 'string' }, desc: { type: 'boolean' } }, required: ['column'] } },
        columns: { type: 'array', items: { type: 'string' } },
        limit: { type: 'integer' },
        title: { type: 'string' },
      },
      required: ['datasetId'],
    },
    handler: (ctx, a) => {
      const ds = ctx.datasets.get(a.datasetId);
      return preview(ctx.datasets.add({ ...analyze(ds, { ...a, filters: normalizeFilters(a.filters) }), title: a.title || ds.title, noExport: ds.noExport }));
    },
  },
  {
    name: 'show_table', label: '整理表格',
    description: '把資料集以表格顯示給使用者（可排序、下載 Excel）。資料超過 5 筆時用這個，不要在文字裡逐筆列出。columns 可挑欄位與順序。',
    parameters: { type: 'object', properties: { datasetId: { type: 'string' }, title: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } } }, required: ['datasetId', 'title'] },
    handler: (ctx, a) => {
      const ds = ctx.datasets.get(a.datasetId);
      const r = analyze(ds, { columns: a.columns || [] });
      ctx.emit({ type: 'table', payload: { title: a.title, columns: r.columns, rows: r.rows.slice(0, TABLE_ROWS), total: r.rows.length, truncated: r.rows.length > TABLE_ROWS, noExport: ds.noExport } });
      return { ok: true, shown: Math.min(r.rows.length, TABLE_ROWS), note: '表格已顯示給使用者，回覆不要重複列出內容' };
    },
  },
  {
    name: 'show_chart', label: '繪製圖表',
    description: '把資料集畫成圖表。bar＝比較、line＝時間趨勢、pie＝占比（6 類以內）。x 是分類欄，series 是數值欄（最多 4 個，單位要相同）。通常先用 analyze_data 分組統計。',
    parameters: {
      type: 'object',
      properties: {
        datasetId: { type: 'string' }, title: { type: 'string' }, chart: { type: 'string', enum: ['bar', 'line', 'pie'] },
        x: { type: 'string' }, series: { type: 'array', items: { type: 'string' } }, unit: { type: 'string', description: '數值單位，例如 萬、戶' },
      },
      required: ['datasetId', 'title', 'chart', 'x', 'series'],
    },
    handler: (ctx, a) => {
      const ds = ctx.datasets.get(a.datasetId);
      const series = (a.series || []).slice(0, 4);
      const { rows } = analyze(ds, { columns: [a.x, ...series] });
      if (!rows.length) return { error: '沒有資料可以畫圖' };
      if (rows.length > CHART_POINTS) return { error: `共 ${rows.length} 個分類，超過 ${CHART_POINTS} 個，請先分組或取前幾名` };
      ctx.emit({ type: 'chart', payload: { title: a.title, chart: a.chart, x: a.x, series, unit: a.unit || '', rows } });
      return { ok: true, note: '圖表已顯示給使用者' };
    },
  },
  {
    name: 'open_page', label: '準備頁面連結',
    description: '在回覆附上「前往頁面」按鈕。使用者問在哪裡設定、要自己操作、或要開啟某筆資料時使用。pageId 只能用【頁面】清單裡的。',
    parameters: {
      type: 'object',
      properties: {
        pageId: { type: 'string' }, project: { type: 'string', description: '建案編號；與建案無關的頁面不用填' },
        params: { type: 'array', description: '頁面參數', items: { type: 'object', properties: { name: { type: 'string' }, value: { type: 'string' } }, required: ['name', 'value'] } },
        label: { type: 'string', description: '按鈕文字，例如「開啟 A-3」' },
      },
      required: ['pageId'],
    },
    handler: (ctx, a) => {
      const page = ctx.registry.pages.get(a.pageId);
      if (!page) return { error: '沒有這個頁面' };
      const projectId = page.projectScoped ? (a.project || ctx.projectId) : null;
      if (page.projectScoped && !projectId) return { error: '請指定建案' };
      if (!ctx.access.can(page.requires, projectId)) return { error: '使用者沒有這個頁面的權限' };
      const params = Object.fromEntries((a.params || []).filter(p => page.params?.[p.name]).map(p => [p.name, String(p.value).slice(0, 200)]));
      ctx.emit({ type: 'action', payload: { pageId: page.id, label: a.label || `前往${page.label}`, projectId, projectName: ctx.access.projects.get(projectId)?.projectName || '', params } });
      return { ok: true };
    },
  },
  {
    name: 'ask_user', label: '確認需求',
    description: '資訊不足、對象不明確（多個候選）時，以選項詢問使用者。能從畫面、資料或前文判斷的不要問。',
    parameters: {
      type: 'object',
      properties: {
        questions: {
          type: 'array', maxItems: 3,
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: '簡短問題' },
              type: { type: 'string', enum: ['single', 'multiple', 'text', 'number', 'date'] },
              options: { type: 'array', items: { type: 'string' } },
            },
            required: ['label', 'type'],
          },
        },
      },
      required: ['questions'],
    },
    handler: (ctx, a) => {
      const questions = (a.questions || []).slice(0, 3).filter(q => q?.label);
      if (!questions.length) return { error: '沒有問題內容' };
      ctx.emit({ type: 'question', payload: { questions, answered: false } });
      ctx.stop = true;
      return { ok: true };
    },
  },
  {
    name: 'get_operation_details', label: '確認可用欄位',
    description: '取得修改操作的完整參數說明。提出修改前必須先看過該操作的參數。',
    parameters: { type: 'object', properties: { operationIds: { type: 'array', items: { type: 'string' }, maxItems: 6 } }, required: ['operationIds'] },
    handler: (ctx, a) => ({
      operations: (a.operationIds || []).slice(0, 6).map(id => {
        const o = ctx.operations.get(id);
        if (!o) return { id, error: '沒有這項操作，或使用者沒有權限' };
        ctx.seenOperations.add(id);
        return { id, label: o.label, description: o.description, projectScoped: o.projectScoped, maxItems: o.maxItems, irreversible: o.irreversible, itemParameters: o.params };
      }),
    }),
  },
  {
    name: 'propose_operation', label: '準備預覽卡',
    description: '建立修改的預覽卡，使用者按確認後才會執行。items 是要處理的每一筆（參數見 get_operation_details）。多筆用同一次呼叫的多個 items，不要分成多張卡。資料量大或需要逐列計算時改用 fromDataset，不要自己抄寫或心算。',
    parameters: {
      type: 'object',
      properties: {
        operationId: { type: 'string' },
        project: { type: 'string', description: '建案編號；與建案無關的操作不用填' },
        itemsJson: { type: 'string', description: 'JSON 陣列字串，每個元素是一筆參數物件，例如 [{"unitId":"A-3","status":"小訂"}]' },
        fromDataset: {
          type: 'object',
          description: '由資料集的每一列產生一筆',
          properties: {
            datasetId: { type: 'string' },
            filters: FILTERS,
            map: { type: 'array', description: '參數取自哪個欄位', items: { type: 'object', properties: { param: { type: 'string' }, column: { type: 'string' } }, required: ['param', 'column'] } },
            computed: { type: 'array', description: '由欄位計算：add 加、multiply 乘、percent 調整百分比', items: { type: 'object', properties: { param: { type: 'string' }, column: { type: 'string' }, op: { type: 'string', enum: ['add', 'multiply', 'percent'] }, value: { type: 'number' }, decimals: { type: 'integer', description: '小數位數，預設 0' } }, required: ['param', 'column', 'op', 'value'] } },
            constantsJson: { type: 'string', description: '每一筆都相同的參數，JSON 物件字串' },
            nested: {
              type: 'object', description: '第二個資料集：依比對欄把它的列掛到每一筆的陣列參數（例如每筆請佣底下的獎金明細）',
              properties: {
                datasetId: { type: 'string' }, param: { type: 'string', description: '陣列參數名' }, filters: FILTERS,
                join: { type: 'array', description: '主資料的參數＝第二個資料集的欄位', items: { type: 'object', properties: { param: { type: 'string' }, column: { type: 'string' } }, required: ['param', 'column'] } },
                map: { type: 'array', description: '子項目參數取自哪個欄位', items: { type: 'object', properties: { param: { type: 'string' }, column: { type: 'string' } }, required: ['param', 'column'] } },
                collect: { type: 'object', description: '多個金額欄收成陣列：每欄一筆 {nameKey: 欄名, valueKey: 值}', properties: { param: { type: 'string' }, nameKey: { type: 'string' }, valueKey: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } } }, required: ['param', 'nameKey', 'valueKey', 'columns'] },
              },
              required: ['datasetId', 'param', 'join', 'map'],
            },
          },
          required: ['datasetId'],
        },
      },
      required: ['operationId'],
    },
    handler: propose,
  },
  {
    name: 'search_help', label: '查詢操作說明',
    description: '搜尋系統操作說明：功能在哪裡、怎麼設定、某個欄位的意思與規則。使用者問「怎麼做」「在哪裡」「為什麼」時使用。',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    handler: (ctx, a) => knowledge.searchHelp(ctx, a.query),
  },
  {
    name: 'search_company_knowledge', label: '查詢公司資料',
    description: '搜尋管理員維護的公司知識：規章、話術、常見問答、建案特色。',
    parameters: { type: 'object', properties: { query: { type: 'string' }, project: { type: 'string', description: '建案編號，不填則只找目前建案與通用資料' } }, required: ['query'] },
    handler: (ctx, a) => knowledge.searchCustom(ctx, a.query, a.project),
  },
  {
    name: 'search_documents', label: '搜尋建案文件',
    description: '依關鍵字搜尋已上傳到系統的建案文件與圖檔（合約範本、建材設備、銷售圖面、戶別文件、驗屋報告等），回傳文件清單。要看內容再用 read_document。',
    parameters: { type: 'object', properties: { query: { type: 'string', description: '檔名、類型、戶別等關鍵字；留空列出全部' }, project: { type: 'string', description: '建案編號，不填為目前建案' } }, required: ['query'] },
    handler: (ctx, a) => knowledge.searchDocuments(ctx, a.query, a.project),
  },
  {
    name: 'read_document', label: '閱讀文件',
    description: '讀取 search_documents 找到的文件內容。PDF 與文字檔回傳文字；圖片與掃描檔會直接附上畫面讓你看。資料夾會回傳裡面的檔案清單。',
    parameters: { type: 'object', properties: { documentId: { type: 'string' }, page: { type: 'integer', description: '長文件的第幾段，或掃描 PDF 的起始頁；預設 1' } }, required: ['documentId'] },
    handler: (ctx, a) => knowledge.readDocument(ctx, a.documentId, { page: a.page }),
  },
  {
    name: 'view_attachment', label: '查看附件',
    description: '重新查看使用者先前在這個對話上傳的附件。試算表會成為資料集，圖片與 PDF 會附上畫面。',
    parameters: { type: 'object', properties: { attachmentId: { type: 'string' } }, required: ['attachmentId'] },
    handler: async (ctx, a) => {
      const meta = ctx.attachmentIndex.get(a.attachmentId);
      if (!meta) return { error: '這個對話沒有這個附件' };
      const file = await attachments.read(ctx.access, ctx.threadId, meta);
      if (file.kind === 'sheet') return { sheets: attachments.registerSheets(ctx.datasets, file).map(preview) };
      ctx.attachMedia([file]);
      return { ok: true, note: '附件內容已附在下一則訊息' };
    },
  },
];

const jsonArg = (text, label, fallback) => {
  if (text === undefined || text === null || text === '') return fallback;
  if (typeof text === 'object') return text;
  try { return JSON.parse(text); } catch { throw new Error(`${label} 不是有效的 JSON`); }
};

async function propose(ctx, a) {
  const operation = ctx.operations.get(a.operationId);
  if (!operation) return { error: '沒有這項操作，或使用者沒有權限' };
  if (!ctx.seenOperations.has(operation.id)) {
    ctx.seenOperations.add(operation.id);
    return { error: '請先確認參數再提出', itemParameters: operation.params, description: operation.description };
  }
  const projectId = operation.projectScoped ? (a.project || ctx.projectId) : null;
  const project = projectId ? ctx.access.projects.get(projectId) : null;
  if (operation.projectScoped && !project) return { error: '請指定使用者有權限的建案編號' };
  if (!ctx.access.can(operation.requires, projectId)) return { error: `使用者沒有${project ? `「${project.projectName}」的` : ''}這項操作權限` };

  let items;
  if (a.fromDataset) {
    const f = a.fromDataset;
    items = rowsToItems(ctx.datasets.get(f.datasetId), {
      filters: normalizeFilters(f.filters), computed: pairs(f.computed),
      map: Object.fromEntries((f.map || []).map(m => [m.param, m.column])),
      constants: jsonArg(f.constantsJson, 'constantsJson', {}),
    });
    if (f.nested) {
      const n = f.nested;
      attachRows(items, ctx.datasets.get(n.datasetId), {
        param: n.param, join: n.join, collect: n.collect, filters: normalizeFilters(n.filters),
        map: Object.fromEntries((n.map || []).map(m => [m.param, m.column])),
      });
    }
  } else {
    items = jsonArg(a.itemsJson, 'itemsJson', null);
    if (items && !Array.isArray(items)) items = [items];
  }
  if (!items || !items.length) return { error: '沒有要處理的項目' };
  if (items.length > operation.maxItems) return { error: `一次最多 ${operation.maxItems} 筆，目前 ${items.length} 筆` };

  const errors = [];
  const valid = items.map((item, index) => {
    const r = validate(operation.params, item);
    if (r.errors.length) errors.push({ index, message: r.errors.join('；') });
    // 附件編號只能是使用者在這個對話上傳的圖片或 PDF
    for (const [k, p] of Object.entries(operation.params.properties || {})) {
      const id = p.format === 'attachment' ? r.value?.[k] : null;
      if (id && (!ctx.attachmentIndex.has(id) || ctx.attachmentIndex.get(id).kind === 'sheet')) errors.push({ index, message: `${p.title}：這個對話沒有這個圖片或 PDF，請使用者先上傳` });
    }
    return r.value;
  });
  if (!errors.length && operation.validate) {
    errors.push(...((await operation.validate(ctx.forProject(projectId), valid)) || []).filter(Boolean));
  }
  if (errors.length) return { error: '內容有誤，請修正後重新提出；缺少的資訊用 ask_user 詢問', details: errors.slice(0, 10) };

  const proposal = await proposals.create(ctx, { operation, project, items: valid, threadId: ctx.threadId, sourceMessage: ctx.message });
  ctx.emit({ id: proposal.proposalId, type: 'proposal', payload: proposal });
  return { ok: true, count: valid.length, note: '預覽卡已顯示，尚未執行。請使用者確認，不可說已完成。' };
}

module.exports = { CORE_TOOLS, CORE_MAP: new Map(CORE_TOOLS.map(t => [t.name, t])) };
