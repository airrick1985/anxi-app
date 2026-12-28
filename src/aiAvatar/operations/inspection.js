// AI 分身：驗屋與交屋的預覽與儲存（格式見 ../registry.js）
import householdOps from './inspection/household';
import extraOps from './inspection/extras';
import recordOps from './inspection/records';
import settingOps from './inspection/settings';

export default { ...householdOps, ...recordOps, ...settingOps, ...extraOps };
