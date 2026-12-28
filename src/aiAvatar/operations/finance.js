// AI 助理：請佣與繳款的預覽與儲存（格式見 ../registry.js）
import payments from './finance/payments';
import terms from './finance/terms';
import settings from './finance/settings';
import commission from './finance/commission';
import submit from './finance/submit';
import history from './finance/history';
import importPayments from './finance/importPayments';
import people from './finance/people';
import assets from './finance/assets';
import misc from './finance/misc';

export default { ...payments, ...terms, ...settings, ...commission, ...submit, ...history, ...importPayments, ...people, ...misc, ...assets };
