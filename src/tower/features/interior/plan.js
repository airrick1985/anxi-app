import shell from '../../taozhu/interior/shell.json';
import layouts from '../../taozhu/interior/layouts.json';
import { footprints } from './furniture.js';

// The home as data: the shell that the building gives, one of the layouts in it, and what can be
// worked out from the two. Everything is in the frame of unit A: [x, z] in metres on the floor
// before it is turned, x away from the core.
const ping = 0.3025; // per square metre
const { hypot, cos, sin, min, max, PI } = Math;
const rad = PI / 180;

export const variants = layouts.variants.map(({ id, name }) => ({ id, name }));

export function inside(polygon, x, z) {
    let hit = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, zi] = polygon[i];
        const [xj, zj] = polygon[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
}
// Marks the cells of a grid whose middle lies in a polygon: row by row, much faster than asking
// for every cell. The grid starts at x0, z0 and has square cells.
export function fill(polygon, { x0, z0, cell, wide, deep }, mark) {
    for (let j = 0; j < deep; j++) {
        const z = z0 + (j + 0.5) * cell;
        const cuts = [];
        for (let i = 0, k = polygon.length - 1; i < polygon.length; k = i++) {
            const [xi, zi] = polygon[i];
            const [xk, zk] = polygon[k];
            if (zi > z !== zk > z) cuts.push(((xk - xi) * (z - zi)) / (zk - zi) + xi);
        }
        cuts.sort((a, b) => a - b);
        for (let n = 0; n < cuts.length; n += 2)
            for (let i = max(0, Math.ceil((cuts[n] - x0) / cell - 0.5)); i < wide && x0 + (i + 0.5) * cell < cuts[n + 1]; i++) mark(j * wide + i);
    }
}
export function distance(path, x, z, closed = false) {
    let best = Infinity;
    for (let i = closed ? 0 : 1, j = closed ? path.length - 1 : 0; i < path.length; j = i++) {
        const [ax, az] = path[j];
        const dx = path[i][0] - ax;
        const dz = path[i][1] - az;
        const t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = min(best, hypot(x - ax - t * dx, z - az - t * dz));
    }
    return best;
}
const areaOf = (polygon) => Math.abs(polygon.reduce((sum, [x, z], i) => {
    const [u, v] = polygon[(i + 1) % polygon.length];
    return sum + (x * v - u * z) / 2;
}, 0));
// The part of a polygon inside [x0, z0, x1, z1].
function clip(polygon, [x0, z0, x1, z1]) {
    let points = polygon;
    for (const [axis, limit, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
        const next = [];
        points.forEach((b, i) => {
            const a = points.at(i - 1);
            const [da, db] = [(a[axis] - limit) * sign, (b[axis] - limit) * sign];
            if (da >= 0 !== db >= 0) {
                const t = da / (da - db);
                next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
            }
            if (db >= 0) next.push(b);
        });
        points = next;
    }
    return points.filter(([x, z], i) => hypot(x - points.at(i - 1)[0], z - points.at(i - 1)[1]) > 1e-4);
}
export const arc = (radius, from, to, step = 4) => {
    const count = max(1, Math.ceil(Math.abs(to - from) / step));
    return Array.from({ length: count + 1 }, (_, i) => {
        const a = (from + ((to - from) * i) / count) * rad;
        return [radius * cos(a), radius * sin(a)];
    });
};

/* The shell */

const { glass, bay, core, columns, terrace } = shell;
const reach = [0];
for (let i = 1; i < glass.length; i++) reach.push(reach[i - 1] + hypot(glass[i][0] - glass[i - 1][0], glass[i][1] - glass[i - 1][1]));
const long = reach.at(-1);
const bays = Math.round(long / bay);
// A place on the glass line, metres from its start: { x, z, dx, dz }, with the way it runs there.
export function along(s) {
    const at = max(0, min(long, s));
    let i = 1;
    while (i < reach.length - 1 && reach[i] < at) i++;
    const [[ax, az], [bx, bz]] = [glass[i - 1], glass[i]];
    const l = reach[i] - reach[i - 1];
    const t = (at - reach[i - 1]) / l;
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / l, dz: (bz - az) / l };
}
// The glass line between two places, `off` metres to the inside.
export function stretch(from, to, off = 0) {
    const places = [from, ...reach.filter((s) => s > from + 1e-3 && s < to - 1e-3), to];
    return places.map((s) => {
        const [a, b] = [along(s - 0.01), along(s + 0.01)];
        const [dx, dz] = [a.dx + b.dx, a.dz + b.dz];
        const l = hypot(dx, dz);
        const { x, z } = along(s);
        // The line runs from +z round the outer end to −z, the rooms are on its right.
        return [x + (dz / l) * off, z - (dx / l) * off];
    });
}
const ends = [glass[0], glass.at(-1)].map(([x, z]) => Math.atan2(z, x) / rad);
const indoor = [...glass, ...arc(core.radius, ends[1], ends[0], 3).slice(1, -1)];

