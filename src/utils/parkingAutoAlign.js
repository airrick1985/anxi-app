// 車位平面圖自動對齊：從底圖找出車位框、讀出框內編號，換算成畫布上的方塊位置。
// 全部在瀏覽器端以傳統影像處理完成，不呼叫任何外部服務。
//
// 流程：
//   1. 二值化後只留夠長的水平／垂直線，取被線圍成的封閉矩形（車位框候選）
//   2. 取框內第一列文字的字形，依外形分群（同一張圖相同數字外形一致）
//   3. 以內建字型範本＋樓層車位清單＋編號不可重複，解出每一群字形代表的字元
//   4. 依編號對應既有方塊；找不到框的方塊依已對上的車位推算位置

const DARK_THRESHOLDS = [150, 195];
const MAX_WORK_SIDE = 5200;
const GLYPH_W = 24;
const GLYPH_H = 32;
const CLUSTER_SIMILARITY = 0.86;
// 一般車位在畫布上的寬度：文字樣式（編號 21px 等）是以這個尺寸設計的
export const TARGET_SPOT_WIDTH = 72;
const TEMPLATE_FONTS = [
  'Arial', '"Arial Narrow"', 'Verdana', 'Tahoma', '"Trebuchet MS"', '"Courier New"',
  'Helvetica', 'Menlo', 'Consolas', '"Segoe UI"', 'sans-serif', 'monospace',
];

export const numberKey = (value) => String(value ?? '').replace(/\s+/g, '').toUpperCase();

const nextFrame = () => new Promise(resolve => setTimeout(resolve, 0));

// ---------------------------------------------------------------------------
// 影像基礎運算（輸入輸出皆為 0/1 的 Uint8Array）
// ---------------------------------------------------------------------------

function binarize(gray, threshold) {
  const dark = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) dark[i] = gray[i] < threshold ? 1 : 0;
  return dark;
}

// 只保留長度 >= minLength 的水平／垂直連續暗點（等同以線段做形態學開運算）
function longRuns(dark, w, h, minLength) {
  const horz = new Uint8Array(dark.length);
  const vert = new Uint8Array(dark.length);
  const colRun = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let run = 0;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (dark[i]) {
        run++;
        colRun[x]++;
      } else {
        if (run >= minLength) horz.fill(1, i - run, i);
        run = 0;
        const c = colRun[x];
        if (c >= minLength) for (let k = 1; k <= c; k++) vert[i - k * w] = 1;
        colRun[x] = 0;
      }
    }
    if (run >= minLength) horz.fill(1, row + w - run, row + w);
  }
  for (let x = 0; x < w; x++) {
    const c = colRun[x];
    if (c >= minLength) for (let k = 1; k <= c; k++) vert[(h - k) * w + x] = 1;
  }
  return { horz, vert };
}

function dilate3(src, w, h) {
  const tmp = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      tmp[i] = src[i] || (x > 0 && src[i - 1]) || (x < w - 1 && src[i + 1]) ? 1 : 0;
    }
  }
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      out[i] = tmp[i] || (y > 0 && tmp[i - w]) || (y < h - 1 && tmp[i + w]) ? 1 : 0;
    }
  }
  return out;
}

// 4 連通的空白區域（mask 為 0 的部分），以橫向連續段＋併查集計算，回傳各區域的外框與面積
function emptyRegions(mask, w, h) {
  const runX0 = [];
  const runX1 = [];
  const runY = [];
  const parent = [];
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  let prevStart = 0;
  let prevEnd = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const curStart = runX0.length;
    let x = 0;
    let p = prevStart;
    while (x < w) {
      if (mask[row + x]) { x++; continue; }
      const a = x;
      while (x < w && !mask[row + x]) x++;
      const id = runX0.length;
      runX0.push(a); runX1.push(x); runY.push(y); parent.push(id);
      while (p < prevEnd && runX1[p] <= a) p++;
      let q = p;
      while (q < prevEnd && runX0[q] < x) {
        const ra = find(id);
        const rb = find(q);
        if (ra !== rb) parent[ra] = rb;
        q++;
      }
    }
    prevStart = curStart;
    prevEnd = runX0.length;
  }
  const stats = new Map();
  for (let i = 0; i < runX0.length; i++) {
    const root = find(i);
    let s = stats.get(root);
    if (!s) {
      s = { x0: runX0[i], x1: runX1[i], y0: runY[i], y1: runY[i] + 1, area: 0 };
      stats.set(root, s);
    }
    if (runX0[i] < s.x0) s.x0 = runX0[i];
    if (runX1[i] > s.x1) s.x1 = runX1[i];
    if (runY[i] + 1 > s.y1) s.y1 = runY[i] + 1;
    s.area += runX1[i] - runX0[i];
  }
  return [...stats.values()];
}

