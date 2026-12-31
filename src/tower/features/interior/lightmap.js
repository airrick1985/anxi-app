import * as T from 'three';
import { lampsOf } from './furniture.js';
import { fill, home } from './plan.js';

// Light in the rooms, worked out on the plan once for every layout and kept in two small textures.
//   light: r daylight through the glass, g daylight from floor and walls, b light of the ceiling
//          coves, a table and floor lamps
//   near:  r shade under and around furniture, g distance to a wall (1 = 1.5 m), b and a the way
//          the daylight comes from
const { min, max, hypot, abs, floor, cos, sin, PI, round } = Math;
const x0 = 6;
const z0 = -13;
export const span = 26;
export const frame = [x0, z0, span];
const cell = 0.125;
const size = span / cell; // 208
const fine = size * 2;
const at = (i) => (i + 0.5) * cell;

export function createLightmap() {
    const make = (n) => {
        const texture = new T.DataTexture(new Uint8Array(n * n * 4), n, n);
        texture.minFilter = texture.magFilter = T.LinearFilter;
        return texture;
    };
    const light = make(size);
    const near = make(fine);
    const made = new Map();
    let from = null;
    let shown = null;

    function get(plan) {
        if (!made.has(plan.id)) made.set(plan.id, measure(plan));
        return made.get(plan.id);
    }
    // k = 1 shows the new layout, less a mixture with the one before.
    function show(plan, k = 1) {
        const next = get(plan);
        if (k === 0) { from = shown ?? next; return; }
        const mix = (texture, a, b) => {
            const { data } = texture.image;
            if (k >= 1 || a === b) data.set(b);
            else for (let i = 0; i < data.length; i++) data[i] = a[i] + (b[i] - a[i]) * k;
            texture.needsUpdate = true;
        };
        mix(light, (from ?? next).light, next.light);
        mix(near, (from ?? next).near, next.near);
        if (k >= 1) shown = next;
    }
    function dispose() {
        light.dispose();
        near.dispose();
        made.clear();
    }
    return { light, near, show, dispose };
}

