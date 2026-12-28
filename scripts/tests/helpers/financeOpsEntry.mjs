// 繳款操作測試用：打包時補上 pinia 與登入中的使用者（paymentRecordsApi 需要 session）
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '@/store/user';
import ops from '../../../src/aiAvatar/operations/finance.js';

setActivePinia(createPinia());
const store = useUserStore();
store.sessionId = 's';
store.user = { key: 'u1', name: '管理員' };
export default ops;
