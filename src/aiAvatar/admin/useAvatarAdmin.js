// AI 分身管理後台共用：呼叫、設定快取、游標分頁
import { ref, reactive } from 'vue';
import { useToast } from 'vue-toastification';
import { callAvatarAdmin } from '@/aiAvatar/api';

const meta = ref(null);

export const dateTime = v => (v ? new Date(v).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export function useAvatarAdmin() {
  const toast = useToast();

  async function run(action, payload, success) {
    try {
      const result = await callAvatarAdmin(action, payload);
      if (success) toast.success(success);
      return result;
    } catch (e) {
      toast.error(e.message);
      return null;
    }
  }

  async function loadMeta(fresh = false) {
    if (!meta.value || fresh) meta.value = await run('getSettings') || meta.value;
    return meta.value;
  }

  return { meta, run, loadMeta, toast };
}

/** 依篩選條件查詢，「載入更多」沿游標往後接 */
export function useCursorList(action, key, initialFilters) {
  const { run } = useAvatarAdmin();
  const filters = reactive({ ...initialFilters });
  const items = ref([]);
  const cursor = ref(null);
  const loading = ref(false);
  let seq = 0;
  let applied = {};

  async function load(more = false) {
    const mine = ++seq;
    if (!more) { applied = { ...filters }; items.value = []; cursor.value = null; }
    loading.value = true;
    const r = await run(action, { ...applied, cursor: more ? cursor.value : null });
    if (mine !== seq) return;
    loading.value = false;
    if (!r) return;
    items.value = more ? [...items.value, ...r[key]] : r[key];
    cursor.value = r.cursor;
  }

  return { filters, items, cursor, loading, load };
}
