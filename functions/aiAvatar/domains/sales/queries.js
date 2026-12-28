// 銷控與報價的查詢工具。rows 欄名與畫面一致；需底價、買方者限銷控系統
const { Timestamp } = require('firebase-admin/firestore');
const { D, CONTROL, QUOTE_OR_CONTROL, SUPER, salesCaps, wan, unitPrice, byId, includes, floorNo, isDeal } = require('./common');
const { TOOL_MAP } = require('../../../salesAi/tools');
const { dealTotalWan } = require('../../../utils/dealTotal');
const { getUnitDealParkings, isPreparatoryParkingStatus } = require('../../../utils/salesStatusGroups');
const { resolveCancelledParkings } = require('../../../utils/cancelledParking');
const { getEligibleRecipients } = require('../../../utils/getEligibleRecipients');
const { normalizeCycle, quoteTotals, quoteStatusOf, QUOTE_STATUSES } = require('../../../utils/subscriptionPipeline');

const num = D.num;
const names = v => D.formatSalespersons(v, '、', '') || null;
const sum = (list, key) => list.reduce((s, x) => s + (Number(x[key]) || 0), 0);
const str = description => ({ type: 'string', description });

const loadProject = async ctx => (await ctx.db.collection('projects').doc(ctx.projectId).get()).data() || {};
const listBy = async (ctx, collection) => (await ctx.db.collection(collection).where('projectId', '==', ctx.projectId).get()).docs.map(d => ({ id: d.id, ...d.data() }));

function filterUnits(data, a) {
  let list = data.units;
  if (a.unitIds?.length) {
    const keys = new Set(a.unitIds.flatMap(x => [...D.idKeys(x)]));
    list = list.filter(u => keys.has(D.normalizeId(u.unitId)) || keys.has(D.normalizeId(u.unitId).replace(/-/g, '')));
  }
  if (a.building) {
    const b = String(a.building).trim().toUpperCase().replace(/棟$/, '');
    list = list.filter(u => String(u.building || '').toUpperCase().replace(/棟$/, '') === b || String(u.unitId).toUpperCase().split(/[-－]/)[0] === b);
  }
  if (a.floorFrom !== undefined) list = list.filter(u => floorNo(u.floor) >= a.floorFrom);
  if (a.floorTo !== undefined) list = list.filter(u => floorNo(u.floor) && floorNo(u.floor) <= a.floorTo);
  if (a.status) {
    const s = String(a.status).trim();
    if (['可售', '空', '未售'].includes(s)) list = list.filter(u => !u.salesStatus_backend);
    else if (['已售', '成交'].includes(s)) list = list.filter(u => isDeal(u.salesStatus_backend, data.tierOverrides));
    else list = list.filter(u => includes(u.salesStatus_backend, s));
  }
  if (a.salesperson) list = list.filter(u => D.normalizeSalespersons(u.salesperson).some(n => includes(n, a.salesperson)));
  if (a.buyerName) list = list.filter(u => includes(u.buyerName, a.buyerName));
  if (a.keyword) list = list.filter(u => includes(u.unitId, a.keyword) || includes(u.remarks, a.keyword));
  if (a.propertyType) list = list.filter(u => (a.propertyType === '店面') === (u.layout === '店面'));
  return list.slice().sort(byId('unitId'));
}

