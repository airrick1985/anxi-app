// 驗屋預約操作測試用：打包時補上 pinia 與登入中的使用者（項目改名搬 LINE 通知設定需要 session）
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../../src/store/user';
import operations from '../../../src/aiAvatar/operations/booking.js';

setActivePinia(createPinia());
Object.assign(useUserStore(), { user: { key: 'u1', name: '王小明', roles: [] }, sessionId: 's' });
export default operations;
