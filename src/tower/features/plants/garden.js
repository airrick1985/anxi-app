import { layers } from './leaves.js';
import { randomizer } from './random.js';

// How each species is drawn. form: a shape from shapes.js. turn: 1 colours in autumn and drops
// its leaves. bloom: share of the sprays in flower in spring, summer, autumn and winter.
// fresh: how far the green leans to the yellow side. some: share of the plants that flower.
const looks = [
    [/肖楠|柏|杉/, { form: 'conifer' }],
    // Trained in layers in the garden, on the balconies every other one is left to grow round.
    [/羅漢松/, { form: 'pine', fresh: 0.3, other: { form: 'broad', layer: layers.needle } }],
    [/松/, { form: 'pine' }],
    [/櫻|梅|桃/, { form: 'spread', turn: 1, bloom: [1, 0, 0, 0.05] }],
    [/桂|茶/, { form: 'broad', layer: layers.small, fresh: 0.12, bloom: [0.05, 0.04, 0.4, 0.12] }],
    [/欒/, { form: 'airy', turn: 1, fresh: 0.3, bloom: [0, 0, 0.25, 0] }],
    [/楓|櫸|欅|梣|白蠟/, { form: 'airy', turn: 1, fresh: 0.2 }],
    [/樟|榕樹/, { form: 'broad', fresh: 0.25 }],
    [/杜鵑/, { form: 'shrub', bloom: [0.75, 0.05, 0.02, 0.05], some: 0.35 }],
    [/黃金/, { form: 'shrub', fresh: 0.75 }],
    [/鵝掌/, { form: 'shrub', fresh: 0.15, layer: layers.palm }],
];
const byKind = {
    evergreen: { form: 'broad' },
    deciduous: { form: 'airy', turn: 1 },
    flowering: { form: 'spread', bloom: [0.9, 0.05, 0.05, 0.1] },
};
const plain = { turn: 0, bloom: [0, 0, 0, 0], fresh: 0.1 };

function lookOf({ zh = '', kind, form }) {
    const known = looks.find(([name]) => name.test(zh))?.[1] ?? { ...byKind[kind] };
    const look = { ...plain, ...known };
    if (form === 'climber' || form === 'shrub' || form === 'conifer') look.form = form;
    else if (form === 'tree' && look.form === 'shrub') look.form = byKind[kind].form;
    return look;
}

// Where plants stand while plants.json is missing: seven trees and a loose hedge along each
// balcony, and a ring of trees round the building.
function guess(units, meta) {
    const rnd = randomizer(5);
    const species = [
        { id: 0, zh: '羅漢松', kind: 'evergreen', form: 'tree' }, { id: 1, zh: '楓香', kind: 'deciduous', form: 'tree' },
        { id: 2, zh: '桂花', kind: 'flowering', form: 'tree' }, { id: 3, zh: '鵝掌藤', kind: 'evergreen', form: 'shrub' },
        { id: 4, zh: '樟樹', kind: 'evergreen', form: 'tree' },
    ];
    const items = [];
    for (const { n, units: homes = [] } of units.floors) {
        for (const id of homes) {
            const line = units.unit(id).polygon;
            const [cx, cz] = line.reduce(([x, z], p) => [x + p[0] / line.length, z + p[1] / line.length], [0, 0]);
            const rim = line.flatMap((p, i) => {
                const q = line[(i + 1) % line.length];
                const steps = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1])));
                return Array.from({ length: steps }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps]);
            }).filter(([x, z]) => Math.hypot(x, z) > 14.5);
            rim.forEach(([x, z], i) => {
                const tree = i % Math.max(1, Math.floor(rim.length / 7)) === 0;
                const w = units.toWorld([x + (cx - x) * 0.08, z + (cz - z) * 0.08], n, 0.4);
                if (tree) items.push([w.x, w.y, w.z, rnd.between(1.9, 2.35), rnd.between(1.5, 2.2), Math.floor(rnd() * 3), n]);
                else if (rnd() < 0.6) items.push([w.x, w.y, w.z, rnd.between(0.4, 0.8), rnd.between(0.6, 1), 3, n]);
            });
        }
    }
    for (let i = 0; i < 90; i++) {
        const a = i * 2.4;
        const r = 40 + (i / 90) * 14;
        const h = rnd.between(5, 10);
        items.push([Math.cos(a) * r, meta.ground ?? 0, Math.sin(a) * r, h, h * 0.6, i % 3 ? 4 : 1, 0]);
    }
    return { species, items };
}

function inside(polygon, x, z) {
    let hit = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [[ax, az], [bx, bz]] = [polygon[i], polygon[j]];
        if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
    }
    return hit;
}