// 子區域內 8 連通的墨點元件
function inkComponents(ink, w, sx, sy, sw, sh) {
  const seen = new Uint8Array(sw * sh);
  const stack = [];
  const out = [];
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (seen[y * sw + x] || !ink[(sy + y) * w + sx + x]) continue;
      let x0 = x, x1 = x, y0 = y, y1 = y;
      const pixels = [];
      stack.push(x, y);
      seen[y * sw + x] = 1;
      while (stack.length) {
        const cy = stack.pop();
        const cx = stack.pop();
        pixels.push(cx, cy);
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy;
        if (cy > y1) y1 = cy;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= sw || ny >= sh) continue;
            const ni = ny * sw + nx;
            if (seen[ni] || !ink[(sy + ny) * w + sx + nx]) continue;
            seen[ni] = 1;
            stack.push(nx, ny);
          }
        }
      }
      out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, pixels });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 字形正規化、特徵與分群
// ---------------------------------------------------------------------------

// 把二值字形（bw×bh）以面積平均縮放成高 GLYPH_H、水平置中於 GLYPH_W 的灰階圖
export function normalizeGlyph(bitmap, bw, bh) {
  const scale = GLYPH_H / bh;
  const nw = Math.max(1, Math.min(GLYPH_W, Math.round(bw * scale)));
  const out = new Float32Array(GLYPH_W * GLYPH_H);
  const offset = (GLYPH_W - nw) >> 1;
  const stepX = bw / nw;
  const stepY = bh / GLYPH_H;
  for (let j = 0; j < GLYPH_H; j++) {
    const fy0 = j * stepY;
    const fy1 = fy0 + stepY;
    for (let i = 0; i < nw; i++) {
      const fx0 = i * stepX;
      const fx1 = fx0 + stepX;
      let sum = 0;
      let weight = 0;
      for (let y = Math.floor(fy0); y < Math.ceil(fy1) && y < bh; y++) {
        const wy = Math.min(y + 1, fy1) - Math.max(y, fy0);
        if (wy <= 0) continue;
        for (let x = Math.floor(fx0); x < Math.ceil(fx1) && x < bw; x++) {
          const wx = Math.min(x + 1, fx1) - Math.max(x, fx0);
          if (wx <= 0) continue;
          sum += bitmap[y * bw + x] * wx * wy;
          weight += wx * wy;
        }
      }
      out[j * GLYPH_W + offset + i] = weight ? sum / weight : 0;
    }
  }
  return out;
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// 封閉空洞的數量與重心高度（6／9／0／8 的外形相近，靠這個分辨）
function holeFeature(glyph) {
  const w = GLYPH_W + 2;
  const h = GLYPH_H + 2;
  const grid = new Uint8Array(w * h);
  for (let y = 0; y < GLYPH_H; y++) {
    for (let x = 0; x < GLYPH_W; x++) {
      if (glyph[y * GLYPH_W + x] >= 0.5) grid[(y + 1) * w + x + 1] = 1;
    }
  }
  const fill = (start, mark) => {
    const stack = [start];
    grid[start] = mark;
    let area = 0;
    let sumY = 0;
    while (stack.length) {
      const i = stack.pop();
      area++;
      sumY += Math.floor(i / w);
      const x = i % w;
      if (x > 0 && !grid[i - 1]) { grid[i - 1] = mark; stack.push(i - 1); }
      if (x < w - 1 && !grid[i + 1]) { grid[i + 1] = mark; stack.push(i + 1); }
      if (i >= w && !grid[i - w]) { grid[i - w] = mark; stack.push(i - w); }
      if (i < w * (h - 1) && !grid[i + w]) { grid[i + w] = mark; stack.push(i + w); }
    }
    return { area, sumY };
  };
  fill(0, 2);
  let count = 0;
  let area = 0;
  let sumY = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i]) continue;
    const hole = fill(i, 3);
    if (hole.area < 5) continue;
    count++;
    area += hole.area;
    sumY += hole.sumY;
  }
  return { count, centerY: area ? (sumY / area - 1) / GLYPH_H : 0 };
}

