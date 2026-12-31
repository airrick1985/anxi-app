import * as T from 'three';

// Builds one mesh out of simple shapes. A vertex knows its surface, the layout it belongs to, what
// it is part of, the height at which its piece starts and which entry of the cutting heights holds
// for it, so that one material can paint, cut and exchange everything with a few numbers.
export const surfaces = ['floor', 'wall', 'ceiling', 'joinery', 'stone', 'metal', 'fabric', 'tile', 'linen', 'porcelain', 'dark', 'frame', 'mirror', 'lamp', 'kerb'];
export const kinds = { item: 0, wall: 1, core: 2, ceiling: 3, floor: 4, line: 5 };
const { cos, sin, hypot, PI, max, min } = Math;

export function createKit() {
    const position = [];
    const normal = [];
    const info = [];
    const base = [];
    const index = [];
    let place = { x: 0, y: 0, z: 0, c: 1, s: 0 };
    const now = { surface: 0, tag: 0, kind: 0, tone: 128, base: 0, slot: 0 };

    function vertex(x, y, z, nx, ny, nz) {
        const { c, s } = place;
        position.push(place.x + x * c + z * s, place.y + y, place.z - x * s + z * c);
        normal.push(Math.round((nx * c + nz * s) * 127), Math.round(ny * 127), Math.round((nz * c - nx * s) * 127), 0);
        info.push(now.surface, now.tag, now.kind, now.tone);
        base.push(now.base, now.slot);
        return position.length / 3 - 1;
    }
    // Turned so that its front is on the side of its normals.
    function triangle(a, b, c) {
        const p = (i, k) => position[i * 3 + k];
        const n = (k) => normal[a * 4 + k] + normal[b * 4 + k] + normal[c * 4 + k];
        const [ux, uy, uz] = [0, 1, 2].map((k) => p(b, k) - p(a, k));
        const [vx, vy, vz] = [0, 1, 2].map((k) => p(c, k) - p(a, k));
        const facing = (uy * vz - uz * vy) * n(0) + (uz * vx - ux * vz) * n(1) + (ux * vy - uy * vx) * n(2);
        if (facing >= 0) index.push(a, b, c);
        else index.push(a, c, b);
    }
    const quad = (a, b, c, d) => { triangle(a, b, c); triangle(a, c, d); };
    // Four corners in order round the face, one normal.
    function face(points, [nx, ny, nz]) {
        const ids = points.map(([x, y, z]) => vertex(x, y, z, nx, ny, nz));
        for (let i = 2; i < ids.length; i++) triangle(ids[0], ids[i - 1], ids[i]);
    }

    // Runs fn in a frame of its own: x right, z to the front, turn in degrees.
    function at(x, z, turn, fn, y = 0) {
        const was = place;
        const [c, s] = [cos((turn * PI) / 180), sin((turn * PI) / 180)];
        place = { x: was.x + x * was.c + z * was.s, y: was.y + y, z: was.z - x * was.s + z * was.c, c: was.c * c - was.s * s, s: was.s * c + was.c * s };
        fn();
        place = was;
    }
    // Sets what the next shapes are made of. tone 1 is the plain colour.
    function use(surface, tone = 1) {
        now.surface = surfaces.indexOf(surface);
        now.tone = Math.round(max(0, min(1, tone / 2)) * 255);
    }
    // { tag, kind: a name in `kinds`, slot }
    const part = ({ kind, ...rest }) => Object.assign(now, rest, kind && { kind: kinds[kind] });

    // A box standing on height y, middle x, z. Its edges are cut by `bevel`; the normals run from
    // face to face there, which gives the edge its light. Without `under` the lower face is left out.
    function box(w, h, d, { x = 0, y = 0, z = 0, bevel = 0.003, under = y > 0.02, top = true } = {}) {
        now.base = place.y + y;
        const half = [w / 2, h / 2, d / 2];
        const b = min(bevel, ...half.map((n) => n * 0.9));
        const ids = {};
        const key = (axis, signs) => axis * 8 + (signs[0] > 0 ? 1 : 0) + (signs[1] > 0 ? 2 : 0) + (signs[2] > 0 ? 4 : 0);
        const has = (axis, sign) => axis !== 1 || (sign > 0 ? top : under);
        for (let axis = 0; axis < 3; axis++) {
            for (let k = 0; k < 8; k++) {
                const signs = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
                if (!has(axis, signs[axis])) continue;
                const p = signs.map((sign, i) => sign * (i === axis || (i === 1 && !has(1, sign)) ? half[i] : half[i] - b));
                const n = [0, 0, 0];
                n[axis] = signs[axis];
                ids[key(axis, signs)] = vertex(x + p[0], y + half[1] + p[1], z + p[2], ...n);
            }
        }
        for (let axis = 0; axis < 3; axis++) {
            const [b1, b2] = [(axis + 1) % 3, (axis + 2) % 3];
            for (const sign of [-1, 1]) {
                if (has(axis, sign)) {
                    const corner = (p, q) => { const signs = []; signs[axis] = sign; signs[b1] = p; signs[b2] = q; return ids[key(axis, signs)]; };
                    quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1));
                }
                // The edge to the next axis
                for (const other of [-1, 1]) {
                    if (!b || !has(axis, sign) || !has(b1, other)) continue;
                    const edge = (own, far) => { const signs = []; signs[axis] = sign; signs[b1] = other; signs[b2] = far; return ids[key(own, signs)]; };
                    quad(edge(axis, -1), edge(axis, 1), edge(b1, 1), edge(b1, -1));
                }
            }
        }
        if (!b) return;
        for (let k = 0; k < 8; k++) {
            const signs = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
            if (has(1, signs[1])) triangle(ids[key(0, signs)], ids[key(1, signs)], ids[key(2, signs)]);
        }
    }

    // A cushion: a box with round edges.
    function soft(w, h, d, { x = 0, y = 0, z = 0, round = 0.045, seg = 2, tilt = 0 } = {}) {
        now.base = place.y + y;
        const half = [w / 2, h / 2, d / 2];
        const r = min(round, ...half);
        const count = 2 * seg + 2;
        const [tc, ts] = [cos(tilt), sin(tilt)];
        const steps = Array.from({ length: count }, (_, i) => (i <= seg ? [-1, -1 + i / seg] : [1, (i - seg - 1) / seg]));
        for (let axis = 0; axis < 3; axis++) {
            const [b1, b2] = [(axis + 1) % 3, (axis + 2) % 3];
            for (const sign of [-1, 1]) {
                if (axis === 1 && sign < 0 && y < 0.35) continue;
                const ids = [];
                for (const [s1, t1] of steps) {
                    for (const [s2, t2] of steps) {
                        const n = [];
                        n[axis] = sign;
                        n[b1] = t1;
                        n[b2] = t2;
                        const l = hypot(...n);
                        const p = [];
                        p[axis] = sign * (half[axis] - r) + (n[axis] / l) * r;
                        p[b1] = s1 * (half[b1] - r) + (t1 / l) * r;
                        p[b2] = s2 * (half[b2] - r) + (t2 / l) * r;
                        // Leaning back about the x axis
                        const up = p[1] + half[1];
                        ids.push(vertex(x + p[0], y + up * tc - p[2] * ts, z + p[2] * tc + up * ts, n[0] / l, (n[1] * tc - n[2] * ts) / l, (n[2] * tc + n[1] * ts) / l));
                    }
                }
                for (let i = 0; i < count - 1; i++) for (let j = 0; j < count - 1; j++)
                    quad(ids[i * count + j], ids[(i + 1) * count + j], ids[(i + 1) * count + j + 1], ids[i * count + j + 1]);
            }
        }
    }

    // Turned on a lathe: profile [[radius, height], …] from below. `smooth` rounds the outline.
    // stretchX makes an oval.
    function lathe(profile, { x = 0, y = 0, z = 0, n = 16, smooth = false, sx = 1, sz = 1 } = {}) {
        now.base = place.y + y + min(...profile.map((p) => p[1]));
        const slopes = profile.slice(1).map(([r, h], i) => {
            const [dr, dh] = [r - profile[i][0], h - profile[i][1]];
            const l = hypot(dr, dh) || 1;
            return [dh / l, -dr / l];
        });
        const ring = ([r, h], [nr, ny]) => Array.from({ length: n + 1 }, (_, i) => {
            const a = (i / n) * 2 * PI;
            const [nx, nz] = [(cos(a) * nr) / sx, (sin(a) * nr) / sz];
            const l = hypot(nx, ny, nz) || 1;
            return vertex(x + cos(a) * r * sx, y + h, z + sin(a) * r * sz, nx / l, ny / l, nz / l);
        });
        const mix = (a, b) => { const v = [a[0] + b[0], a[1] + b[1]]; const l = hypot(...v) || 1; return [v[0] / l, v[1] / l]; };
        slopes.forEach((slope, i) => {
            const low = ring(profile[i], smooth && i ? mix(slope, slopes[i - 1]) : slope);
            const high = ring(profile[i + 1], smooth && i < slopes.length - 1 ? mix(slope, slopes[i + 1]) : slope);
            for (let k = 0; k < n; k++) {
                if (profile[i][0]) triangle(low[k], low[k + 1], high[k + 1]);
                if (profile[i + 1][0]) triangle(low[k], high[k + 1], high[k]);
            }
        });
    }
    // A round rod or disc, closed above.
    const rod = (r, h, options = {}) => lathe([[r, 0], [r, h], [0, h]], { n: 10, ...options });
    // A slender bar between two points.
    function bar(a, b, r, n = 6) {
        now.base = place.y + min(a[1], b[1]);
        const way = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
        const u = new T.Vector3(...(Math.abs(way.y) > 0.9 ? [1, 0, 0] : [0, 1, 0])).cross(way).normalize();
        const v = way.clone().cross(u);
        const rows = [a, b].map((p) => Array.from({ length: n + 1 }, (_, i) => {
            const [c, s] = [cos((i / n) * 2 * PI), sin((i / n) * 2 * PI)];
            const out = [0, 1, 2].map((k) => u.getComponent(k) * c + v.getComponent(k) * s);
            return vertex(p[0] + out[0] * r, p[1] + out[1] * r, p[2] + out[2] * r, ...out);
        }));
        for (let i = 0; i < n; i++) quad(rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]);
    }
    // A flat plate with the outline of an ellipse or a rounded box, corners of radius r.
    function plate(w, h, d, r, { x = 0, y = 0, z = 0, n = 6, bevel = 0.006, under = y > 0.02 } = {}) {
        now.base = place.y + y;
        const line = [];
        const corner = min(r, w / 2, d / 2);
        for (const [sx, sz, from] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]])
            for (let i = 0; i <= n; i++) {
                const a = ((from + (90 * i) / n) * PI) / 180;
                line.push([sx * (w / 2 - corner), sz * (d / 2 - corner), cos(a), sin(a)]);
            }
        const ring = (inset, up, nr, ny) => line.map(([cx, cz, c, s]) => vertex(x + cx + c * (corner - inset), y + up, z + cz + s * (corner - inset), c * nr, ny, s * nr));
        const rows = [ring(0, under ? bevel : 0, 1, 0), ring(0, h - bevel, 1, 0), ring(bevel, h, 0, 1)];
        if (under) rows.unshift(ring(bevel, 0, 0, -1));
        for (let k = 1; k < rows.length; k++) for (let i = 0; i < line.length; i++) {
            const j = (i + 1) % line.length;
            quad(rows[k - 1][i], rows[k - 1][j], rows[k][j], rows[k][i]);
        }
        const caps = under ? [rows[0], rows.at(-1)] : [rows.at(-1)];
        for (const row of caps) for (let i = 2; i < row.length; i++) triangle(row[0], row[i - 1], row[i]);
    }

    // An upright strip along [x, z] points. side 1 faces the left of the path, −1 the right.
    function strip(path, y0, y1, side = 1, { smooth = false } = {}) {
        now.base = place.y + y0;
        const ways = path.slice(1).map(([x, z], i) => {
            const [dx, dz] = [x - path[i][0], z - path[i][1]];
            const l = hypot(dx, dz) || 1;
            return [(dz / l) * side, (-dx / l) * side];
        });
        const bend = (i) => {
            const [a, b] = [ways[max(0, i - 1)], ways[min(ways.length - 1, i)]];
            const l = hypot(a[0] + b[0], a[1] + b[1]) || 1;
            return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
        };
        for (let i = 1; i < path.length; i++) {
            const [n0, n1] = smooth ? [bend(i - 1), bend(i)] : [ways[i - 1], ways[i - 1]];
            const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
            quad(vertex(ax, y0, az, n0[0], 0, n0[1]), vertex(bx, y0, bz, n1[0], 0, n1[1]), vertex(bx, y1, bz, n1[0], 0, n1[1]), vertex(ax, y1, az, n0[0], 0, n0[1]));
        }
    }
    // A level band between two lines with the same number of points.
    function band(one, two, y, up = 1, from = y) {
        now.base = place.y + from;
        for (let i = 1; i < one.length; i++)
            face([[one[i - 1][0], y, one[i - 1][1]], [one[i][0], y, one[i][1]], [two[i][0], y, two[i][1]], [two[i - 1][0], y, two[i - 1][1]]], [0, up, 0]);
    }
    // A level area with any outline.
    function flat(polygon, y, up = 1, from = y) {
        now.base = place.y + from;
        const ids = polygon.map(([x, z]) => vertex(x, y, z, 0, up, 0));
        for (const [a, b, c] of T.ShapeUtils.triangulateShape(polygon.map(([x, z]) => new T.Vector2(x, z)), [])) triangle(ids[a], ids[b], ids[c]);
    }

    function geometry() {
        const out = new T.BufferGeometry();
        out.setAttribute('position', new T.Float32BufferAttribute(position, 3));
        out.setAttribute('normal', new T.BufferAttribute(new Int8Array(normal), 4, true));
        out.setAttribute('homeInfo', new T.BufferAttribute(new Uint8Array(info), 4));
        out.setAttribute('homeBase', new T.Float32BufferAttribute(base, 2));
        out.setIndex(position.length / 3 > 65535 ? new T.Uint32BufferAttribute(index, 1) : new T.Uint16BufferAttribute(index, 1));
        return out;
    }
    return { at, use, part, box, soft, lathe, rod, bar, plate, strip, band, flat, face, geometry, get triangles() { return index.length / 3; } };
}