/** 一戶一列；金額算法與銷控系統列表一致（成交總價即時計算、準備購買車位不計入） */
function unitRow(u, data, detail) {
  const deal = getUnitDealParkings(u.unitId, data.parkings, u.salesStatus_backend);
  // 加購或保留：綁定本戶、準備購買狀態且不算成交車位
  const held = data.parkings.filter(p => p.buyerUnitId === u.unitId && isPreparatoryParkingStatus(p.status_backend) && !deal.includes(p));
  const ping = num(u.area_house_ping);
  const sold = isDeal(u.salesStatus_backend, data.tierOverrides);
  const floorTotal = (num(u.price_floor_house_total) || 0) + sum(deal, 'price_floor');
  const dealTotal = dealTotalWan(u, data.parkings) || null;
  const terrace = num(u.area_terrace_ping) || 0;
  const row = {
    戶別: u.unitId, 棟別: u.building || null, 樓層: u.floor ?? null, 格局: u.layout || null,
    房屋坪數: ping, 主建物坪數: num(u.area_main_ping), 露臺坪數: terrace || null,
    銷控狀態: u.salesStatus_backend || '可售', 銷售人員: names(u.salesperson),
    買方姓名: u.buyerName || null, 買方電話: u.buyerPhone || null, 合約方式: u.contractType || null,
    房屋表價: num(u.price_list_house_only), 露臺表價: terrace ? num(u.price_list_terrace) : null,
    總表價: num(u.price_list_house_total), 表價單價: unitPrice(num(u.price_list_house_total), ping),
    房屋底價: num(u.price_floor_house_only), 露臺底價: terrace ? num(u.price_floor_terrace) : null,
    總底價: num(u.price_floor_house_total), 底價單價: unitPrice(num(u.price_floor_house_total), ping),
    車位: deal.map(p => p.spotId).join('、') || null,
    車位表價: deal.length ? wan(sum(deal, 'price_list')) : null,
    車位底價: deal.length ? wan(sum(deal, 'price_floor')) : null,
    車位成交價: deal.length ? wan(sum(deal, 'price_transaction')) : null,
    加購或保留車位: held.map(p => p.spotId).join('、') || null,
    房屋成交價: num(u.price_transaction_house),
    成交總價: dealTotal,
    成交單價: unitPrice(num(u.price_transaction_house), ping),
    合計底價: floorTotal ? wan(floorTotal) : null,
    價差: sold && dealTotal && floorTotal ? wan(dealTotal - floorTotal) : null,
    小訂日期: D.toDateStr(u.payment_deposit_date), 補足日期: D.toDateStr(u.payment_complete_date), 簽約日期: D.toDateStr(u.payment_contract_date),
  };
  if (!detail) return row;
  const address = prefix => [u[`${prefix}City`], u[`${prefix}District`], u[`${prefix}Detail`]].filter(Boolean).join('') || null;
  return {
    ...row,
    身分證字號: u.buyerIdNumber || null, 出生年月日: D.formatRocDate(u.buyerDateOfBirth), EMAIL: u.buyerEmail || null,
    是否首購: typeof u.isFirstTimeBuyer === 'boolean' ? (u.isFirstTimeBuyer ? '是' : '否') : null,
    通訊地址: address('buyerMailingAddress'), 戶籍地址: address('buyerPermanentAddress'),
    配套房屋總價: num(u.price_package_deal), 優付: u.isPreferredPayment === true ? '是' : null,
    房屋價款比例: num(u.housePriceRatio), 土地價款比例: num(u.landPriceRatio), 價格備註: u.priceRemarks || null,
    文字標籤: (Array.isArray(u.unitTags) ? u.unitTags : []).map(t => t?.text).filter(Boolean).join('、') || null,
    加註說明: String(u.unitAnnotation?.html || '').replace(/<[^>]+>/g, ' ').trim() || null,
    備註: u.remarks || null,
    戶別圖片數: Array.isArray(u.salesImages) ? u.salesImages.length : 0,
  };
}

// 報價系統可見欄位（functions 端對應 src/utils/quoteFieldVisibility.js）
function quoteFields(unit, project) {
  const base = { priceTotal: true, unitPrice: true, areaTotal: true, layoutType: true };
  for (const source of [project.quoteFieldDefaults, unit.quoteFieldOverrides]) {
    for (const k of Object.keys(base)) if (typeof source?.[k] === 'boolean') base[k] = source[k];
  }
  return base;
}

const JOB_STATUS = { pending: '待執行', running: '執行中', done: '已完成', cancelled: '已取消', failed: '失敗', reverting: '還原中', reverted: '已還原' };
const time = v => D.toDateTimeStr(v);

