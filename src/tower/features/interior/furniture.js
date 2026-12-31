// Every kind of furniture that layouts.json may name. An item stands with its middle at `at`, its
// front looks to +z before it is turned. `area` tells what stands on the floor, as
// [x, z, width, depth, height] in the frame of the item: for walking, for the shade on the floor
// and for taps. `build` draws it: k is the kit of the solids, glass the kit of the panes, tall the
// clear height of the storey.
const { cos, sin, PI, round, max } = Math;
const rad = PI / 180;
const spread = (n, w) => Array.from({ length: n }, (_, i) => -w / 2 + (w * (i + 0.5)) / n);

const legs = (k, w, d, h, r = 0.012, y = 0) => {
    k.use('metal');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod(r, h, { x: (sx * w) / 2, z: (sz * d) / 2, y, n: 6 });
};
// Doors side by side with a joint of 4 mm, their fronts at z = d / 2.
function fronts(k, w, y0, y1, d, units, { handle = 'side', surface = 'joinery', tone = 1 } = {}) {
    const each = w / units;
    spread(units, w).forEach((x, i) => {
        k.use(surface, tone);
        k.box(each - 0.004, y1 - y0 - 0.004, 0.02, { x, y: y0 + 0.002, z: d / 2 - 0.01, under: true });
        if (!handle) return;
        k.use('metal');
        if (handle === 'top') k.box(each * 0.5, 0.012, 0.022, { x, y: y1 - 0.05, z: d / 2 + 0.011, bevel: 0 });
        else k.box(0.012, 0.36, 0.024, { x: x + (each / 2 - 0.05) * (i % 2 ? -1 : 1), y: max(0.55, (y0 + y1) / 2 - 0.36), z: d / 2 + 0.012, bevel: 0 });
    });
}
// A run of cupboards up to the ceiling.
function cupboards(k, w, d, units, tall, { oven = false } = {}) {
    k.use('dark', 0.9);
    k.box(w, 0.07, d - 0.06, { z: -0.03, bevel: 0 });
    k.use('joinery', 0.62);
    k.box(w, tall - 0.09, d - 0.024, { y: 0.07, z: -0.012, bevel: 0, under: false });
    const top = tall - 0.34;
    fronts(k, w, 0.08, top, d, units);
    fronts(k, w, top, tall - 0.02, d, units, { handle: null });
    if (!oven) return;
    const each = w / units;
    const x = w / 2 - each / 2;
    k.use('dark');
    for (const y of [0.78, 1.4]) k.box(each - 0.03, 0.56, 0.016, { x, y, z: d / 2 + 0.006 });
    k.use('metal');
    for (const y of [1.28, 1.9]) k.box(each - 0.12, 0.014, 0.03, { x, y, z: d / 2 + 0.028, bevel: 0 });
}
function tap(k, x, y, z, { reach = 0.16, height = 0.24 } = {}) {
    k.use('metal');
    k.rod(0.012, height, { x, y, z, n: 8 });
    k.bar([x, y + height - 0.01, z], [x, y + height - 0.01, z + reach], 0.01);
    k.bar([x, y + height - 0.01, z + reach], [x, y + height - 0.05, z + reach], 0.01);
}
// A shade with its light: r wide at the foot, on a stem.
function lamp(k, x, y, z, { stem = 0.2, r = 0.12, h = 0.17, foot = 0.07 } = {}) {
    k.use('metal');
    k.rod(foot, 0.018, { x, y, z, n: 14 });
    k.rod(0.008, stem, { x, y, z, n: 6 });
    k.use('lamp');
    k.lathe([[r, 0], [r * 0.82, h], [0, h]], { x, y: y + stem, z, n: 18 });
    k.lathe([[0, 0.012], [r, 0]], { x, y: y + stem, z, n: 18 });
}
// An upright shell bent round the seat of a chair, from one angle to the other.
function curve(k, r, thick, from, to, y0, y1, n = 14) {
    const line = (radius) => Array.from({ length: n + 1 }, (_, i) => {
        const a = (from + ((to - from) * i) / n) * rad;
        return [cos(a) * radius, sin(a) * radius];
    });
    const [inner, outer, mid1, mid2] = [r - thick, r, r - thick + 0.02, r - 0.02].map(line);
    k.strip(outer, y0, y1 - 0.02, 1, { smooth: true });
    k.strip(inner, y0, y1 - 0.02, -1, { smooth: true });
    k.band(mid1, mid2, y1, 1, y0);
    for (const [a, b, side] of [[inner, mid1, -1], [mid2, outer, 1]]) for (let i = 1; i <= n; i++) {
        const at = ((from + ((to - from) * (i - 0.5)) / n) * rad);
        const [ya, yb] = side < 0 ? [y1 - 0.02, y1] : [y1, y1 - 0.02];
        k.face([[a[i - 1][0], ya, a[i - 1][1]], [a[i][0], ya, a[i][1]], [b[i][0], yb, b[i][1]], [b[i - 1][0], yb, b[i - 1][1]]], [cos(at) * side * 0.7, 0.7, sin(at) * side * 0.7]);
    }
    for (const [i, side] of [[0, -1], [n, 1]]) {
        const a = (from + ((to - from) * i) / n) * rad;
        k.face([[inner[i][0], y0, inner[i][1]], [outer[i][0], y0, outer[i][1]], [outer[i][0], y1 - 0.01, outer[i][1]], [inner[i][0], y1 - 0.01, inner[i][1]]], [-sin(a) * side, 0, cos(a) * side]);
    }
}
function chair(k) {
    legs(k, 0.4, 0.38, 0.42, 0.011);
    k.use('fabric');
    k.soft(0.48, 0.085, 0.48, { y: 0.41, round: 0.035, seg: 1 });
    k.soft(0.46, 0.38, 0.06, { y: 0.52, z: -0.2, round: 0.028, seg: 1, tilt: -0.14 });
}
const seatsOf = ({ w, d, seats = 0, ends }) => [
    ...spread(seats, w * 0.86).flatMap((x) => [[x, d / 2 + 0.24, 180], [x, -d / 2 - 0.24, 0]]),
    ...(ends ? [[w / 2 + 0.26, 0, -90], [-w / 2 - 0.26, 0, 90]] : []),
];
const sheet = (k, w, h, x, y, z, turn = 0, thick = 0.01) => k.at(x, z, turn, () => k.box(w, h, thick, { y, bevel: 0, under: true }));

