// firebase/firestore、firebase/functions、@/firebase 等前端 SDK 的假版本，底層共用 functions/tests/helpers/fakeFirestore.cjs
// 由 loadClientModule.mjs 以別名注入；資料與函式回應放在 globalThis.__fakeFirebase
const env = () => globalThis.__fakeFirebase;
const { FieldValue, Timestamp, FieldPath } = globalThis.__fakeFirebase.sdk;

export { Timestamp, FieldPath };
export const db = { type: 'db' };
export const functions = {}; export const storage = {}; export const auth = {}; export const rtdb = {}; export const database = {}; export const app = {};
export default app;

const join = parts => parts.map(p => (typeof p === 'string' ? p : p?.path)).filter(Boolean).join('/');
const wrapDoc = path => ({ type: 'document', path, id: path.split('/').pop(), get parent() { return wrapCol(path.split('/').slice(0, -1).join('/')); } });
const wrapCol = path => ({ type: 'collection', path, id: path.split('/').pop(), constraints: [] });
export const collection = (_, ...segments) => wrapCol(join([_?.path, ...segments]));
export const doc = (parent, ...segments) => {
  if (parent?.type === 'collection' && !segments.length) return wrapDoc(env().db.collection(parent.path).doc().path);
  return wrapDoc(join([parent?.path, ...segments]));
};
const constraint = (kind, args) => ({ kind, args });
export const where = (...a) => constraint('where', a);
export const orderBy = (...a) => constraint('orderBy', a);
export const limit = (...a) => constraint('limit', a);
export const startAfter = (...a) => constraint('startAfter', a);
export const documentId = () => FieldPath.documentId();
export const query = (ref, ...c) => ({ ...ref, constraints: [...(ref.constraints || []), ...c] });
export const and = (...c) => { throw new Error(`假 SDK 不支援 and()：${c.length}`); };
export const or = (...c) => { throw new Error(`假 SDK 不支援 or()：${c.length}`); };

const snap = s => ({ id: s.id, ref: wrapDoc(s.ref.path), exists: () => s.exists, data: () => s.data(), get: k => s.get(k), metadata: { fromCache: false } });
export const getDoc = async ref => snap(await env().db.doc(ref.path).get());
export const getDocFromServer = getDoc;
export const getDocs = async ref => {
  if (ref.type === 'group') return groupDocs(ref);
  let q = env().db.collection(ref.path);
  for (const c of ref.constraints || []) q = q[c.kind](...c.args);
  const r = await q.get();
  const docs = r.docs.map(snap);
  return { docs, empty: !docs.length, size: docs.length, forEach: fn => docs.forEach(fn), metadata: { fromCache: false } };
};
export const getDocsFromServer = getDocs;
export const getCountFromServer = async ref => { const r = await getDocs(ref); return { data: () => ({ count: r.size }) }; };
// collectionGroup 只支援 where／limit（足以測試目前用法）
export const collectionGroup = (_, id) => ({ type: 'group', path: id, constraints: [] });
const groupDocs = async ref => {
  const parents = [...new Set([...env().db.store.keys()].map(k => k.split('/').slice(0, -1).join('/')).filter(p => p.split('/').pop() === ref.path))];
  const all = await Promise.all(parents.map(path => getDocs({ ...ref, type: 'collection', path })));
  const docs = all.flatMap(r => r.docs);
  return { docs, empty: !docs.length, size: docs.length, forEach: fn => docs.forEach(fn), metadata: { fromCache: false } };
};
export const setDoc = (ref, data, options) => env().db.doc(ref.path).set(data, options);
const keyOf = k => (k instanceof FieldPath ? k.segments.join('.') : k);
const pairs = (data, rest) => (rest.length ? Object.fromEntries([[keyOf(data), rest[0]], ...Array.from({ length: (rest.length - 1) / 2 }, (_, i) => [keyOf(rest[1 + i * 2]), rest[2 + i * 2]])]) : data);
const nest = (current, data) => {
  // updateDoc 的 'a.b' 代表巢狀路徑
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (!k.includes('.')) { out[k] = v; continue; }
    const [head, ...tail] = k.split('.');
    const base = structuredCloneSafe(out[head] ?? current?.[head] ?? {});
    let cur = base; tail.slice(0, -1).forEach(s => { cur = cur[s] ||= {}; });
    if (v?.methodName === 'FieldValue.delete') delete cur[tail.at(-1)]; else cur[tail.at(-1)] = v;
    out[head] = base;
  }
  return out;
};
const structuredCloneSafe = v => (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, structuredCloneSafe(x)])) : Array.isArray(v) ? v.map(structuredCloneSafe) : v);
export const updateDoc = async (ref, data, ...rest) => env().db.doc(ref.path).update(nest(env().db.store.get(ref.path), pairs(data, rest)));
export const deleteDoc = ref => env().db.doc(ref.path).delete();
export const addDoc = async (ref, data) => wrapDoc((await env().db.collection(ref.path).add(data)).path);
export const writeBatch = () => {
  const ops = [];
  const b = {
    set: (ref, data, options) => { ops.push(() => setDoc(ref, data, options)); return b; },
    update: (ref, ...a) => { ops.push(() => updateDoc(ref, ...a)); return b; },
    delete: ref => { ops.push(() => deleteDoc(ref)); return b; },
    commit: async () => { if (ops.length > 500) throw new Error('批次超過 500 筆'); for (const op of ops) await op(); },
  };
  return b;
};
export const runTransaction = async (_, fn) => {
  const b = writeBatch();
  const result = await fn({ get: getDoc, set: b.set, update: b.update, delete: b.delete });
  await b.commit();
  return result;
};
export const onSnapshot = (ref, next) => { (ref.type === 'document' ? getDoc(ref) : getDocs(ref)).then(typeof next === 'function' ? next : next.next); return () => {}; };
export const serverTimestamp = () => FieldValue.serverTimestamp();
export const deleteField = () => FieldValue.delete();
export const increment = n => FieldValue.increment(n);
export const arrayUnion = (...v) => FieldValue.arrayUnion(...v);
export const arrayRemove = (...v) => FieldValue.arrayRemove(...v);