export const home = {
    ...shell, along, indoor, long, bays, step: long / bays, ends,
    wall: layouts.wall.thickness,
    coreFace: core.radius + 0.2,
    entry: layouts.entry,
    openBays: layouts.terraceDoors,
    start: layouts.start,
    dimensions: layouts.dimensions,
    columnList: columns.at.map((at) => ({ at, size: columns.size })),
    columnsOn: (floor) => (columns.floors === 'even' ? floor % 2 === 0 : columns.floors === 'all'),
    // Which side of a closed line is outside, for the faces along it
    sideOf: (points) => (points.reduce((sum, [x, z], i) => { const [p, q] = points[(i + 1) % points.length]; return sum + x * q - p * z; }, 0) > 0 ? 1 : -1),
    isOpen: (k) => layouts.terraceDoors.some(([a, b]) => k >= a && k < b),
};

/* One layout */

// Area of the whole home in ping, as the plan states it: rooms, balcony and the shared rest up to
// the size in the sales data.
export function areas(total) {
    const rooms = Math.round(areaOf(indoor) * ping * 10) / 10;
    const balcony = Math.round(shell.area.terrace * ping * 10) / 10;
    return { rooms, balcony, shared: total ? Math.round((total - rooms - balcony) * 10) / 10 : null, total: total ?? null };
}
function roomsOf(list) {
    const rooms = list.map((room) => {
        const parts = room.area.map((box) => clip(indoor, box)).filter((part) => part.length > 2);
        return { ...room, parts, size: parts.reduce((sum, part) => sum + areaOf(part), 0) };
    });
    // Tenths that add up to the area of the home: the largest remainders are rounded up.
    const tenths = rooms.map(({ size }) => size * ping * 10);
    const whole = tenths.map(Math.floor);
    let rest = Math.round(areaOf(indoor) * ping * 10) - whole.reduce((a, b) => a + b, 0);
    for (const i of tenths.map((_, k) => k).sort((a, b) => tenths[b] % 1 - (tenths[a] % 1))) if (rest-- > 0) whole[i]++;
    return rooms.map((room, i) => ({ ...room, ping: whole[i] / 10 }));
}
// Walls as { ax, az, dx, dz, length, openings: [{ from, to, top, … }] } in metres along the wall.
function wallOf({ from, to, openings = [] }) {
    const length = hypot(to[0] - from[0], to[1] - from[1]);
    return {
        ax: from[0], az: from[1], dx: (to[0] - from[0]) / length, dz: (to[1] - from[1]) / length, length,
        openings: openings.map(({ at, width, kind = 'door', top = layouts.wall.door, hinge = 'a', swing = 1, ...rest }) =>
            ({ from: at, to: at + width, kind, top, hinge, swing, ...rest })),
    };
}
const made = new Map();
export function layout(id) {
    if (made.has(id)) return made.get(id);
    const variant = layouts.variants.find((one) => one.id === id) ?? layouts.variants[0];
    const both = (key) => [...(layouts.common[key] ?? []).map((one) => [one, 0]), ...(variant[key] ?? []).map((one) => [one, layouts.variants.indexOf(variant) + 1])];
    const plan = {
        id: variant.id,
        name: variant.name,
        rooms: roomsOf(both('rooms').map(([room]) => room)),
        walls: both('walls').map(([wall]) => wallOf(wall)),
        items: both('items').map(([item]) => item),
    };
    plan.solids = plan.items.flatMap((item) => footprints(item, home));
    made.set(variant.id, plan);
    return plan;
}
// Everything to build, each piece once: { tag, walls, items, curtains, rooms }, tag 0 is common to
// all layouts, 1 the first of the variants and so on.
export const pieces = [layouts.common, ...layouts.variants].map(({ walls = [], items = [], curtains = [] }, tag) => ({
    tag, walls: walls.map(wallOf), items, curtains, plan: tag ? layout(layouts.variants[tag - 1].id) : null,
}));
