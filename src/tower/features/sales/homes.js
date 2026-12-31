import { keyOf } from './look.js';

// Every home with its middle and outline in the world, for whatever is drawn on the façade.
export function createHomes({ units, model }) {
    const list = [];
    const byKey = new Map();
    for (const { n, y, h, units: present = [] } of units.floors) {
        for (const unitId of present) {
            if (!units.has(unitId, n)) continue;
            const { x, z } = units.center(unitId, n);
            const outline = Float32Array.from(units.outline(unitId, n).flatMap((p) => [p.x, p.z]));
            const home = { key: keyOf(unitId, n), unitId, floor: n, x, z, bottom: y - units.slab, height: h, outline };
            list.push(home);
            byKey.set(home.key, home);
        }
    }
    // Metres from the middle of a home to its outer edge in the level direction [dx, dz].
    function reach({ x, z, outline }, dx, dz) {
        let far = 0;
        for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
            const ax = outline[j] - x;
            const az = outline[j + 1] - z;
            const ex = outline[i] - outline[j];
            const ez = outline[i + 1] - outline[j + 1];
            const cross = dx * ez - dz * ex;
            if (Math.abs(cross) < 1e-6) continue;
            const t = (ax * ez - az * ex) / cross;
            const s = (ax * dz - az * dx) / cross;
            if (s >= 0 && s <= 1 && t > far) far = t;
        }
        return far;
    }
    // The point of the outer edge on the side of `eye`, `gap` metres in front of it. Sets x and z.
    function front(home, eye, gap, out) {
        let dx = eye.x - home.x;
        let dz = eye.z - home.z;
        const far = Math.hypot(dx, dz) || 1;
        dx /= far;
        dz /= far;
        const way = reach(home, dx, dz) + gap;
        out.x = home.x + dx * way;
        out.z = home.z + dz * way;
        return out;
    }
    // The corner that ends the home to the right, as seen by `eye`. Sets x and z.
    function end({ x, z, outline }, eye, out) {
        const [dx, dz] = [eye.x - x, eye.z - z];
        let most = -Infinity;
        for (let i = 0; i < outline.length; i += 2) {
            const [ax, az] = [outline[i] - eye.x, outline[i + 1] - eye.z];
            const side = (ax * dz - az * dx) / Math.max(0.1, -(ax * dx + az * dz));
            if (side <= most) continue;
            most = side;
            out.x = outline[i];
            out.z = outline[i + 1];
        }
        return out;
    }
    const lift = (home) => model.floorState(home.floor)?.lift ?? 0;
    const visible = (home) => model.floorState(home.floor)?.visible !== false;
    return { list, get: (key) => byKey.get(key) ?? null, front, end, lift, visible };
}

// Sizes in the art direction are given for a screen 1280 wide and grow with it.
export const scaleOf = (stage) => Math.min(12, Math.max(4, stage.size.width * 0.003125)) / 4;
