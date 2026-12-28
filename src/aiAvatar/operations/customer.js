// AI 分身：簽約客戶與訊息的預覽與儲存（格式見 ../registry.js）
import care from './customer/care';
import line from './customer/line';
import misc from './customer/misc';

export default { ...care, ...line, ...misc };
