import * as T from 'three';
import { distance, home, inside } from './plan.js';

const { abs, max, min } = Math;
const margin = 0.13; // the old window frames stand on the glass line

// The real storey around the home. The model has simple rooms of its own behind the glass: for the
// home that is shown they are taken out, together with its windows, and only the new ones are seen.
// Nothing of the model is changed for good: the meshes get a shorter list of triangles and back.
export function createStorey(app) {
    const { model, units, context, sky, scene } = app;
    const cache = new Map();
    const swapped = new Map(); // mesh → its own geometry
    const deck = home.terrace[0].outline;
    const point = new T.Vector3();
    const turnBack = new T.Matrix4();
    let current = null;

    // Which triangles stay. walk: all but the inside of this home. solo: only what belongs to it.
    function sort(mesh, frame, storey) {
        const { geometry } = mesh;
        const { position } = geometry.attributes;
        const index = geometry.index?.array ?? Array.from({ length: position.count }, (_, i) => i);
        const matrix = turnBack.multiplyMatrices(frame, mesh.matrixWorld).clone();
        const places = new Float32Array(position.count * 3);
        const state = new Uint8Array(position.count); // 1 inside the glass, 2 on it, 0 outside
        for (let i = 0; i < position.count; i++) {
            point.fromBufferAttribute(position, i).applyMatrix4(matrix);
            places.set([point.x, point.y, point.z], i * 3);
            if (point.x < 4) continue;
            const within = inside(home.indoor, point.x, point.z);
            state[i] = distance(home.glass, point.x, point.z) < margin ? 2 : within ? 1 : 0;
        }
        const walk = [];
        const solo = [];
        const { outline } = storey;
        const stone = /stone|planter|soil/i.test(mesh.material.name ?? '');
        for (let i = 0; i < index.length; i += 3) {
            const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
            const y = (k) => places[k * 3 + 1];
            const [low, high] = [min(y(a), y(b), y(c)), max(y(a), y(b), y(c))];
            const upright = high - low > 0.02;
            const all = state[a] && state[b] && state[c];
            const deep = state[a] === 1 || state[b] === 1 || state[c] === 1;
            const [x, z] = [0, 2].map((n) => (places[a * 3 + n] + places[b * 3 + n] + places[c * 3 + n]) / 3);
            const within = x > 5.2 && inside(home.indoor, x, z);
            // Its rooms and its windows go, the slabs below and above stay, and so does a large
            // piece of floor that goes on outside.
            const between = low > -0.012 && high < storey.tall + 0.012;
            const gone = between && ((all && (deep || within || (!stone && (upright || low > 0.02)))) || (within && upright));
            if (gone) continue;
            walk.push(a, b, c);
            // Of the outside only the balcony: braces and columns that go through the storey would
            // stand in front of the rooms.
            if (low < 0.3 && high > storey.tall - 0.3) continue;
            // Ends of the bridges to the core
            if (x < 6.6 && !stone && (high > 0.05 || (!inside(deck, x, z) && distance(deck, x, z, true) > 0.2))) continue;
            if (low > -0.2 && high > 0.03 && home.braces.some((ring) => inside(ring, x, z))) continue;
            if (x > 5.2 && (inside(outline, x, z) || distance(outline, x, z, true) < 0.5) && low < storey.tall - 0.3) solo.push(a, b, c);
        }
        const make = (list) => {
            const next = new T.BufferGeometry();
            for (const [name, attribute] of Object.entries(geometry.attributes)) next.setAttribute(name, attribute);
            next.setIndex(position.count > 65535 ? new T.Uint32BufferAttribute(list, 1) : new T.Uint16BufferAttribute(list, 1));
            next.boundingSphere = geometry.boundingSphere;
            next.boundingBox = geometry.boundingBox;
            return next;
        };
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        return { walk: make(walk), solo: make(solo), cut: (index.length - walk.length) / 3 };
    }
    function prepare(place) {
        const key = `${place.floor}${place.unitId}`;
        if (cache.has(key)) return cache.get(key);
        const { floor, frame, outline, tall } = place;
        const list = new Map();
        model.floor(floor).traverse((mesh) => {
            if (mesh.isMesh) list.set(mesh, sort(mesh, frame, { outline, tall }));
        });
        // One home is kept: the way back from the balcony comes at once, memory stays small.
        for (const old of cache.values()) for (const set of old.values()) { free(set.walk); free(set.solo); }
        cache.clear();
        cache.set(key, list);
        return list;
    }
    // The attributes belong to the model, only the list of triangles is mine.
    function free(geometry) {
        for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name);
        geometry.dispose();
    }
    function restore() {
        for (const [mesh, geometry] of swapped) mesh.geometry = geometry;
        swapped.clear();
    }

    /* What else is drawn */

    const undo = [];
    const garden = { floor: 0, lift: 0, visible: true };
    function show(place, kind) {
        cull(false);
        end();
        current = { place, kind };
        for (const [mesh, set] of prepare(place)) {
            swapped.set(mesh, mesh.geometry);
            mesh.geometry = kind === 'walk' ? set.walk : set.solo;
        }
        if (kind !== 'solo') return;
        // By itself: no city, no other storey, a plain ground.
        for (const { n } of units.floors) {
            if (n === place.floor || !model.floorState(n)?.visible) continue;
            model.setVisible(n, false);
            undo.push(() => model.setVisible(n, true));
        }
        for (const [name, node] of model.parts) {
            if (/^(Floor|Basement)_/.test(name) || !node.visible) continue;
            node.visible = false;
            undo.push(() => { node.visible = true; });
        }
        app.emit('floor', garden); // It goes with the site
        // Creepers climb on the braces, which are left out.
        for (const name of ['Plants climber', 'Plants climber cut']) {
            const climbers = scene.getObjectByName(name);
            if (!climbers?.visible) continue;
            climbers.visible = false;
            undo.push(() => { climbers.visible = true; });
        }
        const { visible } = context;
        if (visible) context.setVisible(false);
        context.ground.visible = false;
        sky.dome.visible = false;
        const { background } = scene;
        undo.push(() => {
            scene.background = background;
            sky.dome.visible = true;
            context.ground.visible = !visible;
            if (visible) context.setVisible(true);
        });
    }
    function end() {
        restore();
        const alone = undo.length;
        while (undo.length) undo.pop()();
        if (alone) app.emit('floor', garden);
        current = null;
    }

    // From a room only the storeys next to it can be seen. The shadows still need all of them:
    // they are drawn in the same frame as the picture when something has moved.
    const hidden = [];
    let reach = 3;
    function cull(eyeInside) {
        for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
        hidden.length = 0;
        if (current?.kind !== 'walk' || !eyeInside || app.renderer.shadowMap.needsUpdate) return;
        for (const { n } of units.floors) {
            if (abs(n - current.place.floor) <= reach) continue;
            const node = model.floor(n);
            if (!node?.visible) continue;
            node.visible = false;
            hidden.push(node);
        }
    }
    function dispose() {
        end();
        cull(false);
        for (const list of cache.values()) for (const set of list.values()) { free(set.walk); free(set.solo); }
        cache.clear();
    }
    return { show, end, cull, dispose, get kind() { return current?.kind ?? null; } };
}
