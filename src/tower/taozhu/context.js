// 周邊城市與地形（白模）。資料 context.bin 由 docs/local/taozhu-model/build/context/build-context.mjs 產生。
//
//   const ctx = await loadContext(THREE, { materials, landmarks: 'plain' | 'detailed' })
//   scene.add(ctx.group)
//
// 只負責幾何：City、Terrain（含山林）、Ground cover（公園、水面、人行帶、路緣、道路）、City trees、Ground shade
// （牆腳、樹影、街燈光斑）。材質由 core/cityscape.js 提供，沒給就用素色。
//
// City 的頂點屬性：wall = [沿牆距離 × 40, 該牆面總長 × 40, 地面高程 × 10, 屋頂離地 × 10]，
// mark = [牆面編號, 棟別明度, 是否開窗, 0]（0–1），home = 所屬街廓中心 [x, z]。
// landmarks 為 'plain' 時，地標與圓頂畫成同高、同佔地的普通量體。

export const COVER = ['park', 'water', 'walk', 'curb', 'road'];   // 同 decalSplit 順序，後畫的蓋住先畫的
const LIFT = 0.015;                         // 貼花離地高度；地形另往後推，不會閃爍
const APRON = 1.2, APRON_R = 330;           // 牆腳暗帶的寬度與範圍
const RIM = 0.3, PARAPET = 0.9;             // 女兒牆厚與高
const BEND = Math.cos((24 * Math.PI) / 180); // 折角小於 24° 的牆視為同一面，窗格連續

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`context.bin ${res.status}`);
  let buf = await res.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) {   // 伺服器沒有先解壓時自己解
    buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return buf;
}

function decode(buf) {
  const n = new DataView(buf).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const a = {};
  for (const [name, [type, offset, length, stride]] of Object.entries(meta.arrays)) {
    const b = new Uint8Array(buf, 4 + n + offset, type === 'u8' ? length : length * 2);
    if (type === 'u8') { a[name] = b; continue; }
    if (type === 'i16') {                       // 差分＋zigzag
      const o = (a[name] = new Int16Array(length));
      for (let i = 0; i < length; i++) {
        const z = b[i] | (b[length + i] << 8), d = (z >>> 1) ^ -(z & 1);
        o[i] = i < stride ? d : o[i - stride] + d;
      }
    } else {                                    // 索引：目前最大編號 − 值
      const o = (a[name] = new Uint32Array(length));
      let top = 0;
      for (let i = 0; i < length; i++) {
        const c = b[i] | (b[length + i] << 8);
        o[i] = top - c;
        if (!c) top++;
      }
    }
  }
  return { meta, a };
}

/** 依分割位元還原三角網，並把高度攤到 20 m 網格供 heightAt 使用。 */
function decodeTerrain({ n, cell, half }, bits, y10) {
  const T = n - 1, ids = new Int32Array(n * n).fill(-1);
  const nodes = [], tri = [];
  let bit = 0;
  const vid = (x, y) => { const k = y * n + x; if (ids[k] < 0) { ids[k] = nodes.length; nodes.push(k); } return ids[k]; };
  const walk = (ax, ay, bx, by, cx, cy) => {
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1) {
      const split = (bits[bit >> 3] >> (bit & 7)) & 1;
      bit++;
      if (split) {
        const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
        walk(cx, cy, ax, ay, mx, my);
        walk(bx, by, cx, cy, mx, my);
        return;
      }
    }
    tri.push(vid(ax, ay), vid(bx, by), vid(cx, cy));
  };
  walk(0, 0, T, T, T, 0);
  walk(T, T, 0, 0, 0, T);

  const s = new Float32Array(n * n);
  for (let t = 0; t < tri.length; t += 3) {
    const a = nodes[tri[t]], b = nodes[tri[t + 1]], c = nodes[tri[t + 2]];
    const ax = a % n, ay = (a / n) | 0, bx = b % n, by = (b / n) | 0, cx = c % n, cy = (c / n) | 0;
    const ha = y10[tri[t]] / 10, hb = y10[tri[t + 1]] / 10, hc = y10[tri[t + 2]] / 10;
    const d = 1 / ((by - cy) * (ax - cx) + (cx - bx) * (ay - cy));
    const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), y1 = Math.max(ay, by, cy);
    for (let y = Math.min(ay, by, cy); y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) * d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) * d;
      if (u > -1e-6 && v > -1e-6 && u + v < 1.000001) s[y * n + x] = u * ha + v * hb + (1 - u - v) * hc;
    }
  }
  const max = n - 1.001;
  const heightAt = (x, z) => {
    const u = Math.min(max, Math.max(0, (x + half) / cell)), v = Math.min(max, Math.max(0, (z + half) / cell));
    const i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * n + i;
    const a = s[k], b = s[k + 1], c = s[k + n], e = s[k + n + 1];
    if ((i + j) & 1) return p + q <= 1 ? a + (b - a) * p + (c - a) * q : e + (c - e) * (1 - p) + (b - e) * (1 - q);
    return p >= q ? a + (b - a) * p + (e - b) * q : a + (e - c) * p + (c - a) * q;
  };
  return { nodes, tri, heightAt };
}