export const kinds = {
    /* Living */
    sofa: {
        area: ({ w, chaise }) => [[0, 0, w, 0.98, 0.72], ...(chaise ? [[(chaise === 'right' ? 1 : -1) * (w / 2 - 0.52), 0.85, 1.04, 0.8, 0.42]] : [])],
        build(k, { w, chaise }) {
            const arm = 0.2;
            const inner = w - 2 * arm;
            const count = max(1, round(inner / 0.95));
            k.use('fabric', 0.5);
            k.box(w - 0.12, 0.09, 0.84, { bevel: 0 });
            k.use('fabric', 0.97);
            k.soft(w, 0.6, 0.2, { y: 0.09, z: -0.39 });
            for (const side of [-1, 1]) k.soft(arm, 0.47, 0.98, { x: side * (w / 2 - arm / 2), y: 0.09 });
            const long = chaise === 'right' ? count - 1 : chaise ? 0 : -1;
            spread(count, inner).forEach((x, i) => {
                const each = inner / count - 0.006;
                const deep = i === long ? 1.52 : 0.76;
                k.use('fabric', 0.94);
                k.box(each, 0.13, deep - 0.02, { x, y: 0.09, z: -0.29 + deep / 2, bevel: 0.01, top: false });
                k.use('fabric', 1.03);
                k.soft(each, 0.21, deep, { x, y: 0.21, z: -0.28 + deep / 2 });
                k.soft(each, 0.4, 0.2, { x, y: 0.41, z: -0.2, tilt: -0.2 });
            });
            if (w < 2.5) return;
            k.use('linen');
            for (const [x, turn] of [[-inner / 2 + 0.3, 14], [inner / 2 - 0.28, -16]]) k.at(x, 0.02, turn, () => k.soft(0.46, 0.4, 0.13, { y: 0.42, round: 0.06, tilt: -0.32 }));
        },
    },
    armchair: {
        area: () => [[0, 0, 0.8, 0.78, 0.7]],
        build(k) {
            legs(k, 0.46, 0.44, 0.2, 0.012);
            k.use('fabric');
            k.lathe([[0.3, 0.18], [0.385, 0.22], [0.385, 0.32], [0.36, 0.34], [0, 0.34]], { n: 22 });
            k.use('fabric', 1.03);
            k.lathe([[0.3, 0.34], [0.315, 0.37], [0.3, 0.42], [0.24, 0.44], [0, 0.445]], { z: 0.02, n: 22, smooth: true });
            k.use('fabric', 0.97);
            curve(k, 0.4, 0.09, 172, 368, 0.2, 0.7, 18);
        },
    },
    lowtable: {
        area: ({ w, d }) => [[0, 0, w, d, 0.34]],
        build(k, { w, d }) {
            k.use('stone', 0.92);
            k.plate(w * 0.66, 0.27, d * 0.6, d * 0.3, { n: 7 });
            k.use('stone');
            k.plate(w, 0.07, d, d * 0.42, { y: 0.27, n: 9, bevel: 0.01 });
        },
    },
    sidetable: {
        area: () => [[0, 0, 0.44, 0.44, 0.5]],
        lamps: ({ lamp: on }) => (on ? [[0, 0, 0.7]] : []),
        build(k, { lamp: on }) {
            k.use('stone');
            k.rod(0.17, 0.44, { n: 20 });
            k.lathe([[0.22, 0.44], [0.22, 0.475], [0.214, 0.48], [0, 0.48]], { n: 24 });
            if (on) lamp(k, 0, 0.48, 0, { stem: 0.18 });
        },
    },
    rug: {
        flat: true,
        area: ({ w, d }) => [[0, 0, w, d, 0]],
        build(k, { w, d }) {
            k.use('linen', 0.95);
            k.plate(w, 0.014, d, 0.04, { n: 2 });
            k.use('fabric', 0.98);
            k.plate(w - 0.16, 0.016, d - 0.16, 0.03, { n: 2, bevel: 0.002 });
        },
    },
    floorlamp: {
        area: () => [[0, 0, 0.36, 0.36, 1.5]],
        lamps: ({ power = 1 }) => [[0, 0, power]],
        build(k) {
            k.use('metal');
            k.rod(0.16, 0.022, { n: 22 });
            k.rod(0.01, 1.32, { n: 8 });
            k.use('lamp');
            k.lathe([[0.2, 1.22], [0.165, 1.5], [0, 1.5]], { n: 24 });
            k.lathe([[0, 1.235], [0.2, 1.22]], { n: 24 });
        },
    },
    media: {
        area: ({ w }) => [[0, 0, w, 0.42, 0.46]],
        build(k, { w }) {
            k.use('joinery', 0.8);
            k.box(w + 0.5, 2.36, 0.045, { y: 0.1, z: -0.2 });
            k.use('joinery', 0.62);
            k.box(w, 0.3, 0.38, { y: 0.14, z: -0.02 });
            fronts(k, w, 0.14, 0.44, 0.42, 4, { handle: null });
            k.use('stone');
            k.box(w + 0.02, 0.03, 0.43, { y: 0.44 });
            k.use('dark');
            k.box(2.1, 1.18, 0.035, { y: 0.84, z: -0.16, bevel: 0.006 });
        },
    },
    console: {
        area: ({ w }) => [[0, 0, w, 0.34, 0.84]],
        lamps: () => [[0.5, 0, 0.6]],
        build(k, { w }) {
            k.use('stone');
            k.box(w, 0.035, 0.34, { y: 0.8 });
            k.use('joinery');
            for (const side of [-1, 1]) k.box(0.05, 0.8, 0.3, { x: side * (w / 2 - 0.12) });
            k.box(w - 0.3, 0.03, 0.28, { y: 0.2 });
            lamp(k, 0.5, 0.835, 0, { stem: 0.2, r: 0.11 });
        },
    },
    // A slab of stone in a metal edge, on a wall.
    panel: {
        area: () => [],
        build(k, { w, h }) {
            k.use('metal');
            k.box(w + 0.03, h + 0.03, 0.02, { y: 0.29 });
            const n = 3;
            for (const x of spread(n, w)) { k.use('stone', x ? 1 : 0.95); k.box(w / n - 0.006, h, 0.034, { x, y: 0.305 }); }
        },
    },
    shelves: {
        area: ({ w }) => [[0, 0, w, 0.36, 2.5]],
        build(k, { w, units }, home, glass, tall) {
            const high = tall - 0.3;
            k.use('joinery', 0.78);
            k.box(w, high, 0.02, { z: -0.17, bevel: 0 });
            k.use('joinery');
            for (let i = 0; i <= units; i++) k.box(0.03, high, 0.36, { x: -w / 2 + 0.015 + ((w - 0.03) * i) / units });
            for (const y of [0.62, 1.05, 1.48, 1.91, high - 0.03]) k.box(w - 0.03, 0.03, 0.34, { y });
            fronts(k, w - 0.03, 0.06, 0.62, 0.38, units, { handle: null });
            // A few plain volumes, so that the shelves are not bare.
            const each = w / units;
            [[0, 0.65, 0.42, 0.26], [1, 1.08, 0.5, 0.24], [2, 0.65, 0.34, 0.3], [2, 1.51, 0.46, 0.25], [3, 1.08, 0.3, 0.28], [4, 0.65, 0.5, 0.25], [4, 1.51, 0.36, 0.27], [0, 1.51, 0.3, 0.24]].forEach(([i, y, share, h], n) => {
                if (i >= units) return;
                k.use(n % 2 ? 'linen' : 'stone', 0.95);
                k.box(each * share, h, 0.2, { x: -w / 2 + each * (i + (n % 2 ? 0.34 : 0.62)), y, z: -0.02 });
            });
        },
    },

    /* Dining and kitchen */
    table: {
        area: (item) => [[0, 0, item.w, item.d, 0.74, 'open'], ...seatsOf(item).map(([x, z]) => [x, z, 0.46, 0.46, 0.8, 'open'])],
        build(k, item) {
            const { w, d } = item;
            k.use('joinery');
            k.plate(w, 0.045, d, d * 0.46, { y: 0.7, n: 10, bevel: 0.012 });
            for (const side of [-1, 1]) k.plate(0.2, 0.7, d * 0.56, 0.1, { x: side * w * 0.27, n: 6 });
            for (const [x, z, turn] of seatsOf(item)) k.at(x, z, turn, () => chair(k));
        },
    },
    // A ring of light over a table.
    ring: {
        area: () => [],
        lamps: ({ w }) => [[-w / 4, 0, 0.8], [w / 4, 0, 0.8]],
        build(k, { w }, home, glass, tall) {
            const oval = (r) => Array.from({ length: 41 }, (_, i) => [cos((i / 40) * 2 * PI) * (w / 2 - r), sin((i / 40) * 2 * PI) * (0.36 - r)]);
            const [outer, inner] = [oval(0), oval(0.035)];
            k.use('metal');
            k.strip(outer, 1.92, 1.965, 1, { smooth: true });
            k.strip(inner, 1.92, 1.965, -1, { smooth: true });
            k.band(outer, inner, 1.965, 1, 1.92);
            k.use('lamp');
            k.band(outer, inner, 1.92, -1);
            k.use('metal');
            for (const x of [-w * 0.3, w * 0.3]) k.bar([x, 1.95, 0.27], [x, tall, 0], 0.005, 5);
            for (const x of [-w * 0.3, w * 0.3]) k.bar([x, 1.95, -0.27], [x, tall, 0], 0.005, 5);
        },
    },
    island: {
        area: ({ w, d }) => [[0, 0, w, d, 0.92]],
        build(k, { w, d }) {
            const h = 0.92;
            k.use('stone');
            k.box(w, 0.05, d, { y: h - 0.05, bevel: 0.004 });
            for (const side of [-1, 1]) k.box(0.05, h - 0.051, d, { x: side * (w / 2 - 0.025), top: false });
            k.use('dark', 0.9);
            k.box(w - 0.1, 0.08, d - 0.3, { z: -0.05, bevel: 0 });
            k.use('joinery', 0.66);
            k.box(w - 0.1, h - 0.13, d - 0.34, { y: 0.08, z: -0.05, bevel: 0 });
            k.at(0, -0.05, 180, () => fronts(k, w - 0.1, 0.09, h - 0.06, d - 0.3, 5, { handle: 'top' }));
            k.at(0, -0.05, 0, () => fronts(k, w - 0.1, 0.09, h - 0.06, d - 0.3, 4, { handle: null }));
            k.use('dark');
            k.box(0.78, 0.006, 0.42, { x: w * 0.22, y: h - 0.002, z: -0.16, bevel: 0 });
            tap(k, w * 0.22, h, -0.42, { reach: 0.2, height: 0.34 });
        },
    },
    stool: {
        area: () => [[0, 0, 0.4, 0.4, 0.7, 'open']],
        build(k) {
            k.use('metal');
            for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.bar([x * 0.19, 0, z * 0.19], [x * 0.13, 0.62, z * 0.13], 0.011);
            for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) k.bar([a[0] * 0.17, 0.22, a[1] * 0.17], [b[0] * 0.17, 0.22, b[1] * 0.17], 0.008, 5);
            k.use('fabric');
            k.lathe([[0.17, 0.6], [0.2, 0.62], [0.205, 0.66], [0.18, 0.69], [0, 0.7]], { n: 20, smooth: true });
        },
    },
    tall: {
        area: ({ w }) => [[0, 0, w, 0.66, 2.7]],
        build: (k, { w, units, oven }, home, glass, tall) => cupboards(k, w, 0.66, units, tall, { oven }),
    },
    counter: {
        area: ({ w }) => [[0, 0, w, 0.64, 0.9]],
        build(k, { w, units, hob, sink, upper, washers }) {
            k.use('dark', 0.9);
            k.box(w, 0.09, 0.56, { z: -0.04, bevel: 0 });
            k.use('joinery', 0.62);
            k.box(w, 0.77, 0.6, { y: 0.09, z: -0.02, bevel: 0 });
            const share = washers ? w * 0.52 : 0;
            k.at(share / 2, 0, 0, () => fronts(k, w - share, 0.09, 0.86, 0.62, units, { handle: 'top' }));
            if (washers) {
                for (const x of [-w / 2 + share * 0.25, -w / 2 + share * 0.75]) {
                    k.use('porcelain');
                    k.box(share / 2 - 0.02, 0.76, 0.03, { x, y: 0.09, z: 0.3 });
                    k.use('dark');
                    k.at(x, 0.316, 0, () => { for (let i = 0; i < 20; i++) { const [a, b] = [(i / 20) * 2 * PI, ((i + 1) / 20) * 2 * PI]; k.face([[0, 0.45, 0.002], [cos(a) * 0.2, 0.45 + sin(a) * 0.2, 0.002], [cos(b) * 0.2, 0.45 + sin(b) * 0.2, 0.002]], [0, 0, 1]); } });
                }
            }
            k.use('stone');
            k.box(w + 0.01, 0.04, 0.64, { y: 0.86, bevel: 0.004 });
            k.box(w, 0.53, 0.012, { y: 0.9, z: -0.314, bevel: 0 });
            k.use('dark');
            if (hob) k.box(0.86, 0.008, 0.48, { x: -w * 0.2, y: 0.9, z: 0.02 });
            if (sink) { k.box(0.72, 0.005, 0.4, { x: sink, y: 0.899, z: 0.02, bevel: 0 }); tap(k, sink, 0.9, -0.24); }
            if (!upper) return;
            k.use('joinery', 0.62);
            k.box(w, 0.9, 0.33, { y: 1.45, z: -0.155, bevel: 0 });
            k.at(0, -0.15, 0, () => fronts(k, w, 1.45, 2.35, 0.36, washers ? 4 : units, { handle: null }));
            k.use('lamp');
            k.box(w - 0.1, 0.01, 0.03, { y: 1.438, z: -0.02, bevel: 0 });
        },
    },

    /* Sleeping */
    bed: {
        area: ({ w }) => [[0, 0, w, 2.14, 0.62], [-w / 2 - 0.31, -0.84, 0.48, 0.42, 0.5], [w / 2 + 0.31, -0.84, 0.48, 0.42, 0.5]],
        lamps: ({ w }) => [[-w / 2 - 0.31, -0.84, 0.6], [w / 2 + 0.31, -0.84, 0.6]],
        build(k, { w }) {
            const count = 4;
            for (const x of spread(count, w + 1.2)) { k.use('fabric', 0.95); k.soft((w + 1.2) / count - 0.006, 1.02, 0.08, { x, y: 0.05, z: -1.03, round: 0.03, seg: 1 }); }
            k.use('joinery', 0.45);
            k.box(w - 0.2, 0.1, 1.86, { bevel: 0 });
            k.use('joinery');
            k.box(w + 0.02, 0.16, 2.06, { y: 0.1, z: 0.02 });
            k.use('linen', 1.02);
            k.soft(w - 0.02, 0.25, 2, { y: 0.25, z: 0.01, round: 0.07 });
            k.use('linen', 0.97);
            k.soft(w + 0.05, 0.15, 1.42, { y: 0.385, z: 0.33, round: 0.06 });
            k.use('fabric', 0.98);
            k.soft(w + 0.08, 0.1, 0.62, { y: 0.45, z: 0.66, round: 0.045 });
            k.use('linen', 1.05);
            for (const side of [-1, 1]) {
                k.soft(w * 0.43, 0.42, 0.15, { x: side * w * 0.235, y: 0.47, z: -0.83, round: 0.07, tilt: -0.5 });
                k.use('fabric', 1.04);
                k.soft(w * 0.33, 0.33, 0.13, { x: side * w * 0.2, y: 0.49, z: -0.62, round: 0.06, tilt: -0.6 });
                k.use('linen', 1.05);
            }
            for (const side of [-1, 1]) k.at(side * (w / 2 + 0.31), -0.84, 0, () => {
                k.use('joinery', 0.7);
                k.box(0.48, 0.34, 0.4, { y: 0.12, z: -0.01 });
                fronts(k, 0.48, 0.12, 0.46, 0.42, 1, { handle: 'top' });
                k.use('stone');
                k.box(0.49, 0.02, 0.43, { y: 0.46 });
                lamp(k, 0, 0.48, 0, { stem: 0.17, r: 0.1, h: 0.15 });
            });
        },
    },
    wardrobe: {
        area: ({ w }) => [[0, 0, w, 0.6, 2.7]],
        build: (k, { w, units }, home, glass, tall) => cupboards(k, w, 0.6, units, tall),
    },
    // Wardrobes that follow the round wall of the core: from and to in degrees.
    closet: {
        arc: true,
        area: ({ arc: [from, to], units }, { coreFace }) => spread(units, to - from).map((off) => {
            const a = ((from + to) / 2 + off) * rad;
            return [cos(a) * (coreFace + 0.32), sin(a) * (coreFace + 0.32), 2 * (coreFace + 0.32) * sin((Math.abs(to - from) * rad) / units / 2), 0.62, 2.7, null, 90 - a / rad];
        }),
        build(k, item, home, glass, tall) {
            for (const [x, z, w, d, , , turn] of kinds.closet.area(item, home)) k.at(x, z, turn, () => cupboards(k, w - 0.01, d - 0.02, 2, tall));
        },
    },
    dresser: {
        area: ({ w }) => [[0, 0, w, 0.48, 0.8]],
        build(k, { w }) {
            k.use('joinery', 0.66);
            k.box(w, 0.62, 0.44, { y: 0.14, z: -0.02 });
            for (const [y0, y1] of [[0.14, 0.45], [0.45, 0.76]]) fronts(k, w, y0, y1, 0.48, 3, { handle: 'top' });
            k.use('stone');
            k.box(w + 0.02, 0.025, 0.5, { y: 0.76 });
            legs(k, w - 0.2, 0.34, 0.14);
            k.use('metal');
            k.box(w * 0.5 + 0.02, 1.02, 0.02, { y: 1.04, z: -0.225 });
            k.use('mirror');
            k.box(w * 0.5, 1, 0.024, { y: 1.05, z: -0.222 });
        },
    },
    desk: {
        area: ({ w, d }) => [[0, 0, w, d, 0.75, 'open'], [0, -d / 2 - 0.26, 0.5, 0.5, 0.8, 'open']],
        lamps: ({ w, lamp: on }) => (on ? [[w * 0.36, 0, 0.7]] : []),
        // The chair stands behind it, or in front when the desk is against a wall.
        build(k, { w, d, lamp: on }) {
            k.use('joinery');
            k.box(w, 0.04, d, { y: 0.71, bevel: 0.006 });
            for (const side of [-1, 1]) k.box(0.04, 0.71, d * 0.84, { x: side * (w / 2 - 0.1) });
            k.use('joinery', 0.9);
            k.box(w * 0.3, 0.14, d * 0.8, { x: w * 0.3, y: 0.57 });
            k.at(0, -d / 2 - 0.26, 0, () => chair(k));
            if (on) lamp(k, w * 0.36, 0.75, 0, { stem: 0.24, r: 0.1 });
        },
    },

    /* Bathing */
    vanity: {
        area: ({ w }) => [[0, 0, w, 0.5, 0.86]],
        build(k, { w, basins = 1 }) {
            k.use('joinery', 0.66);
            k.box(w, 0.46, 0.46, { y: 0.34, z: -0.02 });
            fronts(k, w, 0.34, 0.8, 0.5, basins * 2, { handle: 'top' });
            k.use('stone');
            k.box(w + 0.01, 0.03, 0.51, { y: 0.8 });
            for (const x of spread(basins, w)) {
                k.use('porcelain');
                k.plate(0.5, 0.11, 0.34, 0.12, { x, y: 0.83, z: 0.02, bevel: 0.015 });
                k.use('porcelain', 0.72);
                k.plate(0.42, 0.004, 0.26, 0.09, { x, y: 0.938, z: 0.02, n: 5 });
                tap(k, x, 0.83, -0.2, { reach: 0.14, height: 0.26 });
            }
            k.use('mirror');
            k.box(w - 0.06, 1.05, 0.02, { y: 1.12, z: -0.235 });
            k.use('lamp');
            k.box(w - 0.06, 0.02, 0.035, { y: 2.19, z: -0.225, bevel: 0 });
        },
    },
    toilet: {
        area: () => [[0, 0, 0.4, 0.66, 0.44]],
        build(k) {
            k.use('porcelain');
            k.lathe([[0.1, 0.06], [0.16, 0.12], [0.185, 0.3], [0.19, 0.39], [0, 0.39]], { z: 0.06, n: 20, smooth: true, sz: 1.38 });
            k.box(0.36, 0.34, 0.2, { y: 0.06, z: -0.23, bevel: 0.02 });
            k.use('porcelain', 1.03);
            k.lathe([[0.19, 0.395], [0.193, 0.415], [0.18, 0.425], [0, 0.427]], { z: 0.06, n: 20, sz: 1.38 });
            k.use('stone');
            k.box(0.46, 1, 0.05, { z: -0.34 });
            k.use('metal');
            k.box(0.2, 0.012, 0.12, { y: 1, z: -0.33, bevel: 0 });
        },
    },
    shower: {
        area: ({ w, d, glass }) => glass.map((side, i) => {
            const span = side === 'left' || side === 'right' ? d : w;
            const part = i === glass.length - 1 ? span * 0.52 : span;
            const shift = -(span - part) / 2;
            return side === 'right' ? [w / 2, shift, 0.04, part, 2.1] : side === 'left' ? [-w / 2, shift, 0.04, part, 2.1]
                : side === 'front' ? [shift, d / 2, part, 0.04, 2.1] : [shift, -d / 2, part, 0.04, 2.1];
        }),
        build(k, item, home, glass) {
            const { w, d } = item;
            k.use('stone', 0.94);
            k.box(w, 0.02, d, { bevel: 0.004 });
            for (const [x, z, a, b] of kinds.shower.area(item)) {
                const side = a < b;
                glass.use('mirror');
                sheet(glass, side ? b : a, 2.05, x, 0.03, z, side ? 90 : 0);
                k.use('metal');
                k.box(side ? 0.022 : a, 0.02, side ? b : 0.022, { x, y: 2.08, z, bevel: 0 });
            }
            k.use('metal');
            k.rod(0.13, 0.012, { x: -w * 0.1, y: 2.18, z: -d * 0.1, n: 18 });
            k.bar([-w * 0.1, 2.2, -d * 0.1], [-w * 0.1, 2.2, -d / 2], 0.011);
            k.bar([-w * 0.1, 2.2, -d / 2 + 0.03], [-w * 0.1, 0.95, -d / 2 + 0.03], 0.01);
        },
    },
    tub: {
        area: ({ w }) => [[0, 0, w, 0.8, 0.58]],
        build(k, { w }) {
            k.use('porcelain');
            const wide = (w / 0.8);
            k.lathe([[0.3, 0], [0.34, 0.08], [0.385, 0.4], [0.4, 0.56], [0.385, 0.58], [0.365, 0.565]], { n: 32, smooth: true, sx: wide });
            k.use('porcelain', 0.86);
            k.lathe([[0.365, 0.565], [0.33, 0.35], [0.27, 0.2], [0, 0.18]].map(([r, y]) => [r, y]), { n: 32, smooth: true, sx: wide });
            k.use('metal');
            k.rod(0.016, 0.9, { x: w * 0.2, z: -0.47, n: 8 });
            k.bar([w * 0.2, 0.88, -0.47], [w * 0.2, 0.88, -0.24], 0.012);
        },
    },
};

