// AI 助理：驗屋預約的預覽與儲存（格式見 ../registry.js）
import appointments from './booking/appointments.js';
import calendar from './booking/calendar.js';
import rules from './booking/rules.js';
import extras from './booking/extras.js';

export default { ...appointments, ...calendar, ...rules, ...extras };
