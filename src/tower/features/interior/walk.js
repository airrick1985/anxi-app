import { distance, fill, home, inside } from './plan.js';

// Where a visitor can go: a grid over the home and its balcony that holds the way to the nearest
// obstacle. Walls, glass, columns and furniture stop, open doors do not.
const { abs, cos, sin, floor, hypot, max, min, PI, sqrt } = Math;
const x0 = 6;
const z0 = -14;
const cell = 0.1;
const wide = 300;
const deep = 280;
export const body = 0.27; // Half the width of a visitor
const rail = 0.42; // and how far to stay from the balustrade
const root2 = Math.SQRT2;

export function createWalk(plan, floorNumber, terrace = home.terrace) {
    const count = wide * deep;
    const solid = new Uint8Array(count);
    const X = (i) => x0 + (i + 0.5) * cell;
    const Z = (j) => z0 + (j + 0.5) * cell;
    const cellAt = (x, z) => {
        const i = floor((x - x0) / cell);
        const j = floor((z - z0) / cell);
        return i < 0 || j < 0 || i >= wide || j >= deep ? -1 : j * wide + i;
    };
    // The floor of the home and of its balcony
    const grid = { x0, z0, cell, wide, deep };
    solid.fill(1);
    fill(home.indoor, grid, (k) => { solid[k] = 0; });
    for (const { outline, holes = [] } of terrace) {
        const pits = new Uint8Array(count);
        for (const hole of holes) fill(hole, grid, (k) => { pits[k] = 1; });
        fill(outline, grid, (k) => { if (!pits[k]) solid[k] = 0; });
    }
    for (let j = 0; j < deep; j++) for (let i = 0; i < 70; i++) if (hypot(X(i), Z(j)) < home.coreFace) solid[j * wide + i] = 1;
    // Everything that stands, as a box with a middle, half sizes and a turn. reach: a little more.
    function block(x, z, w, d, turn, value = 1) {
        const [c, s] = [cos((turn * PI) / 180), sin((turn * PI) / 180)];
        const r = hypot(w, d) / 2 + cell;
        for (let j = max(0, floor((z - r - z0) / cell)); j <= min(deep - 1, floor((z + r - z0) / cell)); j++)
            for (let i = max(0, floor((x - r - x0) / cell)); i <= min(wide - 1, floor((x + r - x0) / cell)); i++) {
                const [dx, dz] = [X(i) - x, Z(j) - z];
                if (abs(dx * c - dz * s) <= w / 2 + 0.03 && abs(dx * s + dz * c) <= d / 2 + 0.03) solid[j * wide + i] = value;
            }
    }
    const line = ([ax, az], [bx, bz], thick, value) => block((ax + bx) / 2, (az + bz) / 2, hypot(bx - ax, bz - az), thick, (-Math.atan2(bz - az, bx - ax) * 180) / PI, value);
    for (const { ax, az, dx, dz, length, openings } of plan.walls) {
        const at = (s) => [ax + dx * s, az + dz * s];
        let from = 0;
        for (const hole of [...openings, null]) {
            const to = hole ? hole.from : length;
            if (to - from > 0.01) line(at(from), at(to), home.wall);
            if (!hole) break;
            from = hole.to;
            // Closed panes of a sliding wall
            if (hole.kind !== 'slide') continue;
            const each = (hole.to - hole.from) / hole.panels;
            const [a, b] = [hole.from + each * hole.open[0], hole.from + each * hole.open[1]];
            if (a > hole.from) line(at(hole.from), at(a), 0.1);
            if (b < hole.to) line(at(b), at(hole.to), 0.1);
        }
    }
    const { glass, bays, step } = home;
    const point = (s) => home.along(s);
    for (let k = 0; k < bays; k++) {
        if (home.isOpen(k)) continue;
        const list = [k * step, (k + 0.5) * step, (k + 1) * step].map((s) => { const { x, z } = point(s); return [x, z]; });
        line(list[0], list[1], 0.16);
        line(list[1], list[2], 0.16);
    }
    for (const { x, z, w, d, turn, flat } of plan.solids) if (!flat) block(x, z, w, d, turn);
    if (home.columnsOn(floorNumber)) for (const { at: [x, z], size: [w, d] } of home.columnList) block(x, z, w, d, 0);

    // Metres to the nearest obstacle, by passing over the grid from both corners.
    const room = new Float32Array(count);
    for (let k = 0; k < count; k++) room[k] = solid[k] ? 0 : 1e3;
    const relax = (k, n, way) => { if (room[n] + way < room[k]) room[k] = room[n] + way; };
    for (let j = 1; j < deep - 1; j++) for (let i = 1; i < wide - 1; i++) {
        const k = j * wide + i;
        relax(k, k - 1, cell); relax(k, k - wide, cell); relax(k, k - wide - 1, cell * root2); relax(k, k - wide + 1, cell * root2);
    }
    for (let j = deep - 2; j > 0; j--) for (let i = wide - 2; i > 0; i--) {
        const k = j * wide + i;
        relax(k, k + 1, cell); relax(k, k + wide, cell); relax(k, k + wide + 1, cell * root2); relax(k, k + wide - 1, cell * root2);
    }
    for (let k = 0; k < count; k++) room[k] = max(0, room[k] - cell / 2);
    // Smooth reading between the cells
    function clearance(x, z) {
        const u = (x - x0) / cell - 0.5;
        const v = (z - z0) / cell - 0.5;
        const i = floor(u);
        const j = floor(v);
        if (i < 0 || j < 0 || i >= wide - 1 || j >= deep - 1) return 0;
        const [s, t] = [u - i, v - j];
        const k = j * wide + i;
        return (room[k] * (1 - s) + room[k + 1] * s) * (1 - t) + (room[k + wide] * (1 - s) + room[k + wide + 1] * s) * t;
    }
    const need = (x, z) => (x > 6.4 && !inside(home.indoor, x, z) && distance(glass, x, z) > 0.6 ? rail : body);

    // Moves a place by a step and lets it slide along what is in the way.
    function move(place, dx, dz) {
        const steps = max(1, Math.ceil(hypot(dx, dz) / 0.05));
        for (let n = 0; n < steps; n++) {
            let x = place.x + dx / steps;
            let z = place.z + dz / steps;
            for (let turn = 0; turn < 3; turn++) {
                const gap = need(x, z) - clearance(x, z);
                if (gap <= 0) break;
                const gx = clearance(x + 0.05, z) - clearance(x - 0.05, z);
                const gz = clearance(x, z + 0.05) - clearance(x, z - 0.05);
                const l = hypot(gx, gz);
                if (l < 1e-5) break;
                x += (gx / l) * (gap + 1e-3);
                z += (gz / l) * (gap + 1e-3);
            }
            if (clearance(x, z) < body - 0.03) return false;
            place.x = x;
            place.z = z;
        }
        return true;
    }

    /* The way to a place */

    const free = (k) => room[k] >= body + 0.02;
    // Only what can be reached on foot from the start counts.
    const zone = new Uint8Array(count);
    {
        const first = near(...home.start.at, (k) => free(k));
        const queue = [first];
        zone[first] = 1;
        while (queue.length) {
            const k = queue.pop();
            for (const n of [k - 1, k + 1, k - wide, k + wide]) if (!zone[n] && free(n)) { zone[n] = 1; queue.push(n); }
        }
    }
    // The nearest cell that suits, in growing rings.
    function near(x, z, suits = (k) => zone[k], reach = 45) {
        const i = floor((x - x0) / cell);
        const j = floor((z - z0) / cell);
        let best = -1;
        let least = Infinity;
        for (let r = 0; r < reach && r * cell < least; r++) for (let a = -r; a <= r; a++) for (const [u, v] of [[a, -r], [a, r], [-r, a], [r, a]]) {
            const [p, q] = [i + u, j + v];
            if (p < 1 || q < 1 || p >= wide - 1 || q >= deep - 1 || !suits(q * wide + p)) continue;
            const way = hypot(X(p) - x, Z(q) - z);
            if (way < least) { least = way; best = q * wide + p; }
        }
        return best;
    }
    const placeOf = (k) => ({ x: X(k % wide), z: Z(floor(k / wide)) });
    // The place itself when it is free, else the closest one that can be reached, or null.
    function closest(x, z, reach) {
        const k = cellAt(x, z);
        if (k >= 0 && zone[k] && clearance(x, z) >= body) return { x, z };
        const found = near(x, z, undefined, reach);
        return found < 0 ? null : placeOf(found);
    }
    // Is the straight way clear?
    function clear(a, b) {
        const way = hypot(b.x - a.x, b.z - a.z);
        const steps = Math.ceil(way / 0.06);
        for (let i = 1; i < steps; i++) if (clearance(a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps) < body + 0.01) return false;
        return true;
    }
    const cost = new Float32Array(count);
    const back = new Int32Array(count);
    const done = new Uint32Array(count);
    let pass = 0;
    const steps = [1, -1, wide, -wide, wide + 1, wide - 1, 1 - wide, -wide - 1];
    // A heap of cells, the cheapest on top
    const heapCost = new Float32Array(count * 2);
    const heapCell = new Int32Array(count * 2);
    let heaped = 0;
    function push(value, k) {
        let n = heaped++;
        while (n) {
            const up = (n - 1) >> 1;
            if (heapCost[up] <= value) break;
            heapCost[n] = heapCost[up];
            heapCell[n] = heapCell[up];
            n = up;
        }
        heapCost[n] = value;
        heapCell[n] = k;
    }
    function pop() {
        const top = heapCell[0];
        const value = heapCost[--heaped];
        const k = heapCell[heaped];
        let n = 0;
        for (;;) {
            let m = 2 * n + 1;
            if (m >= heaped) break;
            if (m + 1 < heaped && heapCost[m + 1] < heapCost[m]) m++;
            if (heapCost[m] >= value) break;
            heapCost[n] = heapCost[m];
            heapCell[n] = heapCell[m];
            n = m;
        }
        heapCost[n] = value;
        heapCell[n] = k;
        return top;
    }
    // Points to pass on the way from a to b, or null.
    function route(a, b) {
        const goal = closest(b.x, b.z);
        const start = near(a.x, a.z);
        if (!goal || start < 0) return null;
        if (clear(a, goal)) return [{ x: a.x, z: a.z }, goal];
        const end = near(goal.x, goal.z);
        const [ei, ej] = [end % wide, floor(end / wide)];
        cost.fill(Infinity);
        pass++;
        cost[start] = 0;
        back[start] = -1;
        heaped = 0;
        push(0, start);
        while (heaped) {
            const k = pop();
            if (k === end) break;
            if (done[k] === pass) continue;
            done[k] = pass;
            for (let d = 0; d < 8; d++) {
                const n = k + steps[d];
                if (!zone[n] || done[n] === pass) continue;
                // The middle of a room is better than the foot of a wall.
                const next = cost[k] + (d < 4 ? 1 : root2) * (1 + max(0, 0.75 - room[n]) * 1.6);
                if (next >= cost[n]) continue;
                cost[n] = next;
                back[n] = k;
                push(next + sqrt(((n % wide) - ei) ** 2 + (((n / wide) | 0) - ej) ** 2), n);
            }
        }
        if (cost[end] === Infinity) return null;
        const list = [];
        for (let k = end; k >= 0; k = back[k]) list.push(placeOf(k));
        list.reverse();
        list[0] = { x: a.x, z: a.z };
        list[list.length - 1] = goal;
        // Leave out the points that a straight step passes, but not over more than a room.
        const path = [list[0]];
        for (let i = 0; i < list.length - 1; ) {
            let far = i + 1;
            for (let stride = 8; stride; stride >>= 1) while (far + stride < list.length && far - i < 90 && clear(list[i], list[far + stride])) far += stride;
            path.push(list[far]);
            i = far;
        }
        return path;
    }
    const outdoors = (x, z) => !inside(home.indoor, x, z);
    return { clearance, move, closest, route, clear, outdoors, need, length: (path) => path.slice(1).reduce((sum, p, i) => sum + sqrt((p.x - path[i].x) ** 2 + (p.z - path[i].z) ** 2), 0) };
}
