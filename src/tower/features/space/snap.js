import * as T from 'three';

const found = new WeakMap();
const folded = 25; // degrees between two faces that make an edge
const straight = -Math.cos((folded * Math.PI) / 180);

// The visible edges of a geometry, two ends of three numbers each, and which ends are corners
// rather than joints of a curve.
function edgesOf(geometry) {
    if (found.has(geometry)) return found.get(geometry);
    const ends = new T.EdgesGeometry(geometry, folded).attributes.position.array;
    const corners = new Uint8Array(ends.length / 3);
    const joints = new Map();
    const keys = new Array(corners.length);
    for (let k = 0; k < corners.length; k++) {
        const at = k * 3;
        const other = (k ^ 1) * 3;
        const way = [0, 1, 2].map((i) => ends[other + i] - ends[at + i]);
        const long = Math.hypot(...way) || 1;
        const key = (keys[k] = [0, 1, 2].map((i) => Math.round(ends[at + i] * 5000)).join());
        if (!joints.has(key)) joints.set(key, []);
        joints.get(key).push(way.map((value) => value / long));
    }
    for (let k = 0; k < corners.length; k++) {
        const ways = joints.get(keys[k]);
        corners[k] = ways.length !== 2 || ways[0].reduce((sum, value, i) => sum + value * ways[1][i], 0) > straight ? 1 : 0;
    }
    const edges = { ends, corners };
    found.set(geometry, edges);
    return edges;
}

// snap(hit, clientX, clientY, reach, out) moves a picked point to a corner or an edge of the same
// part when one lies within reach pixels and can be seen. Returns 'corner', 'edge' or null.
export function createSnap({ camera, canvas, model }) {
    const matrix = new T.Matrix4();
    const ray = new T.Raycaster();
    const eye = new T.Vector3();
    const point = new T.Vector3();

    function hosts({ object, node }) {
        const list = object.isInstancedMesh ? [] : [object];
        model.node(node)?.traverse((mesh) => {
            if (mesh !== object && mesh.isMesh && !mesh.isInstancedMesh && mesh.material.name.includes('stone_white')) list.push(mesh);
        });
        return list;
    }
    return function snap(hit, clientX, clientY, reach, out) {
        const box = canvas.getBoundingClientRect();
        const x = clientX - box.left;
        const y = clientY - box.top;
        const meshes = hosts(hit);
        const options = [];
        const depth = -point.copy(hit.point).applyMatrix4(camera.matrixWorldInverse).z;
        for (const mesh of meshes) {
            const { ends, corners } = edgesOf(mesh.geometry);
            matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
            const e = matrix.elements;
            for (let i = 0; i < ends.length; i += 6) {
                const aw = e[3] * ends[i] + e[7] * ends[i + 1] + e[11] * ends[i + 2] + e[15];
                const bw = e[3] * ends[i + 3] + e[7] * ends[i + 4] + e[11] * ends[i + 5] + e[15];
                if (aw <= 0 || bw <= 0) continue;
                const ax = (((e[0] * ends[i] + e[4] * ends[i + 1] + e[8] * ends[i + 2] + e[12]) / aw + 1) * box.width) / 2 - x;
                const bx = (((e[0] * ends[i + 3] + e[4] * ends[i + 4] + e[8] * ends[i + 5] + e[12]) / bw + 1) * box.width) / 2 - x;
                if (Math.min(ax, bx) > reach || Math.max(ax, bx) < -reach) continue;
                const ay = ((1 - (e[1] * ends[i] + e[5] * ends[i + 1] + e[9] * ends[i + 2] + e[13]) / aw) * box.height) / 2 - y;
                const by = ((1 - (e[1] * ends[i + 3] + e[5] * ends[i + 4] + e[9] * ends[i + 5] + e[13]) / bw) * box.height) / 2 - y;
                if (Math.min(ay, by) > reach || Math.max(ay, by) < -reach) continue;
                const add = (share, away, kind) => {
                    // Back from the picture to the edge itself.
                    const t = share / bw / ((1 - share) / aw + share / bw);
                    if (away > reach || Math.abs(aw + (bw - aw) * t - depth) > 2.5) return;
                    options.push({ mesh, i, t, kind, score: kind === 'corner' ? away : away + reach });
                };
                if (corners[i / 3]) add(0, Math.hypot(ax, ay), 'corner');
                if (corners[i / 3 + 1]) add(1, Math.hypot(bx, by), 'corner');
                const long = (bx - ax) ** 2 + (by - ay) ** 2;
                const share = long ? Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / long)) : 0;
                add(share, Math.hypot(ax + (bx - ax) * share, ay + (by - ay) * share) * 1.3, 'edge');
            }
        }
        options.sort((a, b) => a.score - b.score);
        eye.setFromMatrixPosition(camera.matrixWorld);
        for (const { mesh, i, t, kind } of options.slice(0, 8)) {
            const { ends } = edgesOf(mesh.geometry);
            point.set(...[0, 1, 2].map((k) => ends[i + k] + (ends[i + 3 + k] - ends[i + k]) * t)).applyMatrix4(mesh.matrixWorld);
            const distance = point.distanceTo(eye);
            ray.set(eye, ray.ray.direction.subVectors(point, eye).normalize());
            ray.near = camera.near;
            ray.far = distance - 0.05 - distance * 0.0004;
            if (ray.intersectObjects(meshes, false).length) continue;
            out.copy(point);
            return kind;
        }
        return null;
    };
}