const turned = (item, x, z) => {
    const [c, s] = [cos((item.turn ?? 0) * rad), sin((item.turn ?? 0) * rad)];
    const [ox, oz] = item.at ?? [0, 0];
    return [ox + x * c + z * s, oz - x * s + z * c];
};
// { x, z, w, d, turn, h, open: legs only, flat: no obstacle }
export function footprints(item, home) {
    const kind = kinds[item.kind];
    if (!kind) throw new Error(`Unknown furniture "${item.kind}" in layouts.json`);
    return kind.area(item, home).map(([x, z, w, d, h, open, turn = 0]) => {
        const [px, pz] = turned(item, x, z);
        return { x: px, z: pz, w, d, h, turn: (item.turn ?? 0) + turn, open: open === 'open', flat: !!kind.flat };
    });
}
// Table and floor lamps: [x, z, power]
export const lampsOf = (item) => (kinds[item.kind].lamps?.(item) ?? []).map(([x, z, power]) => [...turned(item, x, z), power]);
export function furnish(k, item, home, glass, tall) {
    const [x, z] = item.at ?? [0, 0];
    k.at(x, z, item.turn ?? 0, () => {
        // Both kits draw in the same frame.
        glass.at(x, z, item.turn ?? 0, () => kinds[item.kind].build(k, item, home, glass, tall));
    });
}
