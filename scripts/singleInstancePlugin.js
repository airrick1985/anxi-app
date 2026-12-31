// 建置檢查：套件被重複打包就中止。
// 2026-12-31 v1.0.906／907：node_modules 裡多了一個指回主目錄的捷徑，複製到 worktree 建置後
// ag-grid-community 變成兩份，模組註冊在 A 份、表格讀 B 份，線上表格全壞，但建置不會報錯。

// 內部有註冊表或以 instanceof 判斷的套件，出現兩份就會壞；其餘套件（pako、tslib 等）允許多版本並存。
export const SINGLETONS = [
  'vue', 'pinia', 'vue-router', 'vuetify', '@firebase/app',
  'ag-grid-community', 'ag-grid-enterprise', 'chart.js',
  '@fortawesome/fontawesome-svg-core', '@fullcalendar/core',
  '@tiptap/core', 'prosemirror-model', 'prosemirror-state', 'three',
];

const DIR = '/node_modules/';

export function findDuplicateInstances(ids, singletons = SINGLETONS) {
  const roots = new Set();
  const copies = new Map(singletons.map((name) => [name, new Set()]));
  for (const raw of ids) {
    const id = raw.replace(/^\0/, '').replaceAll('\\', '/');
    const first = id.indexOf(DIR);
    if (first < 0) continue;
    roots.add(id.slice(0, first));
    const last = id.lastIndexOf(DIR) + DIR.length;
    const parts = id.slice(last).split(/[/?]/);
    const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
    copies.get(name)?.add(id.slice(0, last) + name);
  }
  const problems = [];
  if (roots.size > 1) problems.push(`套件來自 ${roots.size} 個不同的 node_modules：\n    ${[...roots].join('\n    ')}`);
  for (const [name, dirs] of copies) {
    if (dirs.size > 1) problems.push(`${name} 有 ${dirs.size} 份：\n    ${[...dirs].join('\n    ')}`);
  }
  return problems;
}

export default function singleInstance() {
  return {
    name: 'single-instance',
    apply: 'build',
    buildEnd(error) {
      if (error) return;
      const problems = findDuplicateInstances(this.getModuleIds());
      if (problems.length) {
        this.error(`套件被重複打包，已中止建置（請檢查 node_modules 裡是否有多餘的捷徑或巢狀版本）\n  - ${problems.join('\n  - ')}`);
      }
    },
  };
}