// Everything that grows, four numbers a plant in each list, and the kinds of plant that look
// different: { kinds: [{ form, layer, turn, bloom, width }], plants, creepers }.
export function layOut(data, app) {
    const { units, meta } = app;
    const { species, items } = data ?? guess(units, meta);
    const bySpecies = new Map(species.map((s) => [s.id, lookOf(s)]));
    const rnd = randomizer(11);
    const list = [];
    // Bushes that would grow through the garden wall are left out.
    const plot = meta.siteOutline;
    const inPlot = ([x, , z, , w]) => !plot || [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => inside(plot, x + a * (w / 2 + 0.4), z + b * (w / 2 + 0.4)));
    for (const item of items) {
        let look = bySpecies.get(item[5]);
        if (!look || (item[6] === 0 && look.form === 'shrub' && !inPlot(item))) continue;
        if (look.other && item[6] > 1 && rnd() < 0.55) look = { ...look, ...look.other };
        // Bushes without flowers this year are drawn as plain ones.
        const flowers = !look.some || rnd() < look.some;
        list.push([item, flowers ? look : { ...look, bloom: plain.bloom }]);
    }
    const around = Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)]);

    // Room up to the slab above, and the level direction in which the balcony is open.
    function site([x, y, z, h, , , n]) {
        const above = units.floor(n + 1);
        if (!above?.units?.length || !units.unitAt(x, z, n + 1)) return { room: 1e3, dx: 0, dz: 0 };
        let dx = 0;
        let dz = 0;
        for (const [a, b] of around) {
            if (units.unitAt(x + a * 2.6, z + b * 2.6, n + 1)) continue;
            dx += a;
            dz += b;
        }
        const length = Math.hypot(dx, dz) || 1;
        return { room: Math.max(h, above.y - units.slab - y - 0.05), dx: dx / length, dz: dz / length };
    }
    // The strips at the wing ends slope with the twist from one floor to the next.
    function slope(x, z, h, n) {
        const [here, above] = [units.floor(n), units.floor(n + 1)];
        if (!here || !above?.units?.length) return [0, 0];
        const a = ((above.twist - here.twist) * Math.PI) / 180;
        const part = h / here.h;
        return [(x * Math.cos(a) + z * Math.sin(a) - x) * part, (-x * Math.sin(a) + z * Math.cos(a) - z) * part];
    }

    const names = new Map();
    const kinds = [];
    function kindOf({ form, layer = -1, turn, bloom }, w, h) {
        const name = [form, layer, turn, bloom].join();
        if (!names.has(name)) {
            names.set(name, kinds.length);
            kinds.push({ form, layer, turn, bloom, width: 0, count: 0 });
        }
        const kind = kinds[names.get(name)];
        kind.count++;
        kind.width += (w / h - kind.width) / kind.count;
        return names.get(name);
    }
    function pack(chosen) {
        const count = chosen.length;
        const [at, size, lean, bloom, looks4] = Array.from({ length: 5 }, () => new Float32Array(count * 4));
        const kind = new Float32Array(count);
        chosen.forEach(([item, look], i) => {
            const { form } = look;
            const [x, y, z, , , , n] = item;
            const h = item[3] * (form === 'shrub' ? 1.25 : 1);
            const w = item[4] * (form === 'shrub' ? 1.22 : 1);
            const tree = form !== 'shrub' && form !== 'climber';
            const { room, dx, dz } = tree && n > 0 ? site(item) : { room: 1e3, dx: 0, dz: 0 };
            const [sx, sz] = form === 'climber' ? slope(x, z, h, n) : [dx * h * 0.16, dz * h * 0.16];
            if (form !== 'climber') kind[i] = kindOf(look, w, Math.min(h, room));
            at.set([x, y, z, form === 'climber' ? Math.atan2(x, z) : 0], i * 4);
            // Floor row in the uniform table, 0 is the garden.
            size.set([h, w, room, n > 0 ? units.indexOfFloor.get(n) + 1 : 0], i * 4);
            lean.set([sx, sz, rnd(), rnd() * 2 - 1], i * 4);
            bloom.set(look.bloom, i * 4);
            const lit = tree ? (n > 0 ? (rnd() < 0.7 ? 0.6 : 0.3) : rnd() < 0.5 ? 1 : 0.34) : rnd() < 0.4 ? 0.5 : 0.26;
            looks4.set([look.turn, lit, look.fresh, look.layer ?? -1], i * 4);
        });
        return { count, kind, plantAt: at, plantSize: size, plantLean: lean, plantBloom: bloom, plantLook: looks4 };
    }
    const creeps = ([, look]) => look.form === 'climber';
    return { kinds, plants: pack(list.filter((one) => !creeps(one))), creepers: pack(list.filter(creeps)) };
}
