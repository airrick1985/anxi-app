// AI 分身 store：面板、對話串、訊息、預覽卡生命週期。畫面元件只呼叫這裡，不直接打後端。
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { useUserStore } from '@/store/user';
import router from '@/router';
import { callAvatar, streamAvatar } from './api';
import { screenContext } from './context';
import { loadOperation } from './registry';
import { resolvePage } from './pages';

export const AVATAR_SYSTEM = 'AI 分身';
const clone = v => JSON.parse(JSON.stringify(v ?? null));

export const useAvatarStore = defineStore('aiAvatar', () => {
  const userStore = useUserStore();

  // ---- 開放條件：任一建案有勾「AI 分身」，且是一般登入（LINE 內開啟的頁面沒有登入工作階段）----
  const avatarProjects = computed(() => Object.entries(userStore.user?.permissions || {})
    .filter(([, p]) => p?.systems?.includes(AVATAR_SYSTEM)).map(([id, p]) => ({ id, name: p.projectName || id })));
  const enabled = computed(() => !!userStore.sessionId && !userStore.isTrialUser && avatarProjects.value.length > 0);

  // ---- 面板 ----
  const mode = ref('closed'); // closed | dock | full
  const isOpen = computed(() => mode.value !== 'closed');

  // ---- 目前建案：畫面提供的優先，其次路由參數 ----
  const manualProjectId = ref(null); // 使用者在面板上指定；'' 代表不限建案
  const screenProjectId = computed(() => {
    const route = router.currentRoute.value;
    const id = screenContext.value?.projectId || route.params.projectId || route.params.projectName || null;
    return avatarProjects.value.some(p => p.id === id) ? id : null;
  });
  const projectId = computed(() => (manualProjectId.value !== null ? manualProjectId.value || null : screenProjectId.value));
  const projectName = computed(() => avatarProjects.value.find(p => p.id === projectId.value)?.name || '');

  // ---- 對話 ----
  const threads = ref([]);
  const threadsLoaded = ref(false);
  const threadId = ref(null);
  const messages = ref([]);
  const quota = ref(null);
  const quickPrompts = ref([]);
  const batchThreshold = ref(2);
  const busy = ref(false);          // 等待 AI 回覆
  const progress = ref('');
  const loadingThread = ref(false);
  const error = ref('');
  const abort = shallowRef(null);
  let owner = null;                 // 載入內容屬於哪個帳號；換人登入時清空
  let generation = 0;               // 切換對話後，前一個請求的結果不可寫進目前畫面

  const pendingCount = computed(() => messages.value.filter(m => m.type === 'proposal' && m.payload?.status === 'pending' && !m.payload.prepareError).length);
  const quotaExhausted = computed(() => !!quota.value && quota.value.limit > 0 && quota.value.used >= quota.value.limit);

  function reset() {
    generation += 1;
    abort.value?.abort();
    threads.value = []; threadsLoaded.value = false; threadId.value = null; messages.value = [];
    quota.value = null; quickPrompts.value = []; error.value = ''; busy.value = false; progress.value = '';
    manualProjectId.value = null;
  }
  function ensureOwner() {
    const key = userStore.user?.key || null;
    if (owner !== key) { reset(); owner = key; }
  }

  async function open(nextMode = 'dock') {
    ensureOwner();
    mode.value = nextMode;
    if (!threadsLoaded.value) await Promise.all([loadThreads(), bootstrap()]);
  }
  function close() { mode.value = 'closed'; }
  function toggleFull() { mode.value = mode.value === 'full' ? 'dock' : 'full'; }

  async function bootstrap() {
    try {
      const r = await callAvatar('bootstrap', { projectId: projectId.value });
      quota.value = r.quota; quickPrompts.value = r.quickPrompts || []; batchThreshold.value = r.batchThreshold || 2;
    } catch (e) { error.value = e.message; }
  }
  async function loadThreads() {
    try { threads.value = (await callAvatar('threads')).threads; threadsLoaded.value = true; } catch (e) { error.value = e.message; }
  }
  function newThread() {
    generation += 1;
    abort.value?.abort();
    threadId.value = null; messages.value = []; error.value = ''; busy.value = false; progress.value = '';
  }
  async function openThread(id) {
    if (id === threadId.value && messages.value.length) return;
    newThread();
    const g = generation;
    threadId.value = id; loadingThread.value = true;
    try {
      const r = await callAvatar('thread', { threadId: id });
      if (g !== generation) return;
      messages.value = r.messages.map(revive);
    } catch (e) { if (g === generation) { error.value = e.message; threadId.value = null; } } finally { if (g === generation) loadingThread.value = false; }
  }
  async function renameThread(id, title) {
    await callAvatar('renameThread', { threadId: id, title });
    const t = threads.value.find(x => x.id === id); if (t) t.title = title.trim();
  }
  async function deleteThread(id) {
    await callAvatar('deleteThread', { threadId: id });
    threads.value = threads.value.filter(t => t.id !== id);
    if (threadId.value === id) newThread();
  }

  /** 重新開啟對話時，中斷在執行途中的預覽卡無法得知結果，標示給使用者自行確認 */
  function revive(m) {
    if (m.type === 'proposal' && m.payload) m.payload.ui = { preview: m.payload.preview || null, busy: '', error: '', interrupted: m.payload.status === 'executing' };
    return m;
  }

  // ---- 傳送 ----
  async function send(text, { attachments = [], auto = false } = {}) {
    const message = String(text || '').trim();
    if ((!message && !attachments.length) || busy.value) return false;
    error.value = '';
    const g = generation;
    const local = { id: `local-${Date.now()}`, role: 'user', type: auto ? 'system' : 'text', text: message, payload: attachments.length ? { attachments: attachments.map(({ data, sheets, ...meta }) => meta) } : null };
    if (!auto) messages.value.push(local);
    busy.value = true; progress.value = '思考中';
    abort.value = new AbortController();
    const route = router.currentRoute.value;
    const screen = screenContext.value;
    try {
      const r = await streamAvatar('chat', {
        message, attachments, auto, threadId: threadId.value, projectId: projectId.value,
        screen: { page: screen?.page || route.meta?.title || String(route.name || ''), details: clone(screen?.details) },
      }, { signal: abort.value.signal, onProgress: p => { if (g === generation) progress.value = p; } });
      if (g !== generation) { loadThreads(); return true; }
      if (!threadId.value) { threadId.value = r.threadId; loadThreads(); } else { const t = threads.value.find(x => x.id === threadId.value); if (t) t.updatedAt = new Date().toISOString(); }
      local.id = r.userMessageId;
      quota.value = r.quota || quota.value;
      const added = r.messages.map(revive);
      messages.value.push(...added);
      busy.value = false;
      for (const m of added) if (m.type === 'proposal') prepare(m, { mayRetry: !auto });
      return true;
    } catch (e) {
      if (g !== generation) return false;
      if (e.code !== 'cancelled') { error.value = e.message; return false; }
      return true;
    } finally { if (g === generation) { busy.value = false; progress.value = ''; abort.value = null; } }
  }
  function stop() { abort.value?.abort(); }

  async function answerQuestion(message, answers) {
    message.payload.answered = true; message.payload.answers = answers;
    if (threadId.value) callAvatar('answered', { threadId: threadId.value, messageId: message.id, answers }).catch(() => {});
    const text = message.payload.questions.map((q, i) => { const v = answers[i]; return v === undefined || v === '' || v === null || (Array.isArray(v) && !v.length) ? null : `${q.label}：${Array.isArray(v) ? v.join('、') : v}`; }).filter(Boolean).join('\n');
    return send(text || '略過');
  }

  // ---- 預覽卡 ----
  const live = message => messages.value.find(m => m.id === message.id) || message; // 取得響應式物件
  const contextOf = p => ({ items: clone(p.items), projectId: p.projectId, projectName: p.projectName, user: { key: userStore.user?.key, name: userStore.user?.name, roles: [...userStore.currentUserRoles] } });

  async function prepare(message, { mayRetry = false } = {}) {
    const card = live(message).payload;
    const g = generation;
    card.ui = { ...card.ui, busy: '準備預覽', error: '' };
    try {
      const result = card.runner === 'server'
        ? (await callAvatar('prepare', { proposalId: card.proposalId })).preview
        : await (await loadOperation(card.operationId)).prepare(contextOf(card));
      const rows = (result?.rows || []).map(r => ({ ...clone(r), selected: !r.blocked }));
      if (!rows.length) throw new Error('找不到要處理的資料');
      if (rows.every(r => r.blocked)) throw new Error([...new Set(rows.map(r => `${r.title}：${r.blocked}`))].slice(0, 5).join('；'));
      card.ui = { ...card.ui, busy: '', preview: { rows, warnings: result.warnings || [], highRisk: result.highRisk === true, irreversible: card.irreversible || result.irreversible === true } };
    } catch (e) {
      const reason = e?.message || '無法準備預覽';
      card.prepareError = reason; card.status = 'cancelled'; card.ui = { ...card.ui, busy: '', error: reason };
      callAvatar('prepareFailed', { proposalId: card.proposalId, message: reason }).catch(() => {});
      // 讓 AI 依原因修正一次；自動修正的那張卡若再失敗就停下來，避免無限來回
      if (mayRetry && g === generation && !busy.value) send(`預覽卡「${card.label}」無法建立：${reason}`, { auto: true });
    }
  }

  const selectedRows = card => (card.ui?.preview?.rows || []).filter(r => r.selected && !r.blocked);
  /** 需要輸入登入密碼：操作本身高風險、內容判定高風險、或勾選筆數達批次門檻（後端會再判斷一次） */
  function needsPassword(card) {
    const own = card.risk === 'high' && (card.items || []).length < (card.batchThreshold || batchThreshold.value);
    return own || card.ui?.preview?.highRisk === true || selectedRows(card).length >= (card.batchThreshold || batchThreshold.value);
  }
  function missingFields(card) {
    return selectedRows(card).flatMap(r => (r.fields || []).filter(f => f.required && (f.after === null || f.after === undefined || f.after === '' || (Array.isArray(f.after) && !f.after.length))).map(f => `${r.title}：${f.label}`));
  }

  /** @returns {Promise<{ ok: boolean, reason?: string, message?: string }>} reason 以 password- 開頭時，畫面留在密碼步驟 */
  async function confirm(message, { password = '' } = {}) {
    const card = live(message).payload;
    if (card.ui.busy) return { ok: false };
    const rows = clone(selectedRows(card)).map(({ selected, ...r }) => r);
    const base = { proposalId: card.proposalId, rows, highRisk: card.ui.preview?.highRisk === true || undefined, password: password || undefined };
    card.ui.busy = '執行中'; card.ui.error = '';
    let authorized = false;
    try {
      if (card.runner === 'server') {
        const r = await callAvatar('run', base);
        card.result = r.result;
      } else {
        const operation = await loadOperation(card.operationId);
        await callAvatar('authorize', { ...base, rows: rows.map(({ data, ...r }) => r) });
        authorized = true; card.status = 'executing';
        let result;
        try {
          const r = await operation.execute({ ...contextOf(card), rows, onProgress: t => { card.ui.busy = `執行中 ${t}`; } });
          const applied = r?.applied || []; const failed = r?.failed || [];
          result = { status: failed.length ? (applied.length ? 'partial' : 'failed') : 'success', applied, failed, undo: card.ui.preview?.irreversible ? null : r?.undo || null, followUp: r?.followUp || null };
        } catch (e) { console.error(`[aiAvatar] ${card.operationId} 執行失敗`, e); result = { status: 'failed', applied: [], failed: [e?.message || '執行失敗'] }; }
        card.result = { ...result, canUndo: !!result.undo };
        const saved = await callAvatar('complete', { proposalId: card.proposalId, result: { ...clone(result), rows: rows.map(({ data, ...r }) => r) } });
        card.result = saved.result;
      }
      card.status = 'done';
      return { ok: true };
    } catch (e) {
      if (authorized && card.result) { card.status = 'done'; card.result.canUndo = false; card.ui.error = '已執行，但紀錄儲存失敗'; return { ok: true }; }
      if (!String(e.reason || '').startsWith('password-')) card.ui.error = e.message;
      return { ok: false, reason: e.reason, message: e.message };
    } finally { card.ui.busy = ''; }
  }
  async function cancel(message) {
    const card = live(message).payload;
    await callAvatar('cancel', { proposalId: card.proposalId }).catch(e => { card.ui.error = e.message; throw e; });
    card.status = 'cancelled';
  }
  async function renew(message) {
    const m = live(message);
    try { const r = await callAvatar('renew', { proposalId: m.payload.proposalId }); m.payload.expiresAt = r.proposal.expiresAt; } catch (e) { m.payload.ui.error = e.message; return; }
    await prepare(m);
  }
  async function undo(message) {
    const card = live(message).payload;
    if (card.ui.busy) return;
    card.ui.busy = '復原中'; card.ui.error = '';
    try {
      const r = await callAvatar('undo', { proposalId: card.proposalId });
      let outcome = r;
      if (card.runner !== 'server') {
        const operation = await loadOperation(card.operationId);
        let done;
        try { done = await operation.undo({ ...contextOf(card), undo: r.undo }); } catch (e) { done = { ok: false, message: e?.message }; }
        outcome = await callAvatar('undoDone', { proposalId: card.proposalId, ok: done?.ok !== false, message: done?.message });
      }
      if (outcome.undone) card.undone = true; else card.ui.error = outcome.message || '無法復原';
    } catch (e) { card.ui.error = e.message; } finally { card.ui.busy = ''; }
  }

  // ---- 導頁 ----
  function go(action) {
    const to = resolvePage(action);
    if (!to) { error.value = '找不到這個頁面'; return; }
    if (mode.value === 'full') mode.value = 'dock';
    router.push(to);
  }

  /** 由其他頁面開啟並帶入內容，例如戶別視窗的「詢問 AI」 */
  async function ask(text = '', { newConversation = false } = {}) {
    await open(mode.value === 'closed' ? 'dock' : mode.value);
    if (newConversation) newThread();
    if (text) send(text);
  }

  return {
    enabled, avatarProjects, mode, isOpen, projectId, projectName, screenProjectId, manualProjectId,
    threads, threadsLoaded, threadId, messages, quota, quickPrompts, busy, progress, loadingThread, error, pendingCount, quotaExhausted,
    open, close, toggleFull, loadThreads, newThread, openThread, renameThread, deleteThread, send, stop, ask, answerQuestion,
    prepare, selectedRows, needsPassword, missingFields, confirm, cancel, renew, undo, go, reset,
  };
});
