// AI 分身：銷控與報價的預覽與儲存（格式見 ../registry.js）
// 「修改戶別」在後端執行（functions/aiAvatar/domains/sales/unitOp.js）
import records from './sales/records.js';
import data from './sales/data.js';
import pricing from './sales/pricing.js';
import images from './sales/images.js';
import quotes from './sales/quotes.js';
import service from './sales/service.js';

export default { ...records, ...data, ...pricing, ...images, ...quotes, ...service };