function shapeSimilarity(glyph, feature, template) {
  let sim = cosine(glyph, template.glyph);
  if (feature.count !== template.feature.count) sim -= 0.12;
  else if (feature.count && Math.abs(feature.centerY - template.feature.centerY) > 0.12) sim -= 0.08;
  return sim;
}

// 以瀏覽器可用的字型畫出範本字形；字型不存在時瀏覽器會退回預設字型，重複的範本不影響結果
export function renderTemplates(chars) {
  const size = 200;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const templates = {};
  for (const ch of chars) {
    templates[ch] = [];
    for (const font of TEMPLATE_FONTS) {
      ctx.clearRect(0, 0, size, size);
      ctx.font = `120px ${font}`;
      ctx.fillStyle = '#000';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(ch, 40, 150);
      const data = ctx.getImageData(0, 0, size, size).data;
      let x0 = size, x1 = -1, y0 = size, y1 = -1;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (data[(y * size + x) * 4 + 3] > 128) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (x1 < 0) continue;
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      const bitmap = new Uint8Array(bw * bh);
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          bitmap[y * bw + x] = data[((y0 + y) * size + x0 + x) * 4 + 3] > 128 ? 1 : 0;
        }
      }
      const glyph = normalizeGlyph(bitmap, bw, bh);
      templates[ch].push({ glyph, feature: holeFeature(glyph) });
    }
  }
  return templates;
}

// ---------------------------------------------------------------------------
// 偵測車位框與框內編號字形
// ---------------------------------------------------------------------------

function detectSpotRects(dark, w, h) {
  const minLength = Math.max(12, Math.round(w * 0.012));
  const { horz, vert } = longRuns(dark, w, h, minLength);
  const merged = new Uint8Array(dark.length);
  for (let i = 0; i < merged.length; i++) merged[i] = horz[i] | vert[i];
  const lines = dilate3(merged, w, h);
  const rects = [];
  for (const region of emptyRegions(lines, w, h)) {
    const rw = region.x1 - region.x0;
    const rh = region.y1 - region.y0;
    const shortSide = Math.min(rw, rh);
    const longSide = Math.max(rw, rh);
    if (shortSide < w * 0.012 || longSide > w * 0.2) continue;
    if (region.area / (rw * rh) < 0.93) continue;
    const aspect = longSide / shortSide;
    if (aspect < 1.5 || aspect > 3.6) continue;
    rects.push({ x: region.x0 - 1, y: region.y0 - 1, w: rw + 2, h: rh + 2 });
  }
  return { rects, lines, horz, vert };
}

// 取框內第一列文字的字形（由左到右）
function extractLabelGlyphs(dark, lines2, w, rect) {
  const inset = Math.max(2, Math.round(w * 0.0008));
  const sx = rect.x + inset;
  const sy = rect.y + inset;
  const sw = rect.w - inset * 2;
  const sh = rect.h - inset * 2;
  if (sw <= 0 || sh <= 0) return [];
  const shortSide = Math.min(rect.w, rect.h);
  // 暗點扣掉框線（含框線外擴的邊緣），剩下的就是文字與斜線
  const local = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    const row = (sy + y) * w + sx;
    for (let x = 0; x < sw; x++) local[y * sw + x] = dark[row + x] && !lines2[row + x] ? 1 : 0;
  }
  const boxes = inkComponents(local, sw, 0, 0, sw, sh)
    .filter(c => Math.max(c.w, c.h) <= 0.5 * shortSide && c.h >= 0.04 * shortSide);
  if (!boxes.length) return [];
  boxes.sort((a, b) => a.y - b.y);
  const firstRow = [boxes[0]];
  let bottom = boxes[0].y + boxes[0].h;
  for (let i = 1; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.y >= bottom - 0.3 * b.h) break;
    firstRow.push(b);
    bottom = Math.max(bottom, b.y + b.h);
  }
  if (firstRow.length > 6) return [];
  firstRow.sort((a, b) => a.x - b.x);
  return firstRow.map(b => {
    const bitmap = new Uint8Array(b.w * b.h);
    for (let k = 0; k < b.pixels.length; k += 2) {
      bitmap[(b.pixels[k + 1] - b.y) * b.w + (b.pixels[k] - b.x)] = 1;
    }
    return normalizeGlyph(bitmap, b.w, b.h);
  });
}

