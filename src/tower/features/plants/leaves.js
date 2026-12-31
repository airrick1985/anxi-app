import * as T from 'three';
import { randomizer } from './random.js';

// Leaf sprays, one layer each, painted at start. A spray grows from the middle of its lower
// edge. Channels: red = shade of the leaf, green = twigs, blue = blossom, alpha = leaves.
export const layers = { broad: 0, airy: 1, needle: 2, cedar: 3, cherry: 4, small: 5, palm: 6, ivy: 7 };

const { PI, cos, sin, round, min, max, hypot } = Math;
const unit = 512; // The drawings below are in this scale

export function leafTexture(size) {
    const count = Object.keys(layers).length;
    const data = new Uint8Array(size * size * 4 * count);
    const canvases = [0, 1, 2].map(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const pen = canvas.getContext('2d', { willReadFrequently: true });
        pen.scale(size / unit, size / unit);
        pen.lineCap = 'round';
        return pen;
    });
    for (const [name, layer] of Object.entries(layers)) {
        for (const pen of canvases) {
            pen.fillStyle = '#000';
            pen.fillRect(0, 0, unit, unit);
        }
        const [leaf, twig, bloom] = canvases;
        painters[name]({ leaf, twig, bloom, rnd: randomizer(71 + layer * 13) });
        const [a, b, c] = canvases.map((pen) => pen.getImageData(0, 0, size, size).data);
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const from = (y * size + x) * 4;
                const to = (((layer + 1) * size - 1 - y) * size + x) * 4;
                const cover = a[from + 1];
                data[to] = cover ? min(255, (a[from] * 255) / cover) : 150;
                data[to + 1] = b[from];
                data[to + 2] = c[from];
                data[to + 3] = cover;
            }
        }
    }
    const texture = new T.DataArrayTexture(data, size, size, count);
    texture.format = T.RGBAFormat;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.magFilter = T.LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
}

// shade 0–1. The green channel carries the coverage.
const tone = (shade) => `rgb(${round(max(0, min(1, shade)) * 255)},255,0)`;

// One leaf from its stalk at (x, y) toward angle a (0 = up), its halves lit differently.
function blade(pen, x, y, a, length, width, shade, belly = 0.45) {
    const [ux, uy] = [sin(a), -cos(a)];
    const at = (along, across) => [x + ux * along * length - uy * across * width, y + uy * along * length + ux * across * width];
    for (const side of [-1, 1]) {
        pen.fillStyle = tone(shade * (side < 0 ? 0.86 : 1.06));
        pen.beginPath();
        pen.moveTo(...at(0, 0));
        pen.bezierCurveTo(...at(belly * 0.5, side * 0.62), ...at(belly + 0.3, side * 0.5), ...at(1, 0));
        pen.lineTo(...at(0, side * 0.04));
        pen.fill();
    }
}
function stroke(pen, points, width) {
    pen.strokeStyle = '#fff';
    pen.lineWidth = width;
    pen.beginPath();
    pen.moveTo(...points[0]);
    if (points.length === 3) pen.quadraticCurveTo(...points[1], ...points[2]);
    else pen.lineTo(...points[1]);
    pen.stroke();
}
function blossoms(pen, rnd, x, y, count, spread, size) {
    pen.fillStyle = '#fff';
    for (let i = 0; i < count; i++) {
        const a = rnd() * 2 * PI;
        const d = Math.sqrt(rnd()) * spread;
        const r = size * rnd.between(0.7, 1.2);
        for (let k = 0; k < 5; k++) {
            const b = a + (k * 2 * PI) / 5;
            pen.beginPath();
            pen.arc(x + cos(a) * d + cos(b) * r * 0.6, y + sin(a) * d + sin(b) * r * 0.6, r * 0.55, 0, 7);
            pen.fill();
        }
    }
}

