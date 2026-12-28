// 在 Node 執行 src 底下的前端模組：Firebase 換成記憶體假資料，.vue／圖片／樣式換成空殼。
//   const client = createClient({ 'salesHouseholds/p1_A1': {...} }, { someFunction: data => ({...}) });
//   const ops = (await client.load('src/aiAvatar/operations/sales.js')).default;
//   client.store.get('salesHouseholds/p1_A1');  client.calls  // 呼叫過的 Cloud Functions
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

process.env.GOOGLE_APPLICATION_CREDENTIALS = '/nonexistent'; // 測試一律拿不到憑證

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const requireFunctions = createRequire(path.join(root, 'functions/package.json'));
const { createFakeDb } = requireFunctions('./tests/helpers/fakeFirestore.cjs');
const sdk = requireFunctions('@google-cloud/firestore');
const FAKE = path.join(root, 'scripts/tests/helpers/fakeClientFirebase.mjs');

const memoryStorage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() }; };

const plugin = {
  name: 'client-stubs',
  setup(b) {
    b.onResolve({ filter: /^(firebase\/|@firebase\/|@\/firebase$)/ }, () => ({ path: FAKE }));
    b.onResolve({ filter: /\.(vue|css|svg|png|webp|jpe?g|gif|woff2?|ttf|otf)(\?.*)?$|\?(url|raw|worker)$/ }, a => ({ path: a.path, namespace: 'stub' }));
    b.onResolve({ filter: /^@\/router$/ }, a => ({ path: a.path, namespace: 'router' }));
    // Vite 的 import.meta.glob('./dir/*.js'[, { eager: true }]) 展開成明確的匯入
    b.onLoad({ filter: /src\/.*\.js$/ }, a => {
      const source = fs.readFileSync(a.path, 'utf8');
      if (!source.includes('import.meta.glob(')) return undefined;
      const imports = [];
      const contents = source.replace(/import\.meta\.glob\('(\.\/[^'*]*)\*\.js'(?:,\s*(\{[^}]*\}))?\)/g, (_, dir, options = '') => {
        const files = fs.readdirSync(path.join(path.dirname(a.path), dir)).filter(f => f.endsWith('.js'));
        return `({${files.map(f => {
          if (!/eager:\s*true/.test(options)) return `'${dir}${f}': () => import('${dir}${f}')`;
          const name = `__glob${imports.length}`;
          imports.push(`import * as ${name} from '${dir}${f}';`);
          return `'${dir}${f}': ${name}${/import:\s*'default'/.test(options) ? '.default' : ''}`;
        }).join(', ')}})`;
      });
      return { contents: `${imports.join('\n')}\n${contents}`, loader: 'js', resolveDir: path.dirname(a.path) };
    });
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {}', loader: 'js' }));
    b.onLoad({ filter: /.*/, namespace: 'router' }, () => ({ contents: 'export default { push(){}, replace(){}, currentRoute: { value: { params: {}, meta: {}, name: "" } } }', loader: 'js' }));
    b.onResolve({ filter: /^@\// }, a => {
      const base = path.join(root, 'src', a.path.slice(2));
      const hit = [base, `${base}.js`, `${base}.ts`, path.join(base, 'index.js')].find(p => fs.existsSync(p) && fs.statSync(p).isFile());
      return hit ? { path: hit } : { errors: [{ text: `找不到 ${a.path}` }] };
    });
  },
};

// 有些 store 建立時就開定時器（清快取），不 unref 測試程序會結束不了
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();

export function createClient(seed = {}, callables = {}) {
  const db = createFakeDb(seed);
  let clock = Date.now();
  db.now = () => sdk.Timestamp.fromMillis((clock += 1));
  const env = { db, sdk, callables, calls: [] };
  const activate = () => {
    globalThis.__fakeFirebase = env;
    globalThis.localStorage ??= memoryStorage(); globalThis.sessionStorage ??= memoryStorage();
    globalThis.window ??= Object.assign(new EventTarget(), { location: { hostname: 'localhost', search: '', hash: '', href: 'http://localhost/', origin: 'http://localhost' }, localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage });
  };
  return {
    db, store: db.store, calls: env.calls, callables, activate,
    async load(file) {
      activate();
      const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'client-module-')), 'module.mjs');
      await build({ entryPoints: [path.join(root, file)], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'error', plugins: [plugin], define: { 'import.meta.env': '{"MODE":"test","DEV":false,"PROD":true}' }, loader: { '.json': 'json' },
        banner: { js: `import { createRequire as __cr } from 'node:module'; const require = __cr(${JSON.stringify(path.join(root, 'package.json'))});` } });
      return import(pathToFileURL(out).href);
    },
  };
}
