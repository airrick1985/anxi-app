import * as T from 'three';
import { extendMaterial } from './materials.js';

const rad = Math.PI / 180;
const directions = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const maskSize = 512;
const reach = 0.8; // Railings and planters just outside an outline still belong to the unit

function inside(polygon, x, z) {
    let hit = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, zi] = polygon[i];
        const [xj, zj] = polygon[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
}
function distanceTo(polygon, x, z) {
    let best = Infinity;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [ax, az] = polygon[j];
        const dx = polygon[i][0] - ax;
        const dz = polygon[i][1] - az;
        const t = T.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
    return best;
}
function centroid(polygon) {
    let area = 0;
    let cx = 0;
    let cz = 0;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const cross = polygon[j][0] * polygon[i][1] - polygon[i][0] * polygon[j][1];
        area += cross;
        cx += (polygon[j][0] + polygon[i][0]) * cross;
        cz += (polygon[j][1] + polygon[i][1]) * cross;
    }
    return [cx / (3 * area), cz / (3 * area)];
}

// World position to floor and unit. JavaScript and the shaders read the same two tables:
// one row per floor, and a small picture of the unit outlines in the unrotated floor frame.
export function createUnits(meta) {
    const floors = [...meta.floors].sort((a, b) => a.y - b.y);
    const units = meta.units;
    const slab = meta.slab ?? 0.35; // A storey starts at the underside of its own floor slab
    const indexOfFloor = new Map(floors.map((f, i) => [f.n, i]));
    const indexOfUnit = new Map(units.map((u, i) => [u.id, i]));
    const centers = units.map((u) => centroid(u.polygon));
    const lifts = new Float32Array(floors.length);
    const table = new Float32Array(floors.length * 4); // bottom, top, cos, sin
    const plans = new Float32Array(floors.length); // layer in the mask, -1 without units

    // Floors with the same units share one layer.
    const layers = [];
    floors.forEach((f, i) => {
        const key = (f.units ?? []).filter((id) => indexOfUnit.has(id)).join();
        plans[i] = key ? (layers.includes(key) ? layers.indexOf(key) : layers.push(key) - 1) : -1;
        const angle = (f.twist ?? 0) * rad;
        table.set([f.y - slab, f.y + f.h - slab, Math.cos(angle), Math.sin(angle)], i * 4);
    });

    const frame = new T.Vector4(0, 0, 1, 1); // min x, min z, 1 / width, 1 / depth
    const texture = drawMask();

    function drawMask() {
        const xs = units.flatMap((u) => u.polygon.map((p) => p[0]));
        const zs = units.flatMap((u) => u.polygon.map((p) => p[1]));
        const pad = reach + 0.5;
        const [x0, x1] = xs.length ? [Math.min(...xs) - pad, Math.max(...xs) + pad] : [0, 1];
        const [z0, z1] = zs.length ? [Math.min(...zs) - pad, Math.max(...zs) + pad] : [0, 1];
        frame.set(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0));
        const depth = Math.max(1, layers.length);
        const data = new Uint8Array(maskSize * maskSize * depth);
        layers.forEach((key, layer) => {
            const present = key.split(',').map((id) => indexOfUnit.get(id));
            for (let row = 0; row < maskSize; row++) {
                const z = z0 + ((row + 0.5) / maskSize) * (z1 - z0);
                for (let column = 0; column < maskSize; column++) {
                    const x = x0 + ((column + 0.5) / maskSize) * (x1 - x0);
                    let found = present.find((i) => inside(units[i].polygon, x, z));
                    if (found === undefined) {
                        let nearest = reach;
                        for (const i of present) {
                            const d = distanceTo(units[i].polygon, x, z);
                            if (d < nearest) [nearest, found] = [d, i];
                        }
                    }
                    data[(layer * maskSize + row) * maskSize + column] = found === undefined ? 0 : found + 1;
                }
            }
        });
        const mask = new T.DataArrayTexture(data, maskSize, maskSize, depth);
        mask.format = T.RedFormat;
        mask.unpackAlignment = 1;
        mask.needsUpdate = true;
        return mask;
    }

    const floor = (n) => floors[indexOfFloor.get(n)];
    const unit = (id) => units[indexOfUnit.get(id)];
    const has = (id, n) => !!floor(n)?.units?.includes(id) && indexOfUnit.has(id);

    // Floor number at a height, or null. Raised floors are found where they are drawn.
    function floorAt(y) {
        for (let i = floors.length - 1; i >= 0; i--)
            if (y >= table[i * 4]) return y < table[i * 4 + 1] ? floors[i].n : null;
        return null;
    }
    function unitAt(x, z, n) {
        const i = indexOfFloor.get(n);
        if (i === undefined || plans[i] < 0) return null;
        const cos = table[i * 4 + 2];
        const sin = table[i * 4 + 3];
        const u = (x * cos - z * sin - frame.x) * frame.z;
        const v = (x * sin + z * cos - frame.y) * frame.w;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
        const row = plans[i] * maskSize + Math.floor(v * maskSize);
        const found = texture.image.data[row * maskSize + Math.floor(u * maskSize)];
        return found ? units[found - 1].id : null;
    }
    // point → { floor, unitId }, either may be null.
    function at(point) {
        const n = floorAt(point.y);
        return { floor: n, unitId: n === null ? null : unitAt(point.x, point.z, n) };
    }
    // [x, z] in the unrotated floor frame, `above` metres over the finished floor → world.
    function toWorld([x, z], n, above = 0, out = new T.Vector3()) {
        const i = indexOfFloor.get(n);
        const cos = table[i * 4 + 2];
        const sin = table[i * 4 + 3];
        return out.set(x * cos + z * sin, floors[i].y + lifts[i] + above, -x * sin + z * cos);
    }
    const outline = (id, n, above = 0) => unit(id).polygon.map((p) => toWorld(p, n, above));
    // Middle of the unit at half height.
    function center(id, n) {
        return toWorld(centers[indexOfUnit.get(id)], n, (floor(n).h - slab) / 2);
    }
    // Level direction from the core out through the unit, the way it looks.
    function outward(id, n) {
        const direction = toWorld(centers[indexOfUnit.get(id)], n);
        direction.y = 0;
        return direction.normalize();
    }
    // Compass bearing in degrees that the unit faces on that floor, twist included.
    function bearing(id, n) {
        const { x, z } = outward(id, n);
        return (Math.atan2(x, -z) / rad + 360) % 360;
    }
    const facing = (id, n) => directions[Math.round(bearing(id, n) / 45) % 8];
    // Keeps the lookup true while a floor is drawn `metres` above its place.
    function setLift(n, metres) {
        const i = indexOfFloor.get(n);
        const { y, h } = floors[i];
        lifts[i] = metres;
        table[i * 4] = y + metres - slab;
        table[i * 4 + 1] = y + metres + h - slab;
    }
    function floorLabel(n) {
        const f = floor(n);
        if (f?.label) return f.label;
        if (f?.kind === 'roof') return 'RF';
        return n < 0 ? 'B' + -n : n + 'F';
    }

    const uniforms = {
        towerFloors: { value: table },
        towerPlans: { value: plans },
        towerMask: { value: texture },
        towerFrame: { value: frame },
    };
    const count = floors.length;
    const functions = /* glsl */ `
        varying vec3 vTower;
        uniform vec4 towerFloors[${count}];
        uniform float towerPlans[${count}];
        uniform mediump sampler2DArray towerMask;
        uniform vec4 towerFrame;

        int towerFloorAt(float y) {
            int low = 0, high = ${count - 1};
            for (int i = 0; i < ${Math.ceil(Math.log2(Math.max(2, count)))}; i++) {
                int middle = (low + high + 1) / 2;
                if (y >= towerFloors[middle].x) low = middle;
                else high = middle - 1;
            }
            return y >= towerFloors[low].x && y < towerFloors[low].y ? low : -1;
        }
        int towerUnitAt(int row, vec2 plan) {
            if (towerPlans[row] < 0.) return -1;
            vec2 uv = (plan - towerFrame.xy) * towerFrame.zw;
            if (uv != clamp(uv, 0., 1.)) return -1;
            return int(textureLod(towerMask, vec3(uv, towerPlans[row]), 0.).r * 255. + .5) - 1;
        }
        `;
    // Variables that the statements passed to patchMaterial may read.
    const lookup = /* glsl */ `
        int towerFloor = towerFloorAt(vTower.y); // row in units.floors, -1 between floors
        int towerUnit = -1; // index in units.list, -1 for none
        vec2 towerPlan = vTower.xz; // metres in the unrotated floor frame
        if (towerFloor >= 0) {
            vec4 row = towerFloors[towerFloor];
            towerPlan = vec2(vTower.x * row.z - vTower.z * row.w, vTower.x * row.w + vTower.z * row.z);
            towerUnit = towerUnitAt(towerFloor, towerPlan);
        }`;
    function addLookup(shader) {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader =
            'varying vec3 vTower;\n' +
            shader.vertexShader.replace(
                '#include <project_vertex>',
                /* glsl */ `#include <project_vertex>
                vec4 towerPoint = vec4(transformed, 1.);
                #ifdef USE_INSTANCING
                    towerPoint = instanceMatrix * towerPoint;
                #endif
                vTower = (modelMatrix * towerPoint).xyz;`,
            );
        shader.fragmentShader =
            functions +
            shader.fragmentShader
                .replace('#include <color_fragment>', `#include <color_fragment>\n${lookup}\n// tower diffuse`)
                .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n// tower emissive');
    }
    // For any lit material (Lambert, Phong, Standard, Physical). `diffuse` and `emissive` are
    // GLSL statements that may change diffuseColor.rgb and totalEmissiveRadiance. Several
    // patches on one material run in the order in which they were added.
    function patchMaterial(material, key, { declare = '', diffuse = '', emissive = '', uniforms: own = {} }) {
        extendMaterial(material, 'tower', addLookup);
        extendMaterial(material, 'tower ' + key, (shader) => {
            Object.assign(shader.uniforms, own);
            shader.fragmentShader =
                declare +
                shader.fragmentShader
                    .replace('// tower diffuse', `${diffuse}\n// tower diffuse`)
                    .replace('// tower emissive', `${emissive}\n// tower emissive`);
        });
    }

    return {
        list: units, floors, slab, floor, unit, has, at, floorAt, unitAt, toWorld, outline, center, outward,
        bearing, facing, setLift, floorLabel, patchMaterial, indexOfFloor, indexOfUnit,
    };
}