// Twigs that branch from a bent stem and fill an egg-shaped outline. Calls each(x, y, angle,
// reach) along every twig, reach 0 at the stem and 1 at the tip.
function spray({ twig, rnd }, { side = 9, open = 0.95, wide = 205, high = 455, step = 21, thick = 7 }, each) {
    const root = [unit / 2, unit - 6];
    const bend = rnd.between(-26, 26);
    const stem = (t) => [root[0] + sin(t * PI) * bend, root[1] - t * high * 0.86];
    stroke(twig, [stem(0), stem(0.5), stem(1)], thick);
    const spots = [];
    const run = (from, a, length, width) => {
        const curl = rnd.between(-0.5, 0.5) * length * 0.35;
        const to = [from[0] + sin(a) * length, from[1] - cos(a) * length];
        const mid = [(from[0] + to[0]) / 2 + cos(a) * curl, (from[1] + to[1]) / 2 + sin(a) * curl];
        stroke(twig, [from, mid, to], width);
        for (let d = step * 0.8; d <= length; d += step) {
            const t = d / length;
            const u = 1 - t;
            spots.push([u * u * from[0] + 2 * u * t * mid[0] + t * t * to[0], u * u * from[1] + 2 * u * t * mid[1] + t * t * to[1], a, t]);
        }
        return to;
    };
    for (let i = 0; i < side; i++) {
        for (const s of [-1, 1]) {
            const t = 0.1 + (0.86 * (i + rnd.between(0.1, 0.9))) / side;
            const reach = wide * Math.pow(sin(PI * min(1, 0.2 + t * 0.78)), 0.75) * rnd.between(0.72, 1.12);
            const a = s * (open - t * 0.42 + rnd.between(-0.16, 0.16));
            const end = run(stem(t), a, reach, thick * 0.5);
            if (reach > 90) run([(stem(t)[0] + end[0]) / 2, (stem(t)[1] + end[1]) / 2], a - s * rnd.between(0.5, 0.8), reach * 0.5, thick * 0.35);
        }
    }
    run(stem(1), rnd.between(-0.2, 0.2), high * 0.13, thick * 0.4);
    // Lower layers first and darker, so that the spray has depth of its own.
    spots.sort(() => rnd() - 0.5);
    spots.forEach(([x, y, a, t], i) => {
        if (hypot(x - unit / 2, y - unit / 2) < unit * 0.47) each(x, y, a, t, i / spots.length);
    });
}
// Later leaves lie on top. Those at the tip of a twig catch the light, those at the stem do not.
const depth = (rnd, order, t = 0.6) => 0.12 + 0.34 * order + 0.4 * t + rnd.between(-0.1, 0.16);