function terrainArrays(meta, a, { nodes, tri }) {
  const { n, cell, half } = meta.grid, T = n - 1, m = nodes.length;
  const pos = [], nor = [], hill = [];
  for (let v = 0; v < m; v++) {
    const k = nodes[v], nx = (a.terrainN[v * 2] << 24 >> 24) / 127, nz = (a.terrainN[v * 2 + 1] << 24 >> 24) / 127;
    pos.push((k % n) * cell - half, a.terrainY[v] / 10, ((k / n) | 0) * cell - half);
    nor.push(nx, Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz)), nz);
    hill.push(a.terrainHill[v] / 255);
  }
  // 外裙：從 5 km 邊界往外收到平地，山體不會在邊界露出斷面。
  const around = (k) => { const i = k % n, j = (k / n) | 0; return j === 0 ? i : i === T ? T + j : j === T ? 3 * T - i : 4 * T - j; };
  const onRim = (k) => { const i = k % n, j = (k / n) | 0; return i === 0 || j === 0 || i === T || j === T; };
  const rim = nodes.map((k, v) => [k, v]).filter(([k]) => onRim(k)).sort((p, q) => around(p[0]) - around(q[0])).map(([, v]) => v);
  let prev = rim;
  for (const [scale, f] of [[1.35, 0.55], [1.9, 0.12], [3.2, 0]]) {
    const ring = rim.map((v) => {
      pos.push(pos[v * 3] * scale, Math.max(0, pos[v * 3 + 1]) * f, pos[v * 3 + 2] * scale);
      nor.push(0, 1, 0);
      hill.push(hill[v] * f);
      return hill.length - 1;
    });
    ring.forEach((v, i) => { const j = (i + 1) % ring.length; tri.push(prev[i], prev[j], ring[j], prev[i], ring[j], v); });
    prev = ring;
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), hill, idx: new Uint32Array(tri) };
}

/** 可一直加的頂點與三角形，最後一次轉成緊湊陣列。 */
function pile() {
  const pos = [], nor = [], wall = [], mark = [], home = [], idx = [];
  return {
    pos, idx,
    put(x, y, z, nx, ny, nz, w, m, h) {
      pos.push(x, y, z); nor.push(nx * 127, ny * 127, nz * 127, 0); wall.push(w[0], w[1], w[2], w[3]); mark.push(m[0], m[1], m[2], 0); home.push(h[0], h[1]);
      return pos.length / 3 - 1;
    },
    quad(a, b, c, d) { idx.push(a, b, c, a, c, d); },
    arrays: () => ({ position: [new Float32Array(pos), 3], normal: [new Int8Array(nor), 4, true], wall: [new Int16Array(wall), 4], mark: [new Uint8Array(mark), 4, true], home: [new Int16Array(home), 2], index: new Uint32Array(idx) }),
  };
}

const outwards = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, (a[0] - b[0]) / l, l]; };
/** 環上每個頂點往外（dist > 0）平移後的位置，轉角斜接。 */
const offset = (ring, sides, dist) => ring.map(([x, z], i) => {
  const p = sides[(i + ring.length - 1) % ring.length], q = sides[i];
  const nx = p[0] + q[0], nz = p[1] + q[1], k = dist / Math.max(0.35, (nx * nx + nz * nz) / 2);
  return [x + nx * k, z + nz * k];
});

