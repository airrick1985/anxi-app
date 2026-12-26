// 簽約客戶管理：整頁共用的狀態（本案資料、總覽、對話清單）與即時更新
import { computed, inject, onBeforeUnmount, provide, reactive, ref } from 'vue';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/firebase';
import { careCall, careErrorText } from './careApi';

const KEY = Symbol('customer-care');
const FALLBACK_POLL_MS = 60 * 1000; // 收不到即時通知時的保底更新
const DEBOUNCE_MS = 350;

export function provideCare(projectId, nav) {
  const boot = ref(null);
  const overview = ref(null);
  const threads = ref(null);
  const error = ref('');
  const loading = reactive({ overview: false, threads: false });
  const rev = ref(0); // 資料有變動時遞增，各分頁監看它重新讀取
  let stop = null;
  let timer = null;
  let debounce = null;
  let lastRev = null;
  let disposed = false;

  const call = (action, payload) => careCall(action, projectId, payload);

  // 同時間只跑一次；執行中又有變動時，結束後再讀一次，避免畫面停在舊資料
  function loader(name, target) {
    let running = null;
    let again = false;
    const run = async () => {
      loading[name] = true;
      try {
        do {
          again = false;
          const result = await call(name);
          if (!disposed) { target.value = result; error.value = ''; }
        } while (again && !disposed);
      } catch (e) {
        if (!target.value) error.value = careErrorText(e);
        else console.warn(`[customerCare] 更新失敗 ${name}:`, e);
      } finally { loading[name] = false; running = null; }
    };
    return () => {
      if (running) { again = true; return running; }
      running = run();
      return running;
    };
  }
  const loadOverview = loader('overview', overview);
  const loadThreads = loader('threads', threads);

  function refresh() {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (disposed || document.hidden) { lastRev = null; return; }
      rev.value += 1;
      loadOverview();
      if (boot.value?.lineReady) loadThreads();
    }, DEBOUNCE_MS);
  }

  const onVisible = () => { if (!document.hidden) refresh(); };

  async function start() {
    error.value = '';
    try {
      boot.value = await call('boot');
    } catch (e) { error.value = careErrorText(e); return; }
    if (disposed) return;
    await Promise.all([loadOverview(), boot.value.lineReady ? loadThreads() : null]);
    if (disposed || stop) return;
    stop = onSnapshot(doc(db, 'careSignals', projectId), (snap) => {
      const value = snap.data()?.rev || 0;
      if (lastRev !== null && value !== lastRev) refresh();
      lastRev = value;
    }, e => console.warn('[customerCare] 無法接收即時更新，改用定時更新:', e.code));
    timer = setInterval(() => { if (!document.hidden) refresh(); }, FALLBACK_POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
  }

  onBeforeUnmount(() => {
    disposed = true;
    stop?.();
    clearInterval(timer);
    clearTimeout(debounce);
    document.removeEventListener('visibilitychange', onVisible);
  });

  const rows = computed(() => overview.value?.rows || []);
  const customers = computed(() => rows.value.filter(r => r.customer));
  const customerMap = computed(() => new Map(customers.value.map(r => [r.unitId, r])));
  const pendingThreads = computed(() => (threads.value?.threads || []).filter(t => t.needsReply).length);
  /** 操作完成後先更新畫面，不等下一次讀取 */
  function patchThread(id, value) {
    if (threads.value) threads.value = { ...threads.value, threads: threads.value.threads.map(t => (t.id === id ? { ...t, ...value } : t)) };
  }
  const me = computed(() => boot.value?.me || {});
  /** 可指派的人：有權限的客服；管理員自己也可以 */
  const assignees = computed(() => {
    const staff = boot.value?.staff || [];
    return staff.some(s => s.userKey === me.value.userKey) || !me.value.userKey ? staff : [...staff, { userKey: me.value.userKey, name: me.value.name }];
  });

  const care = { projectId, boot, overview, threads, error, loading, rev, rows, customers, customerMap, pendingThreads, me, assignees, call, start, refresh, loadOverview, loadThreads, patchThread, ...nav };
  provide(KEY, care);
  return care;
}

export const useCare = () => inject(KEY);