const painters = {
    broad(art) {
        const { leaf, rnd } = art;
        spray(art, { side: 8, step: 22, wide: 235 }, (x, y, a, t, order) => {
            for (const s of [-1, 1]) blade(leaf, x, y, a + s * rnd.between(0.45, 1.15), rnd.between(34, 52), rnd.between(19, 27), depth(rnd, order, t));
        });
    },
    airy(art) {
        const { leaf, rnd } = art;
        spray(art, { side: 7, step: 27, open: 1.0, wide: 236 }, (x, y, a, t, order) => {
            // Three-lobed, like a sweetgum
            const turn = a + rnd.between(-1.1, 1.1);
            const shade = depth(rnd, order, t);
            for (const s of [-0.75, 0.75, 0]) blade(leaf, x, y, turn + s, rnd.between(27, 40), 18, shade * (1 - Math.abs(s) * 0.12), 0.4);
        });
    },
    needle(art) {
        const { leaf, twig, rnd } = art;
        // Candles of needles that rise from a few level twigs
        spray(art, { side: 6, step: 25, open: 1.1, wide: 212, high: 430, thick: 9 }, (x, y, a, t, order) => {
            const up = a * 0.62 + rnd.between(-0.25, 0.25);
            const shade = depth(rnd, order, t);
            stroke(twig, [[x, y], [x + sin(up) * 18, y - cos(up) * 18]], 4);
            for (let i = 0; i < 17; i++) {
                const b = up + rnd.between(-1.25, 1.25);
                const foot = rnd.between(0, 18);
                blade(leaf, x + sin(up) * foot, y - cos(up) * foot, b, rnd.between(26, 42), 6.4, shade * rnd.between(0.8, 1.2));
            }
        });
    },
    cedar(art) {
        const { leaf, rnd } = art;
        // Flat sprays of scale leaves
        spray(art, { side: 10, step: 21, open: 0.66, wide: 215, high: 470 }, (x, y, a, t, order) => {
            const shade = depth(rnd, order, t);
            for (const s of [-1, 0, 1]) {
                const b = a + s * rnd.between(0.4, 0.75);
                for (let k = 0; k < 4; k++) blade(leaf, x + sin(b) * k * 9, y - cos(b) * k * 9, b + (k % 2 ? 0.35 : -0.35), 17, 9, shade * rnd.between(0.85, 1.15));
            }
        });
    },
    cherry(art) {
        const { leaf, bloom, rnd } = art;
        spray(art, { side: 8, step: 22, open: 0.95, wide: 232 }, (x, y, a, t, order) => {
            blade(leaf, x, y, a + rnd.between(-1.2, 1.2), rnd.between(34, 48), rnd.between(15, 19), depth(rnd, order, t));
            if (rnd() < 0.72) blossoms(bloom, rnd, x, y, 3, 19, 9);
        });
    },
    small(art) {
        const { leaf, bloom, rnd } = art;
        spray(art, { side: 8, step: 19, open: 1.02, wide: 236 }, (x, y, a, t, order) => {
            for (const s of [-1, 0, 1]) blade(leaf, x, y, a + s * rnd.between(0.6, 1.2), rnd.between(24, 34), rnd.between(13, 17), depth(rnd, order, t), 0.55);
            if (t > 0.35 && rnd() < 0.42) blossoms(bloom, rnd, x, y, 2, 20, 12);
        });
    },
    palm(art) {
        const { leaf, twig, rnd } = art;
        // Hands of seven leaflets on long stalks
        const hands = [];
        for (let i = 0; i < 40; i++) {
            const a = rnd.between(-1.25, 1.25);
            const d = Math.sqrt(rnd()) * 400 + 40;
            const x = unit / 2 + sin(a) * d * 0.62;
            const y = unit - 10 - cos(a) * d;
            if (hypot(x - unit / 2, y - unit / 2) < unit * 0.42) hands.push([x, y, a]);
        }
        hands.forEach(([x, y, a], i) => {
            stroke(twig, [[unit / 2, unit - 8], [unit / 2 + (x - unit / 2) * 0.35, y + (unit - y) * 0.4], [x, y]], 4);
            const shade = depth(rnd, i / hands.length);
            for (let k = 0; k < 7; k++) blade(leaf, x, y, a + (k - 3) * 0.62 + rnd.between(-0.1, 0.1), rnd.between(40, 56), 18, shade * rnd.between(0.9, 1.1), 0.6);
        });
    },
    ivy({ leaf, twig, rnd }) {
        for (let i = 0; i < 9; i++) {
            const x = 60 + i * 49 + rnd.between(-20, 20);
            stroke(twig, [[x, 500], [x + rnd.between(-70, 70), 260], [x + rnd.between(-60, 60), rnd.between(20, 150)]], 4);
        }
        for (let i = 0; i < 420; i++) {
            const x = rnd.between(34, 478);
            const y = rnd.between(24, 494);
            const edge = min(1, min(x - 20, 492 - x, y - 10) / 90) - rnd() * 0.55;
            if (edge < 0) continue;
            const a = PI + rnd.between(-0.9, 0.9);
            const shade = depth(rnd, i / 420);
            for (const s of [-0.7, 0.7, 0]) blade(leaf, x, y, a + s, rnd.between(22, 32), 17, shade * (1 - Math.abs(s) * 0.1), 0.35);
        }
    },
};
