import * as T from 'three';

// Outlines are lists of [x, z]. Seen from above, with north up, these run clockwise when
// the signed area is positive.
const area = (p) => p.reduce((sum, [x, z], i) => sum + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * z, 0) / 2;

const clockwise = (p) => (area(p) < 0 ? [...p].reverse() : p);

// Replace every corner by an arc.
export function rounded(polygon, radius, steps = 5) {
    const out = [];
    const count = polygon.length;
    for (let i = 0; i < count; i++) {
        const [x, z] = polygon[i];
        const arm = ([px, pz]) => {
            const length = Math.hypot(px - x, pz - z);
            const r = Math.min(radius, length * 0.45);
            return [x + ((px - x) / length) * r, z + ((pz - z) / length) * r];
        };
        const a = arm(polygon[(i + count - 1) % count]);
        const b = arm(polygon[(i + 1) % count]);
        for (let k = 0; k <= steps; k++) {
            const t = k / steps;
            const u = 1 - t;
            out.push([u * u * a[0] + 2 * u * t * x + t * t * b[0], u * u * a[1] + 2 * u * t * z + t * t * b[1]]);
        }
    }
    return out;
}
// Move every edge inward by a distance (outward if negative).
export function inset(polygon, distance) {
    const p = clockwise(polygon);
    return p.map(([x, z], i) => {
        const [ax, az] = p[(i + p.length - 1) % p.length];
        const [bx, bz] = p[(i + 1) % p.length];
        const [ux, uz] = [(x - ax) / Math.hypot(x - ax, z - az), (z - az) / Math.hypot(x - ax, z - az)];
        const [vx, vz] = [(bx - x) / Math.hypot(bx - x, bz - z), (bz - z) / Math.hypot(bx - x, bz - z)];
        const scale = distance / Math.max(0.3, 1 + ux * vx + uz * vz);
        return [x - (uz + vz) * scale, z + (ux + vx) * scale];
    });
}
export const circle = (radius, steps = 48, [x, z] = [0, 0]) =>
    Array.from({ length: steps }, (_, i) => {
        const a = (i / steps) * Math.PI * 2;
        return [x + Math.cos(a) * radius, z + Math.sin(a) * radius];
    });

// Collects simple solids into one buffer.
export class Solids {
    position = [];
    normal = [];
    index = [];

    vertex(x, y, z, nx, ny, nz) {
        this.position.push(x, y, z);
        this.normal.push(nx, ny, nz);
        return this.position.length / 3 - 1;
    }
    face(polygon, y, up) {
        const p = clockwise(polygon);
        const base = this.position.length / 3;
        for (const [x, z] of p) this.vertex(x, y, z, 0, up ? 1 : -1, 0);
        for (const [a, b, c] of T.ShapeUtils.triangulateShape(p.map(([x, z]) => new T.Vector2(x, z)), []))
            this.index.push(...(up ? [base + a, base + c, base + b] : [base + a, base + b, base + c]));
    }
    // Upright faces along an outline. Corners below 30° are shaded smooth.
    wall(polygon, y0, y1, inward = false) {
        const p = clockwise(polygon);
        const side = inward ? -1 : 1;
        const normals = p.map(([x, z], i) => {
            const [nx, nz] = p[(i + 1) % p.length];
            const length = Math.hypot(nx - x, nz - z) || 1;
            return [((nz - z) / length) * side, (-(nx - x) / length) * side];
        });
        const blend = (a, b) => {
            if (a[0] * b[0] + a[1] * b[1] < 0.86) return a;
            const length = Math.hypot(a[0] + b[0], a[1] + b[1]);
            return [(a[0] + b[0]) / length, (a[1] + b[1]) / length];
        };
        for (let i = 0; i < p.length; i++) {
            const j = (i + 1) % p.length;
            const n0 = blend(normals[i], normals[(i + p.length - 1) % p.length]);
            const n1 = blend(normals[i], normals[j]);
            const a = this.vertex(p[i][0], y0, p[i][1], n0[0], 0, n0[1]);
            const b = this.vertex(p[j][0], y0, p[j][1], n1[0], 0, n1[1]);
            const c = this.vertex(p[j][0], y1, p[j][1], n1[0], 0, n1[1]);
            const d = this.vertex(p[i][0], y1, p[i][1], n0[0], 0, n0[1]);
            this.index.push(...(inward ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
        }
    }
    prism(polygon, y0, y1) {
        this.wall(polygon, y0, y1);
        this.face(polygon, y1, true);
        this.face(polygon, y0, false);
    }
    // A low wall that follows an outline, `width` wide on its inside.
    curb(polygon, width, y0, y1) {
        const outer = clockwise(polygon);
        const inner = inset(outer, width);
        this.wall(outer, y0, y1);
        this.wall(inner, y0, y1, true);
        for (let i = 0; i < outer.length; i++) {
            const j = (i + 1) % outer.length;
            const [a, b, c, d] = [outer[i], outer[j], inner[j], inner[i]].map(([x, z]) => this.vertex(x, y1, z, 0, 1, 0));
            this.index.push(a, c, b, a, d, c);
        }
    }
    // Thin posts along an outline, about `gap` apart.
    posts(polygon, gap, width, y0, y1) {
        const p = clockwise(polygon);
        for (let i = 0; i < p.length; i++) {
            const [x, z] = p[i];
            const [nx, nz] = p[(i + 1) % p.length];
            const length = Math.hypot(nx - x, nz - z);
            const count = Math.floor(length / gap);
            const [ux, uz] = [(nx - x) / length, (nz - z) / length];
            for (let k = 0; k < count; k++) {
                const at = ((k + 0.5) / count) * length;
                const [cx, cz] = [x + ux * at, z + uz * at];
                const w = width / 2;
                const corner = (s, t) => [cx + ux * w * s + uz * w * t, cz + uz * w * s - ux * w * t];
                this.wall([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], y0, y1);
            }
        }
    }
    build(twist = 0) {
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
        geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normal, 3));
        geometry.setIndex(this.index);
        return twist ? geometry.rotateY(T.MathUtils.degToRad(twist)) : geometry;
    }
}
