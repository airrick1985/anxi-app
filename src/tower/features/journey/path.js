import * as T from 'three';

const { degToRad, lerp } = T.MathUtils;
const step = 0.5; // metres between samples

// Plan positions are [x, z] in metres from the core: x east, z south. In a list of points,
// { arc: [radius, from, to] } walks round the core between two compass bearings.
export const atBearing = (radius, bearing) => [
    radius * Math.sin(degToRad(bearing)),
    -radius * Math.cos(degToRad(bearing)),
];
export function plan(points) {
    return points.flatMap((point) => {
        if (!point.arc) return [point];
        const [radius, from, to] = point.arc;
        const count = Math.max(1, Math.ceil(Math.abs(to - from) / 4));
        return Array.from({ length: count + 1 }, (_, i) => atBearing(radius, lerp(from, to, i / count)));
    });
}

// The height of the ground of the plot, read off the model so that routes keep to it when it
// is edited. Starts under the gate canopy.
export function groundOf({ model, context }) {
    const ray = new T.Raycaster();
    const down = new T.Vector3(0, -1, 0);
    const site = model.node('Site');
    const hits = [];
    return (x, z) => {
        ray.set(ray.ray.origin.set(x, 1.4, z), down);
        hits.length = 0;
        if (site) ray.intersectObject(site, true, hits);
        return hits.length ? hits[0].point.y : context.heightAt(x, z);
    };
}

function rounded(points, radius) {
    if (!radius) return points;
    const out = [points[0]];
    const [a, b, c] = [new T.Vector2(), new T.Vector2(), new T.Vector2()];
    for (let i = 1; i < points.length - 1; i++) {
        a.fromArray(points[i - 1]).sub(b.fromArray(points[i]));
        c.fromArray(points[i + 1]).sub(b);
        const cut = Math.min(radius, a.length() / 2, c.length() / 2);
        a.setLength(cut).add(b);
        c.setLength(cut).add(b);
        for (let k = 0; k <= 6; k++) {
            const t = k / 6;
            const u = 1 - t;
            out.push([
                u * u * a.x + 2 * u * t * b.x + t * t * c.x,
                u * u * a.y + 2 * u * t * b.y + t * t * c.y,
            ]);
        }
    }
    out.push(points.at(-1));
    return out;
}
// Points at equal distances along a line of [x, z].
function even(points) {
    const out = [points[0]];
    let left = step;
    for (let i = 1; i < points.length; i++) {
        const [x0, z0] = points[i - 1];
        const [x1, z1] = points[i];
        const length = Math.hypot(x1 - x0, z1 - z0);
        let at = left;
        for (; at < length; at += step) out.push([lerp(x0, x1, at / length), lerp(z0, z1, at / length)]);
        left = at - length;
    }
    out.push(points.at(-1));
    return out;
}

// legs, each one of:
//   { on: 'site', points, round }   on the ground of the plot
//   { on: 1, points, round }        on the finished floor of a storey
//   { from: -1, to: -2, points }    a ramp between two storeys
//   { lift: [1, 'home'], at }       straight up or down
//   { door: 11 }                    from the core to the door of the home, metres from the centre
// Returns the samples of the line and what the clock needs: { points, tangents, dist, through, length, legs }.
export function trace(app, legs, home) {
    const { units } = app;
    const ground = groundOf(app);
    const level = (n) => {
        const floor = n === 'home' ? home.floor : n;
        return units.floor(floor).y + (app.model.floorState(floor)?.lift ?? 0);
    };
    const samples = [];
    const parts = [];
    let last = null;
    for (const leg of legs) {
        const start = samples.length;
        const add = (x, y, z) => {
            const previous = samples.at(-1);
            if (previous && Math.hypot(x - previous.x, y - previous.y, z - previous.z) < 0.05) return;
            samples.push({ x, y, z, through: leg.through ?? 0.3 });
        };
        const line = (points) => even(rounded(last ? [last, ...points] : points, leg.round ?? 0));
        if (leg.lift) {
            const [from, to] = leg.lift.map(level);
            const [x, z] = leg.at;
            const count = Math.ceil(Math.abs(to - from) / step);
            for (let i = 0; i <= count; i++) add(x, lerp(from, to, i / count), z);
            last = leg.at;
        } else if (leg.door) {
            const out = units.outward(home.unitId, home.floor);
            const y = level('home') + 0.03;
            for (const [x, z] of line([[out.x * leg.door, out.z * leg.door]])) add(x, y, z);
            last = [out.x * leg.door, out.z * leg.door];
        } else {
            const points = plan(leg.points);
            const all = line(points);
            const [from, to] = [leg.from ?? leg.on, leg.to ?? leg.on];
            all.forEach(([x, z], i) => {
                const y = leg.on === 'site' ? ground(x, z) : lerp(level(from), level(to), i / (all.length - 1));
                add(x, y + 0.03, z);
            });
            last = points.at(-1);
        }
        parts.push({ leg, start, end: samples.length - 1 });
    }
    // Rays between two paving slabs or on a kerb make small teeth. Lifts stay straight.
    const heights = samples.map(({ y }) => y);
    for (const { leg, start, end } of parts) {
        if (leg.on !== 'site') continue;
        for (let i = start + 1; i < end; i++) {
            const near = [heights[i - 1], heights[i], heights[i + 1]].sort((a, b) => a - b);
            samples[i].y = near[1];
        }
    }
    const count = samples.length;
    const points = new Float32Array(count * 3);
    const tangents = new Float32Array(count * 3);
    const through = new Float32Array(count);
    const dist = new Float32Array(count);
    const way = new T.Vector3();
    samples.forEach((at, i) => {
        points.set([at.x, at.y, at.z], i * 3);
        through[i] = at.through;
        const previous = samples[Math.max(0, i - 1)];
        const next = samples[Math.min(count - 1, i + 1)];
        way.set(next.x - previous.x, next.y - previous.y, next.z - previous.z).normalize();
        tangents.set([way.x, way.y, way.z], i * 3);
        if (i) dist[i] = dist[i - 1] + Math.hypot(at.x - previous.x, at.y - previous.y, at.z - previous.z);
    });
    return {
        points, tangents, through, dist,
        length: dist[count - 1],
        legs: parts.map(({ leg, start, end }) => ({ leg, start, end, length: dist[end] - dist[Math.max(0, start - 1)] })),
    };
}
// The same record for a closed outline, points as Vector3[].
export function loop(corners) {
    const samples = [...corners, corners[0]];
    const count = samples.length;
    const points = new Float32Array(samples.flatMap((p) => p.toArray()));
    const tangents = new Float32Array(count * 3);
    const dist = new Float32Array(count);
    const way = new T.Vector3();
    for (let i = 0; i < count; i++) {
        const previous = i ? samples[i - 1] : corners.at(-1);
        const next = i < count - 1 ? samples[i + 1] : corners[1];
        way.copy(next).sub(previous).normalize().toArray(tangents, i * 3);
        if (i) dist[i] = dist[i - 1] + samples[i].distanceTo(samples[i - 1]);
    }
    return { points, tangents, dist, through: new Float32Array(count).fill(0.3), length: dist[count - 1] };
}
