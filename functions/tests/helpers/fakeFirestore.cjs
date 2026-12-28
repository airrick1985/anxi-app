// 記憶體假 Firestore：寫入與查詢條件都先交給真正的 SDK 驗證（不連線），
// 所以 undefined、不合法的 documentId、不合法的欄位路徑都會像正式環境一樣丟錯。
const { Firestore, FieldPath } = require('@google-cloud/firestore');

const validator = new Firestore({ projectId: 'offline', databaseId: 'anxi-app' });

const validateWrite = (path, data, merge) => {
  if (merge) validator.batch().set(validator.doc(path), data, { merge: true });
  else validator.batch().set(validator.doc(path), data);
};

const getPath = (data, segments) => segments.reduce((value, key) => (value == null ? value : value[key]), data);

// Timestamp／Date 依時間值比對（與正式 Firestore 相同），其餘用嚴格相等
const comparable = (value) => {
  if (value && typeof value.toMillis === 'function') return `ts:${value.toMillis()}`;
  return value instanceof Date ? `ts:${value.getTime()}` : value;
};

// 大小比較與排序用的值
const ordinal = (value) => {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  return value instanceof Date ? value.getTime() : value;
};

function matches(doc, { field, op, value }) {
  const isPathObject = field instanceof FieldPath;
  if (isPathObject && field.isEqual(FieldPath.documentId())) {
    return op === 'in' ? value.includes(doc.id) : doc.id === value;
  }
  const segments = isPathObject ? field.segments : String(field).split('.');
  const actual = getPath(doc.data(), segments);
  if (op === 'in') return value.includes(actual);
  if (op === 'array-contains') return Array.isArray(actual) && actual.includes(value);
  if (op === 'array-contains-any') return Array.isArray(actual) && actual.some(item => value.includes(item));
  if (op === '==') return comparable(actual) === comparable(value);
  if (op === '!=') return actual !== undefined && comparable(actual) !== comparable(value);
  if (['<', '<=', '>', '>='].includes(op)) {
    const [a, b] = [ordinal(actual), ordinal(value)];
    if (a === null || a === undefined || typeof a !== typeof b) return false; // 型別不同或沒有這個欄位：查不到
    return { '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b }[op];
  }
  throw new Error(`假 Firestore 不支援查詢條件: ${op}`);
}

function createFakeDb(initial = {}) {
  const store = new Map(Object.entries(initial));
  let autoId = 0;
  let queue = Promise.resolve(); // 交易排隊
  const failures = new Map(); // 測試用：指定文件路徑的 update 丟錯

  // 與正式環境相同：快照停在讀取當下，之後的寫入或刪除不影響它
  const snapshot = (path) => {
    const value = store.get(path);
    return {
      id: path.split('/').pop(),
      exists: store.has(path),
      ref: docRef(path),
      data: () => (value === undefined ? undefined : { ...value }),
      get: key => value?.[key],
    };
  };

  // 比照正式環境：FieldValue.delete() 會移除欄位、arrayUnion／arrayRemove 套用到現有陣列
  const resolve = (current, value) => {
    const list = Array.isArray(current) ? current : [];
    if (value?.methodName === 'FieldValue.arrayUnion') return [...list, ...value.elements.filter(v => !list.includes(v))];
    if (value?.methodName === 'FieldValue.arrayRemove') return list.filter(v => !value.elements.includes(v));
    if (value?.methodName === 'FieldValue.increment') return (Number(current) || 0) + value.operand;
    if (value?.methodName === 'FieldValue.serverTimestamp') return db.now ? db.now() : value;
    return value;
  };
  const isMap = value => !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
  // merge 寫入時巢狀的 map 也是合併，與正式環境相同
  const mergeValue = (current, value) => (isMap(value) && isMap(current) && Object.keys(value).length ? applyMerge(current, value, mergeValue) : resolve(current, value));
  const applyMerge = (current, data, valueOf = resolve) => Object.fromEntries(
    Object.entries({ ...current, ...data })
      .filter(([, value]) => value?.methodName !== 'FieldValue.delete')
      .map(([key, value]) => [key, key in (data || {}) ? valueOf(current?.[key], value) : value]),
  );

  const writeSet = (path, data, options) => {
    validateWrite(path, data, options?.merge);
    store.set(path, options?.merge ? applyMerge(store.get(path) || {}, data, mergeValue) : applyMerge({}, data));
  };
  const writeUpdate = (path, data) => {
    validateWrite(path, data, true);
    if (failures.has(path)) throw failures.get(path);
    if (!store.has(path)) throw new Error(`no document ${path}`);
    store.set(path, applyMerge(store.get(path), data));
  };

  function docRef(path) {
    return {
      path,
      id: path.split('/').pop(),
      firestore: db,
      get: async () => snapshot(path),
      set: async (data, options) => writeSet(path, data, options),
      create: async (data) => {
        if (store.has(path)) throw Object.assign(new Error(`already exists ${path}`), { code: 6 });
        writeSet(path, data);
      },
      update: async data => writeUpdate(path, data),
      delete: async () => { store.delete(path); },
      collection: name => collectionRef(`${path}/${name}`),
    };
  }

  function queryRef(path, filters, realQuery, max, sort = null, after = null) {
    return {
      where: (field, op, value) => {
        const next = realQuery.where(field, op, value);
        next.toProto();
        return queryRef(path, [...filters, { field, op, value }], next, max, sort, after);
      },
      orderBy: (field, direction = 'asc') => queryRef(path, filters, realQuery, max, { field, direction }, after),
      select: () => queryRef(path, filters, realQuery, max, sort, after),
      limit: count => queryRef(path, filters, realQuery, count, sort, after),
      startAfter: snap => queryRef(path, filters, realQuery, max, sort, snap),
      get: async () => {
        let docs = [...store.keys()]
          .filter(key => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
          .map(snapshot)
          .filter(doc => filters.every(filter => matches(doc, filter)));
        if (sort) {
          // 沒有排序欄位的文件不會出現；同值時以文件 ID 決定順序
          const keyOf = doc => ordinal(getPath(doc.data(), String(sort.field).split('.')));
          const sign = sort.direction === 'desc' ? -1 : 1;
          const compare = (a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0) * sign;
          docs = docs.filter(doc => keyOf(doc) !== undefined).sort(compare);
          if (after) docs = docs.filter(doc => compare(doc, after) > 0);
        }
        if (max) docs = docs.slice(0, max);
        return { docs, empty: docs.length === 0, size: docs.length, forEach: fn => docs.forEach(fn) };
      },
    };
  }

  function collectionRef(path) {
    return {
      ...queryRef(path, [], validator.collection(path)),
      path,
      doc: (id) => {
        autoId += id === undefined ? 1 : 0;
        return docRef(`${path}/${id === undefined ? `auto${autoId}` : id}`);
      },
      add: async (data) => {
        autoId += 1;
        writeSet(`${path}/auto${autoId}`, data);
        return docRef(`${path}/auto${autoId}`);
      },
    };
  }

  const db = {
    store,
    now: null, // 測試用：設定後 serverTimestamp() 會寫入這個時間
    failures,
    collection: name => collectionRef(name),
    doc: path => docRef(path),
    getAll: async (...refs) => refs.map(ref => snapshot(ref.path)),
    batch() {
      const operations = [];
      const batch = {
        set: (ref, data, options) => { validateWrite(ref.path, data, options?.merge); operations.push(() => writeSet(ref.path, data, options)); return batch; },
        update: (ref, data) => { validateWrite(ref.path, data, true); operations.push(() => writeUpdate(ref.path, data)); return batch; },
        delete: (ref) => { operations.push(() => store.delete(ref.path)); return batch; },
        commit: async () => { operations.forEach(run => run()); },
      };
      return batch;
    },
    // 與正式行為一致：交易依序執行、全部完成才一次寫入（中途丟錯就都不寫）、寫入後不可再讀取
    runTransaction: fn => {
      const run = async () => {
        const writes = [];
        const get = ref => {
          if (writes.length) throw new Error('Firestore transactions require all reads to be executed before all writes.');
          return ref.get();
        };
        const result = await fn({
          get,
          getAll: (...refs) => Promise.all(refs.map(get)),
          set: (ref, data, options) => { writes.push(() => writeSet(ref.path, data, options)); },
          create: (ref, data) => { writes.push(() => { if (store.has(ref.path)) throw new Error('ALREADY_EXISTS'); writeSet(ref.path, data); }); },
          update: (ref, data) => { writes.push(() => writeUpdate(ref.path, data)); },
          delete: ref => { writes.push(() => store.delete(ref.path)); },
        });
        writes.forEach(w => w());
        return result;
      };
      const next = queue.then(run, run);
      queue = next.catch(() => {});
      return next;
    },
  };
  return db;
}

module.exports = { createFakeDb, Firestore, FieldPath };
