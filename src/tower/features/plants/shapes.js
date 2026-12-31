import * as T from 'three';
import { layers } from './leaves.js';
import { randomizer } from './random.js';

// Plant shapes one metre tall and one metre wide, with the root at the origin. `ratio` is the
// width to height a shape was drawn for. Every shape is one mesh of bark tubes and leaf cards.
const { PI, cos, sin, max, min, sqrt } = Math;
const v = (x, y, z) => new T.Vector3(x, y, z);
const up = v(0, 1, 0);
const golden = PI * (3 - sqrt(5));

class Shape {
    constructor(seed, sides) {
        this.rnd = randomizer(seed);
        this.sides = sides;
        this.position = [];
        this.normal = [];
        this.anchor = [];
        this.uv = [];
        this.card = []; // layer, rank 0–1, shade, 0 bark or 1 leaf
        this.index = [];
    }
    get next() {
        return this.position.length / 3;
    }
    vertex(p, n, anchor, u, w, layer, rank, shade, leaf) {
        this.position.push(p.x, p.y, p.z);
        this.normal.push(n.x, n.y, n.z);
        this.anchor.push(anchor.x, anchor.y, anchor.z);
        this.uv.push(u, w);
        this.card.push(layer, rank, shade, leaf);
    }
    // A bent tube through points with a radius at each.
    tube(points, radii, sides = this.sides) {
        const first = this.next;
        points.forEach((p, i) => {
            const way = v().subVectors(points[min(i + 1, points.length - 1)], points[max(i - 1, 0)]).normalize();
            const a = v().crossVectors(way, Math.abs(way.y) > 0.9 ? v(1, 0, 0) : up).normalize();
            const b = v().crossVectors(way, a);
            for (let k = 0; k <= sides; k++) {
                const turn = (k / sides) * 2 * PI;
                const n = v().addScaledVector(a, cos(turn)).addScaledVector(b, sin(turn));
                this.vertex(v().copy(p).addScaledVector(n, radii[i]), n, p, k / sides, p.y * 6, 0, 0, 0.62 + 0.3 * p.y, 0);
            }
        });
        for (let i = 0; i < points.length - 1; i++) {
            for (let k = 0; k < sides; k++) {
                const at = first + i * (sides + 1) + k;
                this.index.push(at, at + sides + 1, at + 1, at + 1, at + sides + 1, at + sides + 2);
            }
        }
    }
    // One leaf spray that grows from `anchor` along `way`. shadeAt(point) and normalAt(point)
    // come from the crown, so that the cards are lit as one soft volume.
    leaf(anchor, way, length, width, layer, shadeAt, normalAt, droop = 0) {
        const { rnd } = this;
        const d = v().copy(way).normalize();
        const roll = rnd() * 2 * PI;
        const a = v().crossVectors(d, Math.abs(d.y) > 0.95 ? v(1, 0, 0) : up).normalize();
        const side = v().copy(a).multiplyScalar(cos(roll)).addScaledVector(v().crossVectors(d, a), sin(roll));
        this.quad(anchor, d, side, length, width, layer, shadeAt, normalAt, droop);
    }
    quad(anchor, d, side, length, width, layer, shadeAt, normalAt, droop = 0) {
        const first = this.next;
        const rank = this.rnd();
        const own = this.rnd.between(0.74, 1.18);
        for (const [u, w] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const p = v().copy(anchor).addScaledVector(d, w * length).addScaledVector(side, (u - 0.5) * width);
            p.y -= droop * w * length;
            // Each spray is darker at its foot and has a brightness of its own, which keeps the
            // crown lively from a distance, when single leaves can no longer be told apart.
            this.vertex(p, normalAt(p), anchor, u, w, layer, rank, min(1, shadeAt(p) * (0.62 + 0.42 * w) * own), 1);
        }
        this.index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
    // A tuft of sprays round `center`, pushed away from the middle of the crown.
    clump(center, radius, count, layer, crown, { flat = 1, length = 1.5, lift = 0.15, droop = 0.05, width = 0.95 } = {}) {
        const { rnd } = this;
        const away = v().subVectors(center, crown.center).divide(crown.size);
        const far = away.length();
        if (far > 0) away.divideScalar(far);
        const phase = rnd() * 2 * PI;
        for (let i = 0; i < count; i++) {
            const h = 1 - (2 * (i + 0.5)) / count;
            const r = sqrt(1 - h * h);
            const a = phase + i * golden;
            const d = v(cos(a) * r, h * flat + lift, sin(a) * r).addScaledVector(away, 0.55 * min(1, far));
            d.x += rnd.between(-0.25, 0.25);
            d.z += rnd.between(-0.25, 0.25);
            d.normalize();
            const anchor = v().copy(center).addScaledVector(d, -radius * 0.3);
            const long = radius * length * rnd.between(0.85, 1.15);
            this.leaf(anchor, d, long, long * width, layer, crown.shade, (p) => crown.normal(p, center, radius), droop);
        }
    }
    // The crown as a soft ellipsoid: darker inside and below.
    static crown(center, size, floor = 0.34) {
        const q = v();
        return {
            center, size,
            shade(p) {
                q.subVectors(p, center).divide(size);
                const out = min(1, q.length());
                const high = T.MathUtils.clamp(q.y * 0.5 + 0.5, 0, 1);
                return min(1, floor + (1 - floor) * (0.42 * out * out + 0.58 * high));
            },
            normal(p, middle, radius) {
                const n = v().subVectors(p, center).divide(size).multiplyScalar(0.75);
                n.addScaledVector(v().subVectors(p, middle).divideScalar(radius), 0.45);
                n.y += 0.28;
                return n.normalize();
            },
        };
    }
    // Stretch the drawing to one metre across.
    finish(ratio) {
        for (let i = 0; i < this.position.length; i += 3) {
            for (const list of [this.position, this.anchor]) {
                list[i] /= ratio;
                list[i + 2] /= ratio;
            }
            const n = v(this.normal[i] * ratio, this.normal[i + 1], this.normal[i + 2] * ratio).normalize();
            this.normal[i] = n.x;
            this.normal[i + 1] = n.y;
            this.normal[i + 2] = n.z;
        }
        const geometry = new T.InstancedBufferGeometry();
        const set = (name, list, size) => geometry.setAttribute(name, new T.Float32BufferAttribute(list, size));
        set('position', this.position, 3);
        set('normal', this.normal, 3);
        set('plantAnchor', this.anchor, 3);
        set('plantUv', this.uv, 2);
        set('plantCard', this.card, 4);
        geometry.setIndex(this.index);
        return geometry;
    }
}

const polar = (r, a, y) => v(cos(a) * r, y, sin(a) * r);

// A limb with a slight arch from one point to another.
function limb(s, from, to, thick, thin, sides) {
    const mid = v().lerpVectors(from, to, 0.5);
    mid.y -= from.distanceTo(to) * 0.09;
    mid.x += s.rnd.between(-0.02, 0.02);
    mid.z += s.rnd.between(-0.02, 0.02);
    s.tube([from, mid, to], [thick, thick * 0.7, thin], sides);
}

export const shapes = {
    // Camphor, banyan: short trunk, wide billowing crown.
    broad: {
        ratio: 0.68, cards: 118, sides: 5,
        build(s, cards) {
            const crown = Shape.crown(v(0, 0.63, 0), v(0.34, 0.37, 0.34), 0.32);
            const fork = v(0.014, 0.26, -0.01);
            s.tube([v(0, -0.02, 0), v(-0.008, 0.12, 0.008), fork], [0.032, 0.022, 0.018]);
            const spots = [v(0.02, 0.88, -0.01)];
            for (let i = 0; i < 5; i++) spots.push(polar(s.rnd.between(0.13, 0.18), i * 1.257 + 0.3 + s.rnd.between(-0.2, 0.2), s.rnd.between(0.73, 0.83)));
            for (let i = 0; i < 7; i++) spots.push(polar(s.rnd.between(0.2, 0.25), i * 0.898 + s.rnd.between(-0.2, 0.2), s.rnd.between(0.5, 0.67)));
            for (let i = 0; i < 4; i++) spots.push(polar(s.rnd.between(0.12, 0.2), i * 1.57 + 1, s.rnd.between(0.4, 0.48)));
            spots.forEach((p, i) => {
                if (i % 3 === 0) limb(s, fork, v().lerpVectors(fork, p, 0.9), 0.012, 0.003, 3);
                s.clump(p, s.rnd.between(0.095, 0.13), Math.round(cards / spots.length), layers.broad, crown, { length: 1.4, lift: 0.5, flat: 0.8, droop: 0 });
            });
        },
    },
    // Sweetgum, rain tree: a leader with rising branches and air between them.
    airy: {
        ratio: 0.52, cards: 124, sides: 5,
        build(s, cards) {
            const crown = Shape.crown(v(0, 0.58, 0), v(0.27, 0.44, 0.27), 0.4);
            s.tube([v(0, -0.02, 0), v(0.008, 0.3, 0.004), v(-0.008, 0.62, -0.006), v(0.004, 0.94, 0)], [0.018, 0.0135, 0.008, 0.002]);
            const arms = 24;
            const each = cards / (arms + 1);
            for (let i = 0; i < arms; i++) {
                const t = (i + 0.5) / arms;
                const y = 0.2 + t * 0.66;
                const reach = 0.235 * Math.pow(1 - t, 0.55) * (0.68 + 0.45 * min(1, t * 3.5)) + 0.03;
                const a = i * golden + s.rnd.between(-0.35, 0.35);
                const tip = polar(reach * (i % 3 === 0 ? 0.6 : 1) * s.rnd.between(0.85, 1.08), a, y + reach * 0.5);
                if (i % 2 === 0) limb(s, v(0, y - 0.03, 0), tip, 0.0055, 0.0015, 3);
                s.clump(tip, s.rnd.between(0.075, 0.105), Math.round(each), layers.airy, crown, { lift: 0.3, length: 1.55, width: 1.05 });
            }
            s.clump(v(0, 0.9, 0), 0.07, Math.round(each), layers.airy, crown, { lift: 0.6, length: 1.5 });
        },
    },
    // Cherry, osmanthus: several stems and an umbrella of blossom.
    spread: {
        ratio: 0.72, cards: 66, sides: 5,
        build(s, cards) {
            const crown = Shape.crown(v(0, 0.62, 0), v(0.38, 0.4, 0.38), 0.4);
            const stems = 4;
            const spots = [];
            for (let i = 0; i < stems; i++) {
                const a = (i / stems) * 2 * PI + s.rnd.between(-0.3, 0.3);
                const knee = polar(0.05 + 0.03 * s.rnd(), a, 0.24 + s.rnd.between(-0.03, 0.05));
                const top = polar(0.14 * s.rnd.between(0.8, 1.2), a + 0.2, 0.52 + s.rnd.between(-0.04, 0.05));
                s.tube([polar(0.014, a, -0.02), knee, top], [0.017, 0.012, 0.007]);
                for (const [turn, r, y] of [[-0.42, 0.26, 0.6], [0.45, 0.25, 0.68], [0.05, 0.13, 0.84]]) {
                    const p = polar(r * s.rnd.between(0.9, 1.08), a + turn, y + s.rnd.between(-0.05, 0.05));
                    limb(s, top, p, 0.006, 0.002, 3);
                    spots.push(p);
                }
            }
            spots.push(v(0, 0.88, 0));
            for (const p of spots) s.clump(p, s.rnd.between(0.1, 0.125), Math.round(cards / spots.length), layers.cherry, crown, { flat: 0.7, lift: 0.25 });
        },
    },
    // Podocarpus, black pine: a bent trunk that carries level clouds of needles.
    pine: {
        ratio: 0.8, cards: 100, sides: 5,
        build(s, cards) {
            const trunk = [v(0, -0.02, 0), v(0.055, 0.2, 0.012), v(0.03, 0.4, -0.035), v(-0.055, 0.6, 0.012), v(-0.012, 0.78, 0.03), v(0.012, 0.9, 0)];
            s.tube(trunk, [0.036, 0.029, 0.022, 0.016, 0.01, 0.005]);
            const on = (y) => {
                const i = trunk.findIndex((p) => p.y > y);
                const [a, b] = [trunk[i - 1], trunk[i]];
                return v().lerpVectors(a, b, (y - a.y) / (b.y - a.y));
            };
            const pads = [[0.37, 0.27, 0.2, 0.165], [0.44, 0.27, 2.3, 0.165], [0.5, 0.24, 4.3, 0.155], [0.6, 0.22, 1.2, 0.15], [0.68, 0.19, 3.4, 0.145], [0.75, 0.15, 5.4, 0.13], [0.9, 0.0, 0, 0.16]];
            const whole = pads.reduce((sum, [, , , r]) => sum + r * r, 0);
            for (const [y, reach, turn, radius] of pads) {
                const center = polar(reach, turn + s.rnd.between(-0.25, 0.25), y);
                const foot = reach ? on(y - 0.07) : on(0.85);
                center.x += foot.x;
                center.z += foot.z;
                if (reach) s.tube([foot, v().lerpVectors(foot, center, 0.55).setY(y - 0.03), v(center.x, y - 0.015, center.z)], [0.012, 0.008, 0.004], 4);
                pad(s, center, radius, max(4, Math.round((cards * radius * radius) / whole)));
            }
        },
    },
    // Taiwan incense cedar in a row: a slim, dense flame.
    conifer: {
        ratio: 0.33, cards: 96, sides: 5,
        build(s, cards) {
            const crown = Shape.crown(v(0, 0.5, 0), v(0.17, 0.52, 0.17), 0.36);
            s.tube([v(0, -0.02, 0), v(0, 0.5, 0), v(0, 0.9, 0)], [0.018, 0.012, 0.003]);
            for (let i = 0; i < cards; i++) {
                const t = Math.pow((i + 0.5) / cards, 0.86);
                const y = 0.07 + t * 0.8;
                const r = 0.135 * Math.pow(1 - t, 0.62) * (0.78 + 0.5 * min(1, t * 5));
                const a = i * golden;
                const long = 0.1 + 0.075 * (1 - t);
                const foot = polar(r * 0.42, a, y);
                const way = v(cos(a) * 0.62, 1.05 + t, sin(a) * 0.62).normalize();
                const across = v(-sin(a), 0, cos(a)).applyAxisAngle(way, s.rnd.between(-0.7, 0.7));
                s.quad(foot, way, across, long * 1.5, long * 1.1, layers.cedar, crown.shade, (p) => crown.normal(p, v(0, p.y - 0.04, 0), 0.14));
            }
        },
    },
    // Clipped or loose bushes that merge into a hedge when they stand in a row.
    shrub: {
        ratio: 1.2, cards: 9, sides: 0,
        build(s, cards) {
            const crown = Shape.crown(v(0, 0.25, 0), v(0.66, 0.8, 0.66), 0.3);
            const inner = max(2, Math.round(cards * 0.35));
            for (let i = 0; i < cards; i++) {
                const middle = i < inner;
                const a = middle ? (i / inner) * PI + 0.4 : ((i - inner) / (cards - inner)) * 2 * PI + s.rnd.between(-0.3, 0.3);
                const lean = middle ? 0.18 : s.rnd.between(0.7, 1.15);
                const way = v(cos(a) * lean, 0.9, sin(a) * lean).normalize();
                const across = v(-sin(a), 0, cos(a)).applyAxisAngle(way, middle ? 0 : s.rnd.between(-0.8, 0.8));
                const long = middle ? 1.06 : s.rnd.between(0.76, 0.94);
                s.quad(polar(middle ? 0.02 : 0.08, a, -0.06), way, across, long, long * 1.1, layers.small, crown.shade, (p) => crown.normal(p, crown.center, 0.7));
            }
        },
    },
    // Creepers on the sloping strips at the wing ends: a ragged mat that faces +z.
    climber: {
        ratio: 0.42, cards: 20, sides: 0,
        build(s, cards) {
            const rows = Math.ceil(cards / 2);
            for (let i = 0; i < cards; i++) {
                const y = 0.04 + (Math.floor(i / 2) / rows) * 0.9;
                const x = (i % 2 ? 0.09 : -0.09) + s.rnd.between(-0.05, 0.05);
                const anchor = v(x, y - 0.06, s.rnd.between(0.0, 0.035));
                const way = v(s.rnd.between(-0.25, 0.25), 1, s.rnd.between(0.0, 0.3)).normalize();
                const across = v(1, 0, s.rnd.between(-0.55, 0.55)).normalize();
                const long = s.rnd.between(0.17, 0.25);
                const deep = 0.7 + 0.3 * s.rnd();
                s.quad(anchor, way, across, long, long, layers.ivy, () => deep, (p) => v((p.x - anchor.x) * 2.5, 0.35, 0.8).normalize());
            }
        },
    },
};

// A level cloud with a domed top: a fan of sprays at the rim, tufts that stand on it.
function pad(s, center, radius, count) {
    const crown = Shape.crown(v(center.x, center.y + radius * 0.1, center.z), v(radius * 1.2, radius * 0.8, radius * 1.2), 0.25);
    const rim = Math.round(count * 0.42);
    for (let i = 0; i < count; i++) {
        const top = i >= rim;
        const a = i * golden + s.rnd.between(-0.2, 0.2);
        const out = top ? sqrt((i - rim + 0.5) / (count - rim)) : 1;
        const way = top ? v(cos(a) * out * 0.75, 0.75, sin(a) * out * 0.75) : v(cos(a), s.rnd.between(0.02, 0.34), sin(a));
        way.normalize();
        const across = v(-sin(a), 0, cos(a)).applyAxisAngle(way, s.rnd.between(-0.7, 0.7));
        const long = radius * (top ? 0.78 : 1.05) * s.rnd.between(0.85, 1.15);
        const foot = v().copy(center).add(polar(top ? radius * 0.62 * out : radius * 0.12, a, top ? -0.02 : 0));
        s.quad(foot, way, across, long, long, layers.needle, crown.shade, (p) => crown.normal(p, center, radius));
    }
}

// detail scales the number of leaf cards. Fewer are drawn larger to keep the crown full, more
// make it finer and denser.
export function buildShape(form, detail) {
    const { ratio, cards, sides, build } = shapes[form];
    const s = new Shape(form.length * 101 + cards, detail < 0.7 ? Math.max(3, sides - 2) : sides);
    const count = Math.max(4, Math.round(cards * detail));
    const grow = Math.min(1.45, Math.pow(cards / count, count < cards ? 0.5 : 0.3));
    const quad = s.quad;
    s.quad = (anchor, d, side, length, width, ...rest) => quad.call(s, anchor, d, side, length * (0.5 + 0.5 * grow), width * grow, ...rest);
    build(s, count);
    return s.finish(ratio);
}
