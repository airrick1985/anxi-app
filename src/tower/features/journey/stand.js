import * as T from 'three';

const { clamp, degToRad } = T.MathUtils;
const inside = 0.8; // metres from the balustrade
const eye = 1.55; // above the finished floor
export const wayOf = (bearing, out = new T.Vector3()) =>
    out.set(Math.sin(degToRad(bearing)), 0, -Math.cos(degToRad(bearing)));

// Where to stand on the balcony of a home for a view in one direction. The balustrade follows
// the outline of the unit in meta.json, so this needs nothing from the model. plants: the list
// of plants.json, to keep the eye out of a crown.
export function createStands({ units, model }, plants = []) {
    const tall = new Map();
    for (const [x, y, z, height, width, , floor] of plants) {
        if (!units.floor(floor) || floor < 2) continue;
        // Reaches eye level when it has grown for ten years.
        if (y + height * 1.2 < units.floor(floor).y + eye - 0.15) continue;
        if (!tall.has(floor)) tall.set(floor, []);
        tall.get(floor).push([x, z, width * 0.55]);
    }
    const way = new T.Vector3();

    // { position, bearing, square } or null when the home has no balustrade on that side. square:
    // the bearing straight over the balustrade there.
    function at({ floor, unitId }, bearing) {
        wayOf(bearing, way);
        const outline = units.outline(unitId, floor);
        const middle = units.center(unitId, floor);
        // Outline points run one way round. Its sign tells which side of an edge is outside.
        let area = 0;
        outline.forEach((a, i) => {
            const b = outline[(i + 1) % outline.length];
            area += a.x * b.z - b.x * a.z;
        });
        const turn = Math.sign(area);
        const near = tall.get(floor) ?? [];
        let best = null;
        outline.forEach((a, i) => {
            const b = outline[(i + 1) % outline.length];
            const length = Math.hypot(b.x - a.x, b.z - a.z);
            if (length < 0.6) return;
            const nx = (turn * (b.z - a.z)) / length;
            const nz = (-turn * (b.x - a.x)) / length;
            const facing = nx * way.x + nz * way.z;
            if (facing < 0.45) return;
            const count = Math.max(1, Math.round(length));
            for (let k = 0; k < count; k++) {
                const t = (k + 0.5) / count;
                const x = a.x + (b.x - a.x) * t - nx * inside;
                const z = a.z + (b.z - a.z) * t - nz * inside;
                const far = Math.hypot(x, z);
                if (far < 16) continue; // The side towards the core
                let score = 1.4 * facing + far / 40;
                // Close to the axis of the home, away from the corners of the rail.
                score -= 0.012 * Math.abs((x - middle.x) * way.z - (z - middle.z) * way.x);
                score -= 0.25 * clamp(1 - Math.min(t, 1 - t) * length, 0, 1);
                for (const [px, pz, radius] of near) {
                    const [dx, dz] = [px - x, pz - z];
                    const gap = Math.hypot(dx, dz) - radius;
                    if (gap < 0.5) score -= 1.5 * (1 - Math.max(0, gap));
                    // A crown in the middle of the picture. At the edges it frames the view.
                    const ahead = dx * way.x + dz * way.z;
                    const aside = Math.abs(dx * way.z - dz * way.x) - radius;
                    if (ahead > 0 && ahead < 9) score -= 0.5 * clamp(1 - aside / (0.4 + ahead * 0.35), 0, 1);
                }
                if (best && score <= best.score) continue;
                if (units.unitAt(x + nx * 5, z + nz * 5, floor)) continue;
                best = { score, x, z, square: T.MathUtils.radToDeg(Math.atan2(nx, -nz)) };
            }
        });
        if (!best) return null;
        const y = units.floor(floor).y + (model.floorState(floor)?.lift ?? 0) + eye;
        return { position: new T.Vector3(best.x, y, best.z), bearing, square: best.square };
    }
    // Falls back to the view straight out of the home.
    return (home, bearing) => at(home, bearing) ?? at(home, units.bearing(home.unitId, home.floor));
}