const tools = [
  {
    name: 'sales_units', label: '查詢戶別', requires: CONTROL,
    description: '銷控系統戶別清單，可售戶、已售戶、底價、表價、成交、價差、買方、銷售人員都用這個。金額單位萬。回傳欄位：戶別、棟別、樓層、銷控狀態、銷售人員、買方姓名、房屋表價（批次改表價用這欄）、總表價、房屋底價（批次改底價用這欄）、總底價、車位、房屋成交價、成交總價、合計底價、價差（成交總價−合計底價）、各日期等。成交統計請接著用 analyze_data。detail=true 另含證號、生日、地址、價格備註、標籤、備註。',
    parameters: { type: 'object', properties: {
      unitIds: { type: 'array', items: { type: 'string' }, description: '指定戶別' },
      building: str('棟別，例如 A'), floorFrom: { type: 'integer' }, floorTo: { type: 'integer' },
      status: str('銷控狀態名稱；「可售」＝空狀態；「已售」＝小訂／補足／簽約等成交類'),
      salesperson: str('銷售人員'), buyerName: str('買方姓名'), keyword: str('戶別或備註關鍵字'),
      propertyType: { type: 'string', enum: ['住家', '店面'] }, detail: { type: 'boolean' },
    } },
    async handler(ctx, args) {
      const data = await D.loadProjectData(ctx.db, ctx.projectId);
      return { rows: filterUnits(data, args).map(u => unitRow(u, data, args.detail === true || args.unitIds?.length === 1)) };
    },
  },
  {
    name: 'sales_parkings', label: '查詢車位', requires: CONTROL,
    description: '車位清單與配置：可售車位、哪一戶配哪個車位、保留到期。回傳：車位編號、樓層、類型、車位形式、尺寸、狀態、可配置、對應戶別、買方姓名、銷售人員、表價、底價、成交價、保留到期、保留人、備註。',
    parameters: { type: 'object', properties: {
      spotIds: { type: 'array', items: { type: 'string' } }, floor: str('樓層，例如 B3'), status: str('狀態；「可售」＝空狀態'),
      available: { type: 'boolean', description: '只列可配置（未綁戶別且無狀態）' }, unitId: str('對應戶別'), type: str('類型、形式或尺寸關鍵字'),
    } },
    async handler(ctx, args) {
      const data = await D.loadProjectData(ctx.db, ctx.projectId);
      let list = data.parkings;
      if (args.spotIds?.length) { const keys = new Set(args.spotIds.map(D.normalizeId)); list = list.filter(p => keys.has(D.normalizeId(p.spotId))); }
      if (args.floor) list = list.filter(p => includes(p.floor, args.floor) || includes(p.spotId, args.floor));
      if (args.status) list = list.filter(p => (['可售', '空'].includes(args.status) ? !p.status_backend : includes(p.status_backend, args.status)));
      if (args.available) list = list.filter(p => !p.status_backend && !p.buyerUnitId);
      if (args.unitId) { const keys = D.idKeys(args.unitId); list = list.filter(p => keys.has(D.normalizeId(p.buyerUnitId)) || keys.has(D.normalizeId(p.buyerUnitId).replace(/-/g, ''))); }
      if (args.type) list = list.filter(p => [p.type, p.type2, p.size].some(v => includes(v, args.type)));
      return { rows: list.slice().sort(byId('spotId')).map(p => ({
        車位編號: p.spotId, 樓層: p.floor || null, 類型: p.type || null, 車位形式: p.type2 || null, 尺寸: p.size || null,
        狀態: p.status_backend || '可售', 可配置: !p.status_backend && !p.buyerUnitId ? '是' : '否',
        對應戶別: p.buyerUnitId || null, 買方姓名: p.buyerName || null, 銷售人員: names(p.salesperson),
        表價: num(p.price_list), 底價: num(p.price_floor), 成交價: num(p.price_transaction),
        保留到期: D.toDateStr(p.reservedUntil), 保留人: p.reservedBy || null, 備註: p.remarks || null,
      })) };
    },
  },
  {
    name: 'sales_summary', label: '銷售摘要', requires: CONTROL,
    description: '整案摘要（戶數、各狀態戶數、成交總額、可售表價合計、車位、各銷售人員成交戶數）與本案可用選項（銷控狀態、銷售人員、合約方式、棟別）。修改戶別前要選項時也用這個。',
    async handler(ctx) {
      const data = await D.loadProjectData(ctx.db, ctx.projectId);
      const project = await loadProject(ctx);
      const summary = await TOOL_MAP.get_project_summary.handler({ db: ctx.db, projectId: ctx.projectId, caps: salesCaps(), data }, {});
      return {
        ...summary,
        銷控狀態選項: ['可售', ...data.statusNames], 銷售人員名單: data.personnel.map(p => p.name),
        合約方式選項: project.contractTypes || [], 棟別: [...new Set(data.units.map(u => u.building).filter(Boolean))].sort(),
      };
    },
  },
  {
    name: 'sales_status_changes', label: '查詢成交與異動', requires: CONTROL,
    description: '某期間的銷控狀態異動，以及小訂／補足／簽約日期落在期間的戶別。問今天、本週、某月成交或異動一律用這個。回傳：來源、時間、戶別、舊狀態、新狀態、異動類型、操作人員、銷售人員、房屋成交價。',
    parameters: { type: 'object', properties: { from: str('起日 YYYY-MM-DD，也接受 今天／昨天'), to: str('迄日，省略同起日'), unitId: str('只看某戶') }, required: ['from'] },
    async handler(ctx, args) {
      const r = await TOOL_MAP.find_status_changes.handler({ db: ctx.db, projectId: ctx.projectId, caps: salesCaps() }, args);
      if (r.error) return r;
      return {
        rows: [
          ...r.狀態異動紀錄.map(c => ({ 來源: '狀態異動', ...c })),
          ...r.付款日期落在區間的戶別.map(p => ({ 來源: '付款日期', 時間: p.付款日期.join('、'), 戶別: p.戶別, 新狀態: p.目前狀態, 銷售人員: p.銷售人員 || null, 房屋成交價: p.房屋成交價_萬 })),
        ],
        note: `區間 ${r.區間}；「付款日期」列代表該日期落在區間，不一定是當天才改狀態`,
      };
    },
  },
  {
    name: 'sales_cancelled_records', label: '查詢退戶紀錄', requires: CONTROL,
    description: '退戶紀錄。回傳：紀錄編號、戶別、買方、銷售人員、原狀態、退戶日期、退戶原因、房屋成交價、車位、成交總價、操作人員、備註、備註留言（[編號] 內容）、紀錄狀態。',
    parameters: { type: 'object', properties: { unitId: str('戶別'), from: str('退戶日起 YYYY-MM-DD'), to: str('退戶日迄'), includeDeleted: { type: 'boolean' }, includeRestored: { type: 'boolean' } } },
    async handler(ctx, args) {
      const rows = (await listBy(ctx, 'cancelledPurchases'))
        .filter(d => (args.includeDeleted || !d._isDeleted) && (args.includeRestored || !d._isRestored))
        .filter(d => !args.unitId || D.idKeys(args.unitId).has(D.normalizeId(d.unitId)))
        .map(d => {
          const meta = d._cancellationMeta || {};
          const parking = resolveCancelledParkings(d);
          const house = num(d.price_transaction_house);
          const total = (house || 0) + sum(parking.filter(p => p.countsToDeal), 'price_transaction');
          return {
            紀錄編號: d.id, 戶別: d.unitId, 買方姓名: d.buyerName || null, 買方電話: d.buyerPhone || null, 銷售人員: names(d.salesperson),
            原狀態: d.salesStatus_backend || null, 退戶日期: D.toDateStr(meta.cancellationDate || d.cancellationDate),
            退戶原因: (d.cancelReasons || []).join('、') || null, 房屋成交價: house, 車位: parking.map(p => p.spotId).join('、') || null,
            成交總價: total ? wan(total) : null, 操作人員: meta.operatorName || null, 備註: d.remarks || null,
            備註留言: (d.remarkNotes || []).map(n => `[${n.noteId}] ${n.content}`).join('\n') || null,
            紀錄狀態: d._isDeleted ? '已刪除' : d._isRestored ? '已復原' : '有效',
          };
        })
        .filter(r => (!args.from || r.退戶日期 >= args.from) && (!args.to || r.退戶日期 <= args.to));
      return { rows: rows.sort((a, b) => String(b.退戶日期).localeCompare(String(a.退戶日期))) };
    },
  },
  {
    name: 'sales_scheduled_updates', label: '查詢排程更新', requires: CONTROL,
    description: '排程更新（指定時間調價或 Excel 更新）清單。回傳：排程編號、類型、狀態、執行時間、內容、建立人。給 jobId 另回傳實際異動的戶別與車位。',
    parameters: { type: 'object', properties: { status: { type: 'string', enum: Object.values(JOB_STATUS) }, jobId: str('排程編號') } },
    async handler(ctx, args) {
      if (args.jobId) {
        const ref = ctx.db.collection('scheduledUpdates').doc(args.jobId);
        const job = (await ref.get()).data();
        if (!job || job.projectId !== ctx.projectId) return { error: '找不到排程' };
        const changes = (await ref.collection('changes').get()).docs.map(d => d.data());
        return { rows: changes.flatMap(c => Object.entries(c.fields || {}).map(([field, v]) => ({
          對象: c.id, 類型: c.kind === 'parking' ? '車位' : '戶別', 欄位: D.FIELD_LABELS[field] || field, 原值: v?.from ?? null, 新值: v?.to ?? null,
        }))), note: `${job.summary || ''}（${JOB_STATUS[job.status] || job.status}）` };
      }
      const jobs = (await listBy(ctx, 'scheduledUpdates')).filter(j => j.status);
      return { rows: jobs
        .map(j => ({
          排程編號: j.id, 類型: j.type === 'excel' ? 'Excel' : '調價', 狀態: JOB_STATUS[j.status] || j.status,
          執行時間: time(j.runAt), 內容: j.summary || null, 建立人: j.createdBy?.name || null,
        }))
        .filter(r => !args.status || r.狀態 === args.status)
        .sort((a, b) => String(b.執行時間).localeCompare(String(a.執行時間))) };
    },
  },
  {
    name: 'sales_quote_approvals', label: '查詢底價送審', requires: CONTROL,
    description: '報價低於底價、已通知主管的送審紀錄（系統只記錄送審，沒有線上核准狀態）。回傳：送審時間、戶別、銷售、報價總價、底價總價、差額、通知主管。',
    parameters: { type: 'object', properties: { from: str('起日 YYYY-MM-DD'), to: str('迄日'), unitId: str('戶別') } },
    async handler(ctx, args) {
      let query = ctx.db.collection('projects').doc(ctx.projectId).collection('quoteApprovalRequests');
      if (args.from) query = query.where('createdAt', '>=', Timestamp.fromDate(new Date(`${args.from}T00:00:00+08:00`)));
      if (args.to) query = query.where('createdAt', '<=', Timestamp.fromDate(new Date(`${args.to}T23:59:59+08:00`)));
      const list = (await query.get()).docs.map(d => d.data()).filter(x => !args.unitId || D.idKeys(args.unitId).has(D.normalizeId(x.unitId)));
      return { rows: list.map(x => ({
        送審時間: time(x.createdAt), 戶別: x.unitId, 銷售: x.salesName || null, 操作人: x.operatorName || null,
        報價總價: x.quoteTotal ?? null, 底價總價: x.floorTotal ?? null, 差額: x.diff ?? null, 每坪差額: x.diffPerPing ?? null,
        通知主管: (x.supervisors || []).map(s => `${s.name}${s.status === 'sent' ? '' : '（未送達）'}`).join('、') || null,
      })).sort((a, b) => String(b.送審時間).localeCompare(String(a.送審時間))) };
    },
  },
  {
    name: 'sales_quote_settings', label: '查詢報價設定', requires: CONTROL,
    description: '報價系統設定：核准主管與授權額度、可指定的主管名單（含帳號代碼，修改主管時用）、報價方案、報價備註。',
    async handler(ctx) {
      const [project, remark, plans, candidates, templates] = await Promise.all([
        loadProject(ctx),
        ctx.db.collection('quoteRemarks').doc(ctx.projectId).get(),
        ctx.db.collection('quotePlans').doc(ctx.projectId).get(),
        getEligibleRecipients(ctx.projectId, ctx.db, { systems: ['銷控系統'], excludeRoles: ['超級管理員'], includeUnreachable: true }),
        ctx.db.collection('paymentTermTemplates').where('projectId', '==', ctx.projectId).get(),
      ]);
      const approvers = project.quoteApprovers || [];
      return {
        授權額度_萬: Number(project.quoteFloorTolerance) || 0,
        核准主管: approvers.map(k => candidates.find(c => c.userKey === k)?.name || k),
        可指定主管: candidates.map(c => ({ 帳號代碼: c.userKey, 姓名: c.name, 可通知: c.hasLine || c.hasEmail ? '是' : '否' })),
        報價方案: (plans.data()?.plans || []).map(p => ({ 名稱: p.name, 說明: p.note || undefined, 啟用時間: p.activeFrom || undefined, 結束時間: p.activeUntil || undefined })),
        期款範本: templates.docs.map(d => d.data()).filter(t => t.paymentCategory !== '配套期款').map(t => t.templateName),
        報價備註: String(remark.data()?.content || '').replace(/<\/(p|div|li)>|<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').trim() || null,
      };
    },
  },
  {
    name: 'sales_quote_units', label: '查詢可報價戶別', requires: QUOTE_OR_CONTROL,
    description: '報價系統看得到的戶別與表價（不含底價、成交價、買方），沒有銷控系統權限的使用者查價格用這個。回傳：戶別、棟別、樓層、格局、房屋坪數、總表價、表價單價、銷售狀態。',
    parameters: { type: 'object', properties: { building: str('棟別'), floorFrom: { type: 'integer' }, floorTo: { type: 'integer' }, unitIds: { type: 'array', items: { type: 'string' } }, onlyAvailable: { type: 'boolean', description: '只列未售' } } },
    async handler(ctx, args) {
      const [project, units] = await Promise.all([loadProject(ctx), listBy(ctx, 'salesHouseholds')]);
      const list = filterUnits({ units: units.filter(u => u.unitId), parkings: [] }, args)
        .filter(u => !args.onlyAvailable || !u.salesStatus_quote);
      return { rows: list.map(u => {
        const show = quoteFields(u, project);
        // 報價系統已售戶不顯示價格
        const price = show.priceTotal && u.salesStatus_quote !== '已售' ? num(u.price_list_house_total) : null;
        const ping = show.areaTotal ? num(u.area_house_ping) : null;
        return {
          戶別: u.unitId, 棟別: u.building || null, 樓層: u.floor ?? null, 格局: show.layoutType ? u.layout || null : null,
          房屋坪數: ping, 總表價: price, 表價單價: show.unitPrice ? unitPrice(price, ping) : null, 銷售狀態: u.salesStatus_quote || '可售',
        };
      }) };
    },
  },
  {
    name: 'sales_images', label: '查詢戶別圖片', requires: CONTROL,
    description: '建案圖庫與戶別引用的圖片。回傳：圖片名稱、使用戶別、戶數。給 unitId 只列該戶的圖片。',
    parameters: { type: 'object', properties: { unitId: str('戶別'), keyword: str('圖片名稱關鍵字') } },
    async handler(ctx, args) {
      const [images, units] = await Promise.all([listBy(ctx, 'salesImages'), listBy(ctx, 'salesHouseholds')]);
      const usedBy = name => units.filter(u => (u.salesImages || []).includes(name)).map(u => u.unitId);
      return { rows: images
        .map(i => ({ 圖片名稱: i.imageName, users: usedBy(i.imageName) }))
        .filter(i => (!args.unitId || i.users.some(u => D.idKeys(args.unitId).has(D.normalizeId(u)))) && (!args.keyword || includes(i.圖片名稱, args.keyword)))
        .map(({ users, ...i }) => ({ ...i, 使用戶別: users.join('、') || null, 戶數: users.length }))
        .sort(byId('圖片名稱')) };
    },
  },
  {
    name: 'sales_drawings', label: '查詢銷售圖面', requires: CONTROL,
    description: '銷售圖面清單。回傳：圖面編號（開啟或改名用）、名稱、更新人、更新時間。',
    async handler(ctx) {
      const list = await listBy(ctx, 'salesDrawings');
      return { rows: list.map(d => ({ 圖面編號: d.id, 名稱: d.name || null, 更新人: d.updatedBy?.name || null, 更新時間: time(d.updatedAt) }))
        .sort((a, b) => String(b.更新時間).localeCompare(String(a.更新時間))) };
    },
  },
  {
    name: 'sales_quote_records', label: '查詢報價單紀錄', requires: SUPER, projectScoped: false,
    description: '公司對建商開出的系統訂閱與專案服務報價單紀錄。cases=true 改列案件清單（含還沒報價的），新增或修改報價、專案服務前用它查案件編號。回傳：案件編號、輪次、編號、類型、買受人、案件、品項、金額、版本、報價日期、狀態。',
    parameters: { type: 'object', properties: { cases: { type: 'boolean', description: '列案件與最新輪次' }, keyword: str('編號、買受人、案件或品項'), month: str('YYYY-MM'), status: { type: 'string', enum: QUOTE_STATUSES.map(s => s.label) } } },
    async handler(ctx, args) {
      const snaps = await Promise.all(['subscriptions', 'serviceProjects'].map(c => ctx.db.collection(c).get()));
      const rows = snaps.flatMap((snap, i) => snap.docs.flatMap(doc => {
        const d = doc.data();
        const caseName = i ? d.serviceName || null : [d.projectName, d.systemFunction].filter(Boolean).join(' ');
        const cycles = (d.cycles || []).map(normalizeCycle);
        if (args.cases) {
          const last = cycles[cycles.length - 1];
          return [{ 案件編號: doc.id, 類型: i ? '專案服務' : '訂閱', 案件: caseName, 輪次: last?.no ?? null, 編號: last?.quote?.no || null }];
        }
        return cycles.filter(c => c.quote).map(c => ({
          案件編號: doc.id, 輪次: c.no, 編號: c.quote.no || null, 類型: i ? '專案服務' : '訂閱', 買受人: c.quote.billTo?.name || d.billTo?.name || null,
          案件: caseName,
          品項: c.quote.items?.[0]?.name || null, 金額: quoteTotals(c.quote).finalAmount, 版本: c.quote.version ?? null,
          報價日期: c.quote.date || null, 狀態: QUOTE_STATUSES.find(s => s.key === quoteStatusOf(c))?.label,
        }));
      }));
      return { rows: rows
        .filter(r => !args.keyword || [r.編號, r.買受人, r.案件, r.品項].some(v => includes(v, args.keyword)))
        .filter(r => !args.month || String(r.報價日期).startsWith(args.month))
        .filter(r => !args.status || r.狀態 === args.status)
        .sort((a, b) => String(b.報價日期).localeCompare(String(a.報價日期))) };
    },
  },
];

module.exports = { tools };