function clusterGlyphs(labels) {
  const clusters = [];
  for (const label of labels) {
    label.ids = label.glyphs.map(glyph => {
      let best = -1;
      let bestSim = 0;
      for (let c = 0; c < clusters.length; c++) {
        const sim = cosine(glyph, clusters[c].mean);
        if (sim > bestSim) { bestSim = sim; best = c; }
      }
      if (bestSim > CLUSTER_SIMILARITY) {
        const cluster = clusters[best];
        for (let i = 0; i < glyph.length; i++) {
          cluster.mean[i] = (cluster.mean[i] * cluster.count + glyph[i]) / (cluster.count + 1);
        }
        cluster.count++;
        return best;
      }
      clusters.push({ mean: Float32Array.from(glyph), count: 1 });
      return clusters.length - 1;
    });
  }
  return clusters;
}

// ---------------------------------------------------------------------------
// 解出每一群字形代表的字元
// ---------------------------------------------------------------------------

// labels: [{ ids: number[] }]；sims[cluster][char] = 外形相似度；known: Set<string>
export function solveGlyphMapping(labels, clusterCounts, sims, known, alphabet) {
  const order = clusterCounts
    .map((count, cluster) => ({ count, cluster }))
    .filter(c => c.count > 0)
    .sort((a, b) => b.count - a.count);
  const knownByLength = new Map();
  for (const k of known) {
    if (!knownByLength.has(k.length)) knownByLength.set(k.length, []);
    knownByLength.get(k.length).push(k);
  }
  const candidates = order.map(({ cluster }) =>
    [...alphabet].sort((a, b) => sims[cluster][b] - sims[cluster][a]));

  const attempt = (budget) => {
    const mapping = new Array(clusterCounts.length).fill(null);
    let best = null;
    let bestScore = -Infinity;
    let solutions = 0;
    let nodes = 0;
    const feasible = () => {
      let bad = 0;
      const seen = new Set();
      for (const label of labels) {
        const ids = label.ids;
        let complete = true;
        for (let i = 0; i < ids.length; i++) if (mapping[ids[i]] === null) { complete = false; break; }
        if (complete) {
          let text = '';
          for (let i = 0; i < ids.length; i++) text += mapping[ids[i]];
          if (seen.has(text)) return false; // 同一編號出現兩次：一定是判讀錯
          seen.add(text);
          if (!known.has(text)) bad++;
        } else {
          const pool = knownByLength.get(ids.length) || [];
          let any = false;
          for (let k = 0; k < pool.length && !any; k++) {
            const cand = pool[k];
            let ok = true;
            for (let i = 0; i < ids.length; i++) {
              const ch = mapping[ids[i]];
              if (ch !== null && ch !== cand[i]) { ok = false; break; }
            }
            any = ok;
          }
          if (!any) bad++;
        }
        if (bad > budget) return false;
      }
      return true;
    };
    const walk = (depth, score) => {
      if (solutions >= 300 || nodes >= 30000) return;
      if (depth === order.length) {
        solutions++;
        if (score > bestScore) { bestScore = score; best = mapping.slice(); }
        return;
      }
      const { cluster, count } = order[depth];
      for (const ch of candidates[depth]) {
        nodes++;
        mapping[cluster] = ch;
        if (feasible()) walk(depth + 1, score + count * sims[cluster][ch]);
        mapping[cluster] = null;
        if (solutions >= 300 || nodes >= 30000) return;
      }
    };
    walk(0, 0);
    return best;
  };

  // 清單與圖面不完全一致時（圖上多畫了幾格、清單少幾筆）逐步放寬容許數
  for (const ratio of [0.04, 0.15, 0.4]) {
    const mapping = attempt(Math.max(1, Math.floor(labels.length * ratio)));
    if (mapping) return mapping;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 主流程：分析底圖
// ---------------------------------------------------------------------------

function analyzeAtThreshold(gray, w, h, threshold, known, alphabet, templates) {
  const dark = binarize(gray, threshold);
  const { rects, lines, horz, vert } = detectSpotRects(dark, w, h);
  const lines2 = dilate3(lines, w, h);
  const labels = [];
  for (const rect of rects) {
    const glyphs = extractLabelGlyphs(dark, lines2, w, rect);
    if (glyphs.length) labels.push({ rect, glyphs });
  }
  const empty = { detections: [], extraCount: 0, horz, vert, width: w, height: h };
  if (!labels.length) return empty;
  const clusters = clusterGlyphs(labels);
  const sims = clusters.map(cluster => {
    const feature = holeFeature(cluster.mean);
    const row = {};
    for (const ch of alphabet) {
      let best = -1;
      for (const template of templates[ch] || []) {
        const sim = shapeSimilarity(cluster.mean, feature, template);
        if (sim > best) best = sim;
      }
      row[ch] = best;
    }
    return row;
  });
  const mapping = solveGlyphMapping(labels, clusters.map(c => c.count), sims, known, alphabet);
  if (!mapping) return empty;
  const detections = [];
  let extraCount = 0;
  for (const label of labels) {
    const text = label.ids.map(id => mapping[id]).join('');
    if (known.has(text)) detections.push({ number: text, ...label.rect });
    else extraCount++;
  }
  return { detections, extraCount, horz, vert, width: w, height: h };
}

// gray: Uint8Array（寬 w、高 h 的灰階圖）；knownNumbers: 這一層的車位編號
export async function analyzeFloorplan({ gray, width, height, knownNumbers, templates }) {
  const known = new Set(knownNumbers.map(numberKey).filter(Boolean));
  const alphabet = [...new Set([...known].join(''))];
  const tpl = templates || renderTemplates(alphabet);
  let best = null;
  for (const threshold of DARK_THRESHOLDS) {
    await nextFrame();
    const result = analyzeAtThreshold(gray, width, height, threshold, known, alphabet, tpl);
    if (!best || result.detections.length > best.detections.length) best = result;
    // 細線較淡的圖才需要用較寬鬆的門檻再試一次
    if (best.detections.length >= known.size * 0.5) break;
  }
  return best;
}

// ---------------------------------------------------------------------------
// 換算成畫布上的方塊
// ---------------------------------------------------------------------------

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

// 在預估位置附近找覆蓋率最高的線；附近沒有線就維持預估位置
function snapEdge(mask, w, h, vertical, center, from, to, tolerance) {
  const lo = Math.max(0, Math.round(center - tolerance));
  const hi = Math.min((vertical ? w : h) - 1, Math.round(center + tolerance));
  const a0 = Math.max(0, Math.round(from));
  const a1 = Math.min(vertical ? h : w, Math.round(to));
  if (a1 <= a0) return { pos: center, hit: false };
  let bestPos = center;
  let bestScore = -Infinity;
  let bestCover = 0;
  for (let c = lo; c <= hi; c++) {
    let sum = 0;
    if (vertical) for (let y = a0; y < a1; y++) sum += mask[y * w + c];
    else for (let x = a0; x < a1; x++) sum += mask[c * w + x];
    const cover = sum / (a1 - a0);
    const score = cover - 0.15 * Math.abs(c - center) / tolerance;
    if (score > bestScore) { bestScore = score; bestPos = c; bestCover = cover; }
  }
  return bestCover >= 0.6 ? { pos: bestPos, hit: true } : { pos: center, hit: false };
}

const isSideways = (rotation) => Math.abs(((Number(rotation) || 0) % 180 + 180) % 180 - 90) < 45;

// 以外框（未旋轉的軸向外框）回推方塊的 x／y／寬／高
function boxFromBounds(bounds, sideways) {
  const cx = (bounds.x0 + bounds.x1) / 2;
  const cy = (bounds.y0 + bounds.y1) / 2;
  const bw = bounds.x1 - bounds.x0;
  const bh = bounds.y1 - bounds.y0;
  const width = sideways ? bh : bw;
  const height = sideways ? bw : bh;
  return {
    x: Math.round(cx - width / 2),
    y: Math.round(cy - height / 2),
    width: Math.max(4, Math.round(width)),
    height: Math.max(4, Math.round(height)),
  };
}

function boundsOfSpot(spot) {
  const sideways = isSideways(spot.rotation);
  const cx = spot.x + spot.width / 2;
  const cy = spot.y + spot.height / 2;
  const hw = (sideways ? spot.height : spot.width) / 2;
  const hh = (sideways ? spot.width : spot.height) / 2;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
}

// 以已對上的車位求「舊畫布座標 → 新畫布座標」的等比縮放＋位移
function fitSimilarity(pairs) {
  if (pairs.length < 3) return null;
  let keep = pairs.map(() => true);
  let fit = null;
  for (let round = 0; round < 4; round++) {
    const used = pairs.filter((_, i) => keep[i]);
    if (used.length < 3) return null;
    const mean = (pick) => used.reduce((sum, p) => sum + pick(p), 0) / used.length;
    const ox = mean(p => p.from.x), oy = mean(p => p.from.y);
    const nx = mean(p => p.to.x), ny = mean(p => p.to.y);
    let num = 0, den = 0;
    for (const p of used) {
      num += (p.from.x - ox) * (p.to.x - nx) + (p.from.y - oy) * (p.to.y - ny);
      den += (p.from.x - ox) ** 2 + (p.from.y - oy) ** 2;
    }
    if (!den) return null;
    const scale = num / den;
    fit = { scale, tx: nx - scale * ox, ty: ny - scale * oy };
    const residuals = pairs.map(p => Math.hypot(p.from.x * scale + fit.tx - p.to.x, p.from.y * scale + fit.ty - p.to.y));
    const limit = Math.max(6, 3 * median(residuals));
    keep = residuals.map(r => r < limit);
    fit.residual = median(residuals);
    fit.inliers = keep.filter(Boolean).length;
  }
  // 舊方塊若只是匯入後的預設排列，配對會對不起來：視為沒有基準
  if (!fit || fit.scale <= 0 || fit.residual > TARGET_SPOT_WIDTH * 0.35 || fit.inliers < Math.max(3, pairs.length * 0.6)) return null;
  return fit;
}

// analysis: analyzeFloorplan 的結果（工作圖座標）；workScale: 工作圖／原圖的比例
// spots: 既有方塊 [{ id, spotId, x, y, width, height, rotation }]
// parkingNumbers: 這一層系統裡的車位編號（還沒有方塊的會新建）
export function planAlignment({ analysis, workScale, naturalWidth, naturalHeight, spots, parkingNumbers }) {
  const { detections } = analysis;
  if (!detections.length) return null;
  const shortSide = median(detections.map(d => Math.min(d.w, d.h))) / workScale;
  let displayScale = TARGET_SPOT_WIDTH / shortSide;
  const longSide = Math.max(naturalWidth, naturalHeight);
  displayScale = Math.min(Math.max(displayScale, 600 / longSide), 8000 / longSide);
  const toCanvas = displayScale / workScale;

  const detected = new Map();
  for (const d of detections) {
    detected.set(d.number, {
      x0: d.x * toCanvas, y0: d.y * toCanvas, x1: (d.x + d.w) * toCanvas, y1: (d.y + d.h) * toCanvas,
    });
  }

  const result = [];
  const pairs = [];
  const pending = [];
  const usedKeys = new Set();
  for (const spot of spots) {
    const key = numberKey(spot.spotId);
    const bounds = usedKeys.has(key) ? null : detected.get(key);
    if (bounds) {
      usedKeys.add(key);
      const old = boundsOfSpot(spot);
      pairs.push({
        from: { x: (old.x0 + old.x1) / 2, y: (old.y0 + old.y1) / 2 },
        to: { x: (bounds.x0 + bounds.x1) / 2, y: (bounds.y0 + bounds.y1) / 2 },
      });
      result.push({ id: spot.id, spotId: spot.spotId, rotation: spot.rotation || 0, unaligned: false, ...boxFromBounds(bounds, isSideways(spot.rotation)) });
    } else {
      pending.push(spot);
    }
  }

  const created = [];
  const missing = [];
  for (const number of parkingNumbers) {
    const key = numberKey(number);
    if (!key || usedKeys.has(key) || spots.some(s => numberKey(s.spotId) === key)) continue;
    const bounds = detected.get(key);
    if (bounds) {
      usedKeys.add(key);
      const sideways = bounds.x1 - bounds.x0 > bounds.y1 - bounds.y0;
      created.push({ id: null, spotId: number, rotation: sideways ? 90 : 0, unaligned: false, ...boxFromBounds(bounds, sideways) });
    } else {
      missing.push(number);
    }
  }

  // 找不到框的既有方塊：依已對上的車位推算位置，再往附近的線貼齊
  const fit = fitSimilarity(pairs);
  const stack = [];
  for (const spot of pending) {
    if (!fit) { stack.push({ id: spot.id, spotId: spot.spotId }); continue; }
    const old = boundsOfSpot(spot);
    const bounds = {
      x0: old.x0 * fit.scale + fit.tx, y0: old.y0 * fit.scale + fit.ty,
      x1: old.x1 * fit.scale + fit.tx, y1: old.y1 * fit.scale + fit.ty,
    };
    const { horz, vert, width: w, height: h } = analysis;
    const px = (v) => v / toCanvas;
    const tolerance = px(TARGET_SPOT_WIDTH) * 0.15;
    const margin = px(TARGET_SPOT_WIDTH) * 0.15;
    const left = snapEdge(vert, w, h, true, px(bounds.x0), px(bounds.y0) + margin, px(bounds.y1) - margin, tolerance);
    const right = snapEdge(vert, w, h, true, px(bounds.x1), px(bounds.y0) + margin, px(bounds.y1) - margin, tolerance);
    const top = snapEdge(horz, w, h, false, px(bounds.y0), left.pos + margin, right.pos - margin, tolerance);
    const bottom = snapEdge(horz, w, h, false, px(bounds.y1), left.pos + margin, right.pos - margin, tolerance);
    const snapped = { x0: left.pos * toCanvas, y0: top.pos * toCanvas, x1: right.pos * toCanvas, y1: bottom.pos * toCanvas };
    result.push({ id: spot.id, spotId: spot.spotId, rotation: spot.rotation || 0, unaligned: true, ...boxFromBounds(snapped, isSideways(spot.rotation)) });
  }
  for (const number of missing) stack.push({ id: null, spotId: number });

  // 沒有位置可推算的排在左上角，等人拖到定位
  const canvasWidth = Math.round(naturalWidth * displayScale);
  const canvasHeight = Math.round(naturalHeight * displayScale);
  const stackHeight = Math.round(TARGET_SPOT_WIDTH * 2.2);
  const perRow = Math.max(1, Math.floor((canvasWidth - 16) / (TARGET_SPOT_WIDTH + 6)));
  stack.forEach((item, index) => {
    result.push({
      ...item,
      rotation: 0,
      unaligned: true,
      x: 8 + (index % perRow) * (TARGET_SPOT_WIDTH + 6),
      y: 8 + Math.floor(index / perRow) * (stackHeight + 6),
      width: TARGET_SPOT_WIDTH,
      height: stackHeight,
    });
  });

  return {
    displayScale,
    canvasWidth,
    canvasHeight,
    spots: [...result, ...created],
    alignedCount: result.filter(s => !s.unaligned).length + created.length,
    unalignedCount: result.filter(s => s.unaligned).length,
    extraCount: analysis.extraCount,
  };
}

// ---------------------------------------------------------------------------
// 讀取底圖像素
// ---------------------------------------------------------------------------

// 以 fetch 重新取得底圖（頁面上的 <img> 沒帶 CORS，快取的回應不能拿來讀像素）
export async function loadFloorplanPixels(url) {
  const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
  if (!response.ok) throw new Error(`底圖讀取失敗（${response.status}）`);
  const objectUrl = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const naturalWidth = image.naturalWidth;
    const naturalHeight = image.naturalHeight;
    if (!naturalWidth || !naturalHeight) throw new Error('底圖沒有固定尺寸');
    const workScale = Math.min(1, MAX_WORK_SIDE / Math.max(naturalWidth, naturalHeight));
    const width = Math.round(naturalWidth * workScale);
    const height = Math.round(naturalHeight * workScale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
    }
    return { gray, width, height, naturalWidth, naturalHeight, workScale };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

// 一次完成：讀圖 → 分析 → 換算方塊。找不到任何車位時回傳 null
export async function autoAlignFloorplan({ imageUrl, spots, parkingNumbers }) {
  const pixels = await loadFloorplanPixels(imageUrl);
  const knownNumbers = [...parkingNumbers, ...spots.map(s => s.spotId)];
  const analysis = await analyzeFloorplan({ ...pixels, knownNumbers });
  // 對上的不到一半：這張圖不適用（非線稿、斜角車位等），不動現有方塊
  const knownCount = new Set(knownNumbers.map(numberKey).filter(Boolean)).size;
  if (analysis.detections.length < Math.max(1, Math.ceil(knownCount * 0.5))) return null;
  return planAlignment({
    analysis,
    workScale: pixels.workScale,
    naturalWidth: pixels.naturalWidth,
    naturalHeight: pixels.naturalHeight,
    spots,
    parkingNumbers,
  });
}
