// 驗屋預約領域共用：權限與日期格式
const { toTaipeiDateStr } = require('../../../bookingChangeNotify');

const VIEW = { systems: ['驗屋預約管理-修改', '驗屋預約管理-檢視'] };
const EDIT = { systems: ['驗屋預約管理-修改'] };

const toDate = value => {
  if (!value) return null;
  const d = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};
const day = value => toTaipeiDateStr(value) || '';
const TIME = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' });
const minute = value => { const d = toDate(value); return d ? TIME.format(d) : ''; };
const today = () => day(new Date());

module.exports = { VIEW, EDIT, toDate, day, minute, today };
