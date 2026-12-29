// 預約異動 LINE 通知：訊息內容
const { toTaipeiDateStr } = require('../bookingChangeNotify');
const { slotOf } = require('./events');

const COLOR = { green: '#248a3d', orange: '#c27400', red: '#d62d20', blue: '#0071e3', label: '#6e6e73', text: '#1d1d1f' };
const EVENT_STYLE = {
  customerCreate: { title: '新預約', color: COLOR.green },
  customerCancel: { title: '客戶取消預約', color: COLOR.red },
  adminUpdate: { title: '預約修改', color: COLOR.orange },
  adminCancel: { title: '後台取消預約', color: COLOR.red },
  adminCreate: { title: '後台新增預約', color: COLOR.green },
};

// LINE 內開啟預約時間表的 LIFF（前端 src/utils/liffApps.js 的 LIFF_IDS.inspectionCalendar），用 query 帶要開啟的預約
const CALENDAR_LIFF_ID = '2008257338-o8grV0ZD';
const bookingUrl = (projectId, appointmentId) => `https://liff.line.me/${CALENDAR_LIFF_ID}?${new URLSearchParams({
  bookingProject: projectId, ...(appointmentId ? { booking: appointmentId } : {}),
})}`;

const WEEKDAYS = '日一二三四五六';
/** yyyy-MM-dd → 1/5（二） */
function dayText(dateStr) {
  const [, year, month, day] = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
  if (!year) return '';
  return `${Number(month)}/${Number(day)}（${WEEKDAYS[new Date(Date.UTC(+year, month - 1, +day)).getUTCDay()]}）`;
}

const telUri = (phone) => {
  const digits = String(phone ?? '').replace(/[\s()-]/g, '');
  return /^\+?\d{6,15}$/.test(digits) ? `tel:${digits}` : '';
};
const clip = (value, max = 100) => {
  const text = String(value ?? '').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

const NIGHT_FROM_HOUR = 22;
const NIGHT_TO_HOUR = 8;
/** 台灣時間 22:00～08:00：訊息照樣送達，但手機不響 */
function isNight(ms) {
  const hour = new Date(ms + 8 * 60 * 60 * 1000).getUTCHours();
  return hour >= NIGHT_FROM_HOUR || hour < NIGHT_TO_HOUR;
}

function row(label, value, { color = COLOR.text, uri } = {}) {
  return {
    type: 'box', layout: 'horizontal', spacing: 'md',
    contents: [
      { type: 'text', text: label, size: 'sm', color: COLOR.label, flex: 2 },
      { type: 'text', text: value, size: 'sm', color: uri ? COLOR.blue : color, flex: 5, wrap: true, ...(uri ? { action: { type: 'uri', label: '撥打電話', uri } } : {}) },
    ],
  };
}

function buildMessage({ event, operator, changes = {}, restored = false, projectId, projectName, appointmentId, booking, isTest = false }) {
  const { title, color } = EVENT_STYLE[event];
  const heading = `${isTest ? '【測試】' : ''}[${clip(projectName, 60)}] ${restored ? '預約恢復' : title}・${clip(booking.bookingType, 40) || '預約'}`;
  const date = dayText(toTaipeiDateStr(booking.appointmentDate));
  const time = slotOf(booking.appointmentTimeSlot);
  const values = {
    bookingType: booking.bookingType, appointmentDate: date, appointmentTimeSlot: time,
    inspectionMethod: booking.inspectionMethod, bookingSubOption: booking.bookingSubOption,
  };
  // 有變更的欄位顯示「修改前 → 修改後」；項目只在有變更時列出（標題已有）
  const field = (label, key) => {
    const change = changes[key];
    if (change) {
      const show = value => clip(key === 'appointmentDate' ? dayText(value) : value) || '無';
      return row(label, `${show(change.from)} → ${show(change.to)}`, { color: COLOR.orange });
    }
    const value = clip(values[key]);
    return value && key !== 'bookingType' ? row(label, value) : null;
  };
  const phone = clip(booking.bookerPhone, 40);
  const rows = [
    field('項目', 'bookingType'), field('日期', 'appointmentDate'), field('時段', 'appointmentTimeSlot'),
    field('方式', 'inspectionMethod'), field('子項目', 'bookingSubOption'),
    clip(booking.bookerName) && row('預約人', clip(booking.bookerName)),
    phone && row('電話', phone, { uri: telUri(phone) }),
    operator && row('操作人', clip(operator)),
  ].filter(Boolean);

  return {
    type: 'flex',
    // 會顯示在手機通知預覽，不放預約人姓名、電話
    altText: clip([heading, booking.unitId, date, time].filter(Boolean).join(' '), 390),
    contents: {
      type: 'bubble',
      header: { type: 'box', layout: 'vertical', backgroundColor: color, contents: [{ type: 'text', text: heading, weight: 'bold', color: '#ffffff', size: 'md', wrap: true }] },
      body: {
        type: 'box', layout: 'vertical', spacing: 'sm',
        contents: [{ type: 'text', text: clip(booking.unitId) || '未填戶別', weight: 'bold', size: 'xl', color: COLOR.text, wrap: true }, ...rows],
      },
      footer: {
        type: 'box', layout: 'vertical',
        contents: [{ type: 'button', style: 'primary', height: 'sm', color: COLOR.blue, action: { type: 'uri', label: '查看預約', uri: bookingUrl(projectId, appointmentId) } }],
      },
    },
  };
}

module.exports = { buildMessage, bookingUrl, dayText, isNight };