export const httpsCallable = (_, name) => {
  const run = async (data, response) => {
    const fn = env().callables[name];
    if (!fn) throw new Error(`測試沒有模擬 Cloud Function：${name}`);
    env().calls.push({ name, data });
    return fn(data, response);
  };
  const call = async data => ({ data: await run(data) });
  call.stream = async data => {
    const chunks = [];
    const result = run(data, { sendChunk: async c => { chunks.push(c); } });
    await result.catch(() => {});
    return { data: result, stream: (async function* () { yield* chunks; }()) };
  };
  return call;
};
export const getFunctions = () => functions;
export const getAnalytics = () => ({});

// 其餘 SDK（storage、database、auth、app）只要能匯入；真的用到就要在測試裡另外處理
const unsupported = name => () => { throw new Error(`假 SDK 未支援 ${name}`); };
export const initializeApp = () => app; export const getFirestore = () => db; export const initializeFirestore = () => db; export const persistentLocalCache = () => ({}); export const persistentMultipleTabManager = () => ({}); export const persistentSingleTabManager = () => ({});
export const getStorage = () => storage; export const getDatabase = () => rtdb; export const getAuth = () => auth;
export const ref = (_, path) => ({ path }); export const uploadBytesResumable = unsupported('uploadBytesResumable'); export const uploadString = unsupported('uploadString'); export const getBlob = unsupported('getBlob'); export const getBytes = unsupported('getBytes'); export const listAll = unsupported('listAll'); export const getMetadata = unsupported('getMetadata');
// Storage：測試在 callables 提供 uploadBytes／deleteObject 才可用
const storageHook = async (name, data) => { const fn = env().callables[name]; if (!fn) throw new Error(`假 SDK 未支援 ${name}`); await fn(data); };
export const uploadBytes = async (r, file) => { await storageHook('uploadBytes', { path: r.path, file }); return { ref: { ...r, fullPath: r.path } }; };
export const getDownloadURL = async r => `https://fake.storage/${r.path}`;
export const deleteObject = async r => storageHook('deleteObject', { path: r.path });
export const onValue = () => () => {}; export const onDisconnect = () => ({ remove: async () => {}, set: async () => {} }); export const set = async () => {}; export const update = async () => {}; export const remove = async () => {}; export const push = () => ({ key: 'k' }); export const get = async () => ({ exists: () => false, val: () => null }); export const child = () => ({}); export const off = () => {};
export const enableIndexedDbPersistence = async () => {}; export const connectFunctionsEmulator = () => {};