/** 棱柱、女兒牆與圓頂 → 一份合併幾何；順便收集近處牆腳的線段。 */
function cityArrays(a, ground, detailed) {
  const out = pile(), feet = [], skip = detailed ? 16 : 32;
  const isHidden = (e) => (a.wallHide[e >> 3] >> (e & 7)) & 1;
  let at = 0, roof = 0, ringAt = 0, edge = 0, home = [0, 0];
  for (let b = 0; b < a.cityBase.length; b++) {
    const base = a.cityBase[b] / 10, top = a.cityTop[b] / 10, flag = a.cityFlag[b];
    const rings = [];
    let verts = 0;
    for (let r = 0; r < a.cityRings[b]; r++) {
      const len = a.ringLen[ringAt++], pts = [], hide = [];
      for (let i = 0; i < len; i++) { pts.push([a.cityXZ[at * 2] / 10, a.cityXZ[at * 2 + 1] / 10]); hide.push(isHidden(edge++)); at++; }
      rings.push({ pts, hide });
      verts += len;
    }
    const nTri = verts + 2 * (rings.length - 1) - 2, r0 = roof;
    if (!(flag & 1)) roof += nTri * 3;
    if (flag & skip) continue;
    const flat = rings.flatMap(({ pts }) => pts), solid = !!(flag & 4);
    // 屋突緊接在所屬的棟之後，中心沿用該棟，降低街廓時才會一起動。
    if (!(solid && b && a.cityTop[b - 1] === a.cityBase[b])) home = [0, 1].map((k) => flat.reduce((s, p) => s + p[k], 0) / verts);
    const foot = flag & 2 ? ground(home[0], home[1]) : solid ? base : base + 1;
    const f = Math.round(foot * 10), H = Math.round((top - foot) * 10), tone = a.cityTone[b], rim = flag & 8 ? top + PARAPET : top;
    const near = !(flag & 2) && !solid && Math.hypot(home[0], home[1]) < APRON_R;
    rings.forEach(({ pts, hide }, r) => {
      const n = pts.length, sides = pts.map((p, i) => outwards(p, pts[(i + 1) % n]));
      const turns = (i) => { const p = sides[(i + n - 1) % n], q = sides[i]; return p[0] * q[0] + p[1] * q[1] < BEND; };
      let first = 0;
      while (first < n && !turns(first)) first++;
      first %= n;
      const inner = flag & 8 ? offset(pts, sides, -RIM) : null, apron = near ? offset(pts, sides, APRON) : null;
      // 沿牆距離：同一面牆（折角小）連續累計
      for (let k = 0; k < n;) {
        let end = k + 1;
        while (end < n && !turns((first + end) % n)) end++;
        let whole = 0, u = 0;
        for (let i = k; i < end; i++) whole += sides[(first + i) % n][2];
        const look = [(b * 37 + r * 11 + ((first + k) % n) * 53) & 255, tone, solid ? 0 : 255], L = Math.min(32767, Math.round(whole * 40));
        for (; k < end; k++) {
          const i = (first + k) % n, j = (i + 1) % n, [nx, nz, l] = sides[i], [A, B] = [pts[i], pts[j]];
          const u0 = Math.min(32767, Math.round(u * 40)), u1 = Math.min(32767, Math.round((u + l) * 40));
          u += l;
          if (hide[i]) continue;
          const w0 = [u0, L, f, H], w1 = [u1, L, f, H];
          out.quad(out.put(A[0], base, A[1], nx, 0, nz, w0, look, home), out.put(A[0], rim, A[1], nx, 0, nz, w0, look, home), out.put(B[0], rim, B[1], nx, 0, nz, w1, look, home), out.put(B[0], base, B[1], nx, 0, nz, w1, look, home));
          if (inner) {
            const [C, D] = [inner[i], inner[j]], bare = [0, tone, 0];
            out.quad(out.put(A[0], rim, A[1], 0, 1, 0, w0, bare, home), out.put(C[0], rim, C[1], 0, 1, 0, w0, bare, home), out.put(D[0], rim, D[1], 0, 1, 0, w0, bare, home), out.put(B[0], rim, B[1], 0, 1, 0, w0, bare, home));
            out.quad(out.put(D[0], top, D[1], -nx, 0, -nz, w0, bare, home), out.put(D[0], rim, D[1], -nx, 0, -nz, w0, bare, home), out.put(C[0], rim, C[1], -nx, 0, -nz, w0, bare, home), out.put(C[0], top, C[1], -nx, 0, -nz, w0, bare, home));
          }
          if (apron) feet.push([A, B, apron[j], apron[i], home, top - foot]);
        }
      }
    });
    for (let cap = 0; cap < (flag & 2 ? 2 : 1); cap++) {       // 0 屋頂；1 懸空量體的底面
      const k = out.pos.length / 3;
      for (const [x, z] of flat) out.put(x, cap ? base : top, z, 0, cap ? -1 : 1, 0, [0, 0, f, H], [0, tone, 0], home);
      for (let i = 0; i < nTri; i++) {
        let p = 0, q = i + 2, s = i + 1;
        if (!(flag & 1)) { p = a.roofIdx[r0 + i * 3]; q = a.roofIdx[r0 + i * 3 + 1]; s = a.roofIdx[r0 + i * 3 + 2]; }
        out.idx.push(k + p, k + (cap ? s : q), k + (cap ? q : s));
      }
    }
  }
  if (detailed) {
    facets(a.domePos, a.domeIdx, ground, 0, out);
    facets(a.towerPos, a.towerIdx, () => a.towerPos[1] / 10 + 1, 255, out);
  }
  return { ...out.arrays(), feet };
}

