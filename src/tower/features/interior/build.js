import { createKit } from './kit.js';
import { furnish } from './furniture.js';
import { along, arc, distance, home, inside, pieces, stretch } from './plan.js';

// Turns the data into two meshes, one of solids and one of panes, with every layout in them. The
// tag of a piece tells which layout it belongs to, its slot is the entry in the list of cutting
// heights: 0 furniture, 1 ceiling, 2 the core, then every wall and every bay of the glass.
export const slots = { item: 0, ceiling: 1, core: 2, first: 3 };
const { atan2, cos, sin, hypot, PI, max, min, floor, ceil } = Math;
const deg = 180 / PI;
// Doors stand open this far.
const ajar = 86;

export function build(tall) {
    const solid = createKit();
    const pane = createKit();
    const cuts = []; // { x, z, nx, nz } for each slot of a wall or bay
    const { wall: thick, coreFace, core, glass, entry } = home;
    const both = (options) => { solid.part(options); pane.part(options); };
    const inFrame = (x, z, turn, fn) => solid.at(x, z, turn, () => pane.at(x, z, turn, fn));
    const slotOf = (x, z, nx, nz, id = null) => { cuts.push({ x, z, nx, nz, id }); return slots.first + cuts.length - 1; };

    /* Ground, ceiling, core */

    function floors(tag, rooms) {
        both({ tag, kind: 'floor', slot: 0 });
        for (const { parts, floor: made } of rooms) {
            solid.use(made === 'tile' ? 'tile' : 'floor');
            for (const part of parts) solid.flat(part, 0);
        }
    }
    // Rooms that all layouts have are drawn once.
    const lists = pieces.slice(1).map(({ plan }) => plan.rooms);
    const shared = lists[0].map(({ id }) => id).filter((id) => lists.every((rooms) => rooms.some((room) => room.id === id)));
    floors(0, lists[0].filter(({ id }) => shared.includes(id)));
    pieces.slice(1).forEach(({ tag, plan }) => floors(tag, plan.rooms.filter(({ id }) => !shared.includes(id))));

    both({ tag: 0, kind: 'ceiling', slot: slots.ceiling });
    solid.use('ceiling');
    solid.flat(home.indoor, tall - 0.015, -1); // clear of the slab above

    // The wall of the core with the door of the home in it.
    both({ tag: 0, kind: 'core', slot: slots.core });
    const half = (entry.width / 2 / coreFace) * deg;
    const faces = [[home.ends[1], entry.angle - half], [entry.angle + half, home.ends[0]]];
    solid.use('wall');
    for (const [a, b] of faces) {
        const front = arc(coreFace, a, b);
        solid.strip(front, 0, tall, 1, { smooth: true });
        solid.band(front, arc(core.radius, a, b), tall, 1, 0);
    }
    const lintel = arc(coreFace, entry.angle - half, entry.angle + half);
    solid.strip(lintel, 2.4, tall, 1, { smooth: true });
    solid.at(cos(entry.angle / deg) * (coreFace - 0.07), sin(entry.angle / deg) * (coreFace - 0.07), 90 - entry.angle, () => {
        const w = entry.width;
        solid.use('stone', 0.9);
        for (const side of [-1, 1]) solid.box(0.06, 2.42, 0.2, { x: side * (w / 2 + 0.01), z: 0.02 });
        solid.box(w + 0.08, 0.06, 0.2, { y: 2.38, z: 0.02 });
        solid.use('joinery', 0.96);
        for (const side of [-1, 1]) solid.box(w / 2 - 0.004, 2.37, 0.05, { x: (side * w) / 4 });
        solid.use('metal');
        for (const side of [-1, 1]) solid.box(0.022, 0.9, 0.05, { x: side * 0.07, y: 0.62, z: 0.05 });
    });

    /* Walls */

    // Ends that meet another wall go on to its far face, those at the glass stop in front of it.
    const reach = (x, z) => (distance(glass, x, z) < 0.35 || hypot(x, z) < coreFace ? 0 : thick / 2 - 0.002);
    function erect({ ax, az, dx, dz, length, openings }, tag) {
        const at = (s) => [ax + dx * s, az + dz * s];
        const slot = slotOf(...at(length / 2), -dz, dx);
        const turn = -atan2(dz, dx) * deg;
        const stand = (a, b, y0, y1) => {
            if (b - a < 0.01) return;
            const [x, z] = at((a + b) / 2);
            solid.at(x, z, turn, () => solid.box(b - a, y1 - y0, thick, { y: y0, bevel: 0 }));
        };
        both({ tag, kind: 'wall', slot });
        let from = -reach(ax, az);
        for (const hole of openings) {
            solid.use('wall');
            stand(from, hole.from, 0, tall);
            stand(hole.from, hole.to, hole.top, tall);
            from = hole.to;
        }
        solid.use('wall');
        stand(from, length + reach(...at(length)), 0, tall);
        for (const hole of openings) {
            const width = hole.to - hole.from;
            const [x, z] = at((hole.from + hole.to) / 2);
            inFrame(x, z, turn, () => {
                if (hole.kind === 'slide') slide(hole, width);
                else frame(hole, width);
                if (hole.kind === 'door') door(hole, width);
                if (hole.kind === 'pocket') pocket(hole, width);
            });
        }
    }
    function frame({ top }, width) {
        solid.use('joinery', 0.94);
        for (const side of [-1, 1]) solid.box(0.022, top, thick + 0.02, { x: side * (width / 2 - 0.011), bevel: 0.002 });
        solid.box(width, 0.022, thick + 0.02, { y: top - 0.022, bevel: 0.002 });
    }
    // The leaf stands open, turned about its hinge at a (the start of the wall) or b.
    function door({ hinge, swing, top }, width) {
        const side = hinge === 'a' ? -1 : 1;
        const leaf = width - 0.052;
        // swing 1 opens to the +z of the wall.
        solid.at(side * (width / 2 - 0.024), swing * (thick / 2 - 0.02), side * swing * ajar, () => {
            solid.use('joinery');
            solid.box(leaf, top - 0.03, 0.04, { x: (-side * leaf) / 2, y: 0.004 });
            solid.use('metal');
            for (const face of [-1, 1]) solid.box(0.12, 0.018, 0.02, { x: -side * (leaf - 0.1), y: 1.02, z: face * 0.045, bevel: 0 });
        });
        // On the plan: the arc of the leaf.
        both({ kind: 'line' });
        solid.use('dark');
        const from = side < 0 ? 0 : 180;
        const line = (r) => Array.from({ length: 13 }, (_, i) => {
            const a = ((from - side * swing * 90 * (i / 12)) / 180) * PI;
            return [side * (width / 2 - 0.024) + cos(a) * r, swing * (thick / 2) + sin(a) * r];
        });
        solid.band(line(leaf + 0.015), line(leaf - 0.015), 0.03, 1, 0);
        both({ kind: 'wall' });
    }
    // The leaf has slid into the wall, its edge shows.
    function pocket({ hinge, top }, width) {
        const side = hinge === 'a' ? -1 : 1;
        solid.use('joinery');
        solid.box(0.07, top - 0.03, 0.04, { x: side * (width / 2 - 0.05), y: 0.004 });
        solid.use('metal');
        solid.box(0.02, 0.16, 0.046, { x: side * (width / 2 - 0.06), y: 0.96, bevel: 0 });
    }
    // Sliding panes under a rail. Those in `open` are pushed behind their neighbours.
    function slide({ panels, open: [a, b], top }, width) {
        const each = width / panels;
        solid.use('frame');
        solid.box(width, 0.05, 0.11, { y: top - 0.05 });
        solid.box(width, 0.006, 0.09, { bevel: 0 });
        for (let i = 0; i < panels; i++) {
            const moved = i >= a && i < b;
            const place = moved ? b + (i - a) : i;
            const x = -width / 2 + each * (place + 0.5);
            const z = moved ? 0.036 : i >= b && i < 2 * b - a ? -0.036 : 0;
            inFrame(x, z, 0, () => {
                solid.use('frame');
                for (const side of [-1, 1]) solid.box(0.03, top - 0.06, 0.034, { x: side * (each / 2 - 0.015), y: 0.006, bevel: 0 });
                for (const y of [0.006, 1.02, top - 0.09]) solid.box(each - 0.06, 0.03, 0.034, { y, bevel: 0 });
                pane.use('mirror');
                pane.face([[-each / 2, 0.02, 0], [each / 2, 0.02, 0], [each / 2, top - 0.06, 0], [-each / 2, top - 0.06, 0]], [0, 0, 1]);
            });
        }
    }
    for (const { tag, walls } of pieces) for (const wall of walls) erect(wall, tag);

    /* The glass line: sill, head, a mullion at every joint and a pane in every bay */

    const { bays, step } = home;
    for (let k = 0; k < bays; k++) {
        const middle = along((k + 0.5) * step);
        both({ tag: 0, kind: 'wall', slot: slotOf(middle.x, middle.z, -middle.dz, middle.dx, 'glass') });
        const line = (off) => stretch(k * step, (k + 1) * step, off);
        const open = home.isOpen(k);
        solid.use('frame');
        for (const [y0, y1, deep] of [[0, open ? 0.012 : 0.07, 0.06], [tall - 0.12, tall, 0.06]]) {
            solid.strip(line(deep), y0, y1, 1);
            solid.strip(line(-deep), y0, y1, -1);
            if (y1 < tall) solid.band(line(-deep), line(deep), y1, 1, y0);
            else solid.band(line(-deep), line(deep), y0, -1);
        }
        const joint = along(k * step);
        solid.at(joint.x, joint.z, 180 - atan2(joint.dz, joint.dx) * deg, () => solid.box(0.056, tall - 0.19, 0.13, { y: 0.07, bevel: 0.004 }));
        pane.use('mirror');
        if (!open) pane.strip(line(0), 0.07, tall - 0.12, 1);
        else {
            // The sliding pane stands behind the next bay.
            const next = home.openBays.find(([a, b]) => k >= a && k < b);
            const place = k < (next[0] + next[1]) / 2 ? next[0] - 1 - (k - next[0]) : next[1] + (next[1] - 1 - k);
            const path = stretch(place * step, (place + 1) * step, 0.1);
            pane.strip(path, 0.05, tall - 0.12, 1);
            solid.use('frame');
            for (const [x, z] of [path[0], path.at(-1)]) solid.at(x, z, 180 - atan2(middle.dz, middle.dx) * deg, () => solid.box(0.04, tall - 0.17, 0.045, { y: 0.05, bevel: 0 }));
        }
    }
    // Columns of the storeys that have them inside the home.
    const pillars = pieces.length;
    for (const { at: [x, z], size: [w, d] } of home.columnList) {
        both({ tag: pillars, kind: 'wall', slot: slotOf(x, z, 0, 0, 'column') });
        solid.use('wall');
        solid.at(x, z, 0, () => solid.box(w, tall, d, { bevel: 0.006 }));
    }

    // Kerbs along the balcony where the building has no face on this side.
    both({ tag: 0, kind: 'item', slot: slots.item });
    solid.use('kerb');
    for (const { height, outline } of home.kerbs) {
        solid.strip([...outline, outline[0]], 0, height, home.sideOf(outline));
        solid.flat(outline, height, 1, 0);
    }

    /* Curtains and furniture */

    for (const { tag, curtains, items } of pieces) {
        both({ tag, kind: 'item', slot: slots.item });
        solid.use('linen', 1.02);
        for (const [a, b] of curtains) {
            const count = ceil((b - a) / 0.03);
            const fold = (n, wide = 0) => Array.from({ length: n + 1 }, (_, i) => {
                const s = a + ((b - a) * i) / n;
                const { x, z, dx, dz } = along(s);
                const off = 0.2 + wide + 0.035 * sin((s - a) * 46);
                return [x + dz * off, z - dx * off];
            });
            const path = fold(count);
            solid.strip(path, 0.02, tall - 0.03, 1, { smooth: true });
            solid.strip(path, 0.02, tall - 0.03, -1, { smooth: true });
            // On the plan: a wavy line. From above nothing is seen of the cloth.
            both({ kind: 'line' });
            solid.band(fold(count, -0.014), fold(count, 0.014), 1.21, 1, 0);
            both({ kind: 'item' });
        }
        for (const item of items) furnish(solid, item, home, pane, tall);
    }

    /* Lights in the ceiling */

    pieces.slice(1).forEach(({ tag, plan }) => {
        for (const room of plan.rooms) {
            const common = shared.includes(room.id);
            if (common && tag > 1) continue;
            both({ tag: common ? 0 : tag, kind: 'ceiling', slot: slots.ceiling });
            solid.use('lamp');
            for (const [x, z] of spots(room)) solid.lathe([[0, tall - 0.019], [0.045, tall - 0.019]], { x, z, n: 10 });
        }
    });

    return { solid: solid.geometry(), pane: pane.geometry(), cuts, pillars, triangles: solid.triangles + pane.triangles };
}

// Downlights stand in rows 1.8 m apart, clear of the walls.
function spots({ parts }) {
    const list = [];
    for (const part of parts) {
        const xs = part.map(([x]) => x);
        const zs = part.map(([, z]) => z);
        const [x0, x1, z0, z1] = [min(...xs), max(...xs), min(...zs), max(...zs)];
        const row = (a, b) => { const n = max(1, floor((b - a) / 1.9)); return Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n); };
        for (const x of row(x0, x1)) for (const z of row(z0, z1)) if (distance(part, x, z, true) > 0.4 && inside(part, x, z)) list.push([x, z]);
    }
    return list;
}
