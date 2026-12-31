import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicateInstances } from '../singleInstancePlugin.js';

const W = '/tmp/release', M = '/Users/me/app';

test('單一 node_modules 通過，含虛擬模組與專案檔案', () => {
  assert.deepEqual(findDuplicateInstances([
    `${W}/src/main.js`, '\0vite/preload-helper.js',
    `${W}/node_modules/ag-grid-community/dist/package/main.esm.mjs`,
    `${W}/node_modules/ag-grid-community/styles/ag-theme-alpine.css`,
    `\0${W}/node_modules/dayjs/dayjs.min.js?commonjs-module`,
  ]), []);
});

test('worktree 整個 node_modules 用捷徑連到主目錄時通過', () => {
  assert.deepEqual(findDuplicateInstances([
    `${M}/.claude/worktrees/a/src/main.js`, `${M}/node_modules/vue/index.mjs`, `${M}/node_modules/chart.js/dist/chart.js`,
  ]), []);
});

test('同時讀到兩個 node_modules 會擋下（v1.0.906 的情況）', () => {
  const problems = findDuplicateInstances([
    `${W}/node_modules/ag-grid-community/dist/package/main.esm.mjs`,
    `${M}/node_modules/ag-grid-community/dist/package/main.esm.mjs`,
  ]);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /2 個不同的 node_modules/);
  assert.match(problems[1], /ag-grid-community 有 2 份/);
});

test('巢狀版本：註冊型套件擋下，一般套件放行', () => {
  const nested = (name) => [`${W}/node_modules/${name}/i.js`, `${W}/node_modules/other/node_modules/${name}/i.js`];
  assert.equal(findDuplicateInstances(nested('@fullcalendar/core')).length, 1);
  assert.deepEqual(findDuplicateInstances(nested('pako')), []);
});