/** 共用頂點網格（圓頂、508 m 高塔）攤成平面法線。 */
function facets(p, tri, ground, windows, out) {
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const wx = p[c] - p[a], wy = p[c + 1] - p[a + 1], wz = p[c + 2] - p[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz) || 1, flat = Math.hypot(nx, nz) || 1;
    for (const k of [a, b, c]) {
      const [x, y, z] = [p[k] / 10, p[k + 1] / 10, p[k + 2] / 10], f = ground(x, z);
      const along = Math.max(-800, Math.min(800, (nx * z - nz * x) / flat));   // 斜面沒有轉角，窗格以世界座標排
      out.idx.push(out.put(x, y, z, nx / l, ny / l, nz / l, [along * 40, 32767, f * 10, 5080], [i & 255, 128, windows], [x, z]));
    }
  }
}

/** 貼地的明暗：牆腳暗帶、樹影、街燈光斑。shape = [u, v, 種類, 高度或冠徑]，種類 0 牆腳、1 樹影、2 街燈。 */
function shadeArrays(a, feet, ground) {
  const pos = [], shape = [], home = [], idx = [];
  const put = (x, z, lift, s, h) => { pos.push(x, ground(x, z) + lift, z); shape.push(...s); home.push(h[0], h[1]); };
  const quad = () => { const k = pos.length / 3 - 4; idx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  for (const [A, B, C, D, h, top] of feet) {
    put(A[0], A[1], 0.03, [0, 1, 0, top], h); put(B[0], B[1], 0.03, [0, 1, 0, top], h); put(C[0], C[1], 0.03, [0, 0, 0, top], h); put(D[0], D[1], 0.03, [0, 0, 0, top], h);
    quad();
  }
  const corners = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
  for (let i = 0; i < a.treeXZ.length; i += 2) {
    const x = a.treeXZ[i] / 10, z = a.treeXZ[i + 1] / 10, tall = a.treeSize[i] / 20, wide = a.treeSize[i + 1] / 20;
    for (const [u, v] of corners) put(x, z, 0.04, [u, v, 1 + Math.min(0.99, wide / 20), tall], [x, z]);
    quad();
  }
  const day = idx.length;
  for (let i = 0; i < a.lampTurn.length; i++) {
    const x = a.lampXZ[i * 2] / 10, z = a.lampXZ[i * 2 + 1] / 10, t = (a.lampTurn[i] / 255) * Math.PI, c = Math.cos(t), s = Math.sin(t);
    for (const [u, v] of corners) put(x + c * u * 6.5 - s * v * 4.2, z + s * u * 6.5 + c * v * 4.2, 0.05, [u, v, 2, 0], [x, z]);
    quad();
  }
  return { position: [new Float32Array(pos), 3], shape: [new Float32Array(shape), 4], home: [new Float32Array(home), 2], index: new Uint32Array(idx), day };
}

export async function loadContext(T, opts = {}) {
  const buf = await download(opts.url || new URL('./context.bin', import.meta.url));
  const t0 = performance.now();
  const { meta, a } = decode(buf);
  const tin = decodeTerrain(meta.grid, a.terrainSplit, a.terrainY);
  const { heightAt } = tin;

  const group = new T.Group();
  group.name = 'Context';
  const plain = (name, color) => Object.assign(new T.MeshStandardMaterial({ color, roughness: 0.95 }), { name });
  const materials = {
    city: plain('City', '#eef0f2'), terrain: plain('Terrain', '#dcd8cf'), cover: plain('Ground cover', '#c4ccd0'),
    trees: plain('City trees', '#8fa487'), shade: plain('Ground shade', '#c4ccd0'), ...opts.materials,
  };
  const add = (name, material, { index, ...attributes }, Geometry = T.BufferGeometry) => {
    const g = new Geometry();
    for (const [key, [array, size, normalized = false]] of Object.entries(attributes)) g.setAttribute(key, new T.BufferAttribute(array, size, normalized));
    g.setIndex(new T.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = new T.Mesh(g, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  };

  // 地形；kind = 山林程度 0–1
  const land = terrainArrays(meta, a, tin);
  add('Terrain', materials.terrain, { position: [land.pos, 3], normal: [land.nor, 3], kind: [new Float32Array(land.hill), 1], index: land.idx });

  // 貼花：依 COVER 的順序畫，不寫深度
  const nd = a.decalXZ.length / 2, tris = a.decalLen.reduce((s, n) => s + n - 2, 0), index = new Uint32Array(tris * 3);
  const ends = meta.decalSplit.map((_, c) => meta.decalSplit.slice(0, c + 1).reduce((s, n) => s + n, 0));
  // 頂點可能被不同類別共用（邊界重合），所以要逐類別拆開
  const kind = new Int8Array(nd).fill(-1), extra = [], twin = new Map();
  for (let i = 0, p = 0, t = 0; i < a.decalLen.length; i++) {
    const n = a.decalLen[i], c = ends.findIndex((end) => t < end);
    const own = (v) => {
      if (kind[v] < 0) kind[v] = c;
      if (kind[v] === c) return v;
      const k = v * 8 + c;
      if (!twin.has(k)) { twin.set(k, nd + extra.length); extra.push([v, c]); }
      return twin.get(k);
    };
    const first = own(a.decalIdx[p]);
    for (let j = 1; j < n - 1; j++) index.set([first, own(a.decalIdx[p + j + 1]), own(a.decalIdx[p + j])], t++ * 3);
    p += n;
  }
  const count = nd + extra.length, coverPos = new Float32Array(count * 3), coverNor = new Float32Array(count * 3), coverKind = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [v, c] = i < nd ? [i, Math.max(0, kind[i])] : extra[i - nd];
    const x = a.decalXZ[v * 2] / 10, z = a.decalXZ[v * 2 + 1] / 10;
    const gx = (heightAt(x + 12, z) - heightAt(x - 12, z)) / 24, gz = (heightAt(x, z + 12) - heightAt(x, z - 12)) / 24, l = Math.hypot(gx, 1, gz);
    coverPos.set([x, heightAt(x, z) + LIFT, z], i * 3);
    coverNor.set([-gx / l, 1 / l, -gz / l], i * 3);
    coverKind[i] = c;
  }
  add('Ground cover', materials.cover, { position: [coverPos, 3], normal: [coverNor, 3], kind: [coverKind, 1], index });

  const { feet, ...city } = cityArrays(a, heightAt, opts.landmarks === 'detailed');
  add('City', materials.city, city);

  // 樹：每棵一片樹冠、一片樹幹，由著色器轉向鏡頭
  const trees = a.treeXZ.length / 2, spot = new Float32Array(trees * 4), crown = new Float32Array(trees);
  for (let i = 0; i < trees; i++) {
    const x = a.treeXZ[i * 2] / 10, z = a.treeXZ[i * 2 + 1] / 10;
    spot.set([x, heightAt(x, z), z, a.treeSize[i * 2] / 20], i * 4);
    crown[i] = a.treeSize[i * 2 + 1] / 20;
  }
  const quads = [];
  for (const part of [0, 1]) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) quads.push(u, v, part);
  const wood = add('City trees', materials.trees, { position: [new Float32Array(quads), 3], index: new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]) }, T.InstancedBufferGeometry);
  wood.geometry.setAttribute('spot', new T.InstancedBufferAttribute(spot, 4));
  wood.geometry.setAttribute('crown', new T.InstancedBufferAttribute(crown, 1));
  wood.geometry.instanceCount = trees;
  wood.frustumCulled = false;

  const { day, ...shades } = shadeArrays(a, feet, heightAt);
  const shade = add('Ground shade', materials.shade, shades);
  shade.userData.day = day;                 // 白天只畫到這個索引，後面是街燈

  const triangles = group.children.reduce((s, m) => s + (m.geometry.index.count / 3) * (m.geometry.instanceCount || 1), 0);
  return {
    group,
    attribution: meta.attribution,
    landmarks: meta.landmarks,       // 頂點高程 = position[1] + height
    heightAt,
    materials,
    stats: { triangles, drawCalls: group.children.length, bytes: buf.byteLength, buildMs: performance.now() - t0 },
    dispose() {
      group.removeFromParent();
      for (const m of group.children) m.geometry.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}