function measure(plan) {
    const count = size * size;
    const open = new Float32Array(count); // How much light passes a cell
    const outside = new Uint8Array(count).fill(1);
    const level = new Float32Array(count);
    fill(home.indoor, { x0, z0, cell, wide: size, deep: size }, (k) => { outside[k] = 0; });
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const [x, z] = [x0 + at(i), z0 + at(j)];
        const k = j * size + i;
        if (hypot(x, z) < home.coreFace) { outside[k] = 0; continue; }
        open[k] = 1;
        if (outside[k]) continue;
        for (const { area, light } of plan.rooms) if (area.some(([a, b, c, d]) => x >= a && x < c && z >= b && z < d)) level[k] = light;
    }
    const each = (x, z, reach, n, fn) => {
        const step = span / n;
        const [a, b] = [max(0, floor((x - reach - x0) / step)), min(n - 1, floor((x + reach - x0) / step))];
        const [c, d] = [max(0, floor((z - reach - z0) / step)), min(n - 1, floor((z + reach - z0) / step))];
        for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) fn(j * n + i, x0 + (i + 0.5) * step, z0 + (j + 0.5) * step);
    };
    const near = new Float32Array(fine * fine).fill(1.5);
    const shade = new Float32Array(fine * fine);
    for (const { ax, az, dx, dz, length, openings } of plan.walls) {
        const half = home.wall / 2;
        const along = (x, z) => [(x - ax) * dx + (z - az) * dz, abs((z - az) * dx - (x - ax) * dz)];
        const [mx, mz] = [ax + (dx * length) / 2, az + (dz * length) / 2];
        each(mx, mz, length / 2 + 0.2, size, (k, x, z) => {
            const [s, off] = along(x, z);
            // Two cells, so that each side of the wall can have a light of its own
            if (off > cell * 1.001 || s < -half || s > length + half) return;
            const hole = openings.find(({ from, to }) => s > from && s < to);
            open[k] = hole ? (hole.kind === 'slide' ? 0.94 : 0.9) : 0;
        });
        each(mx, mz, length / 2 + 1.6, fine, (k, x, z) => {
            const [s, off] = along(x, z);
            // A door is a gap as far as shade on the floor is concerned.
            let gap = hypot(max(0, off - half), max(0, -s, s - length));
            for (const { from, to } of openings) if (s > from && s < to) gap = max(gap, min(s - from, to - s));
            near[k] = min(near[k], gap);
        });
    }
    for (let j = 0; j < fine; j++) for (let i = 0; i < fine; i++) {
        const [x, z] = [x0 + (i + 0.5) * cell / 2, z0 + (j + 0.5) * cell / 2];
        const k = j * fine + i;
        near[k] = min(near[k], abs(hypot(x, z) - home.coreFace));
    }
    // Under furniture it is dark, beside it a little.
    for (const { x, z, w, d, h, turn, open: legs, flat } of plan.solids) {
        if (flat || h < 0.05) continue;
        const [c, s] = [cos((turn * PI) / 180), sin((turn * PI) / 180)];
        const wide = min(0.5, 0.12 + h * 0.3);
        const deep = legs ? 0.42 : 0.85;
        each(x, z, hypot(w, d) / 2 + wide, fine, (k, px, pz) => {
            const [u, v] = [abs((px - x) * c - (pz - z) * s) - w / 2, abs((px - x) * s + (pz - z) * c) - d / 2];
            const gap = hypot(max(0, u), max(0, v));
            const t = gap ? max(0, 1 - gap / wide) : 1;
            const value = deep * (legs && !gap ? 0.75 + 0.25 * (1 - min(1, -max(u, v) / 0.25)) : 1) * t * t * (gap ? 0.62 : 1);
            shade[k] = max(shade[k], value);
        });
    }

    /* Light travelling over the plan in many directions, one row of cells after the other. */

    const ways = Array.from({ length: 40 }, (_, i) => ((i + 0.5) / 40) * 2 * PI);
    const value = new Float32Array(count);
    // source: what a cell adds, take: how much of it per metre. border: what comes in from outside.
    function sweep(source, take, border, loss) {
        const sum = new Float32Array(count);
        const toX = new Float32Array(count);
        const toZ = new Float32Array(count);
        for (const angle of ways) {
            const [dx, dz] = [cos(angle), sin(angle)];
            const flip = abs(dz) > abs(dx);
            const [main, side] = flip ? [dz, dx] : [dx, dz];
            const slope = side / abs(main);
            const way = cell / abs(main);
            const a = 1 - Math.exp(-way * take);
            const keep = Math.exp(-way * loss);
            const forward = main > 0 ? 1 : -1;
            for (let r = 0; r < size; r++) {
                const row = forward > 0 ? r : size - 1 - r;
                for (let q = 0; q < size; q++) {
                    const k = flip ? row * size + q : q * size + row;
                    if (outside[k]) { value[k] = border; continue; }
                    if (!open[k]) { value[k] = 0; continue; }
                    let come = border;
                    if (r) {
                        const back = row - forward;
                        const p = q - slope;
                        const p0 = floor(p);
                        const t = p - p0;
                        const read = (n) => {
                            const m = n < 0 ? 0 : n >= size ? size - 1 : n;
                            return value[flip ? back * size + m : m * size + back];
                        };
                        come = read(p0) * (1 - t) + read(p0 + 1) * t;
                    }
                    const now = (come * keep * (1 - a) + (source ? source[k] * a : 0)) * (open[k] < 1 ? 1 - (1 - open[k]) * 0.5 : 1);
                    value[k] = now;
                    sum[k] += now;
                    toX[k] -= now * dx;
                    toZ[k] -= now * dz;
                }
            }
        }
        for (let k = 0; k < count; k++) sum[k] /= ways.length;
        return { sum, toX, toZ };
    }
    // Cells inside a wall take the light beside them, so that nothing dark shows at its foot.
    function widen(...fields) {
        for (const field of fields) {
            const was = field.slice();
            for (let k = size; k < count - size; k++) {
                if (open[k] || outside[k]) continue;
                let [total, n] = [0, 0];
                for (const list of [[1, -1, size, -size], [size + 1, size - 1, 1 - size, -size - 1]]) {
                    if (!n) for (const step of list) if (open[k + step] && !outside[k + step]) { total += was[k + step]; n++; }
                }
                if (n) field[k] = total / n;
            }
        }
    }
    const day = sweep(null, 0, 1, 0.045);
    const bounce = sweep(day.sum, 0.32, 0.1, 0);
    const cove = sweep(level, 0.9, 0, 0);
    const lamps = new Float32Array(count);
    for (const item of plan.items) for (const [x, z, power] of lampsOf(item)) each(x, z, 4.2, size, (k, px, pz) => {
        if (!open[k]) return;
        const way = hypot(px - x, pz - z);
        if (way > 4.2) return;
        const steps = floor(way / 0.1);
        for (let i = 1; i < steps; i++) {
            const t = i / steps;
            if (!open[floor((z + (pz - z) * t - z0) / cell) * size + floor((x + (px - x) * t - x0) / cell)]) return;
        }
        const fade = 1 - way / 4.2;
        lamps[k] += (power * fade * fade) / (1 + (way / 0.75) ** 2);
    });
    widen(day.sum, bounce.sum, cove.sum, lamps, day.toX, day.toZ);

    // The frames of the windows stand on the edge
    for (let k = 0; k < count; k++) if (outside[k]) { day.sum[k] = 0.92; bounce.sum[k] = 0.35; cove.sum[k] = 0.4; }

    const light = new Uint8Array(count * 4);
    const byte = (v) => max(0, min(255, round(v * 255)));
    for (let k = 0; k < count; k++) {
        light[k * 4] = byte(day.sum[k]);
        light[k * 4 + 1] = byte(bounce.sum[k] * 1.6);
        light[k * 4 + 2] = byte(cove.sum[k] / 1.25);
        light[k * 4 + 3] = byte(lamps[k]);
    }
    const close = new Uint8Array(fine * fine * 4);
    for (let j = 0; j < fine; j++) for (let i = 0; i < fine; i++) {
        const k = j * fine + i;
        const o = (j >> 1) * size + (i >> 1);
        const l = hypot(day.toX[o], day.toZ[o]);
        const clear = l ? min(1, l / (day.sum[o] * ways.length || 1)) / l : 0;
        close[k * 4] = byte(shade[k]);
        close[k * 4 + 1] = byte(near[k] / 1.5);
        close[k * 4 + 2] = byte(0.5 + day.toX[o] * clear * 0.5);
        close[k * 4 + 3] = byte(0.5 + day.toZ[o] * clear * 0.5);
    }
    return { light, near: close };
}
