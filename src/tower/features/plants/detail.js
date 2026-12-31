import * as T from 'three';
import { shapes } from './shapes.js';
import { turns } from './atlas.js';

// The cut-out depth of the plants goes before everything else, so that what they hide is not painted.
export function order(cut, shade) {
    cut.renderOrder = -2;
    shade.renderOrder = -1;
}
const names = ['plantAt', 'plantSize', 'plantLean', 'plantBloom', 'plantLook'];

// Plants that are large on the screen are drawn in their full shape, the others as pictures.
// Runs before a frame in which the camera or the plants have moved.
//   mark: attribute with one number a plant, 1 for the full shape
//   sharp: height on the screen in pixels up to which a picture is good enough, { tree, shrub }
//   budget: triangles for the full shapes together
//   materials: { cut, shade }, see foliage.js
export function createDetail(app, { plants, kinds, shape, materials, mark, sharp, budget, uniforms }) {
    const { camera } = app;
    const { count, kind, plantAt, plantSize } = plants;
    const group = new T.Group();
    const meshes = new Map();
    for (const form of new Set(kinds.map((one) => one.form))) {
        const geometry = shape(form);
        const triangles = geometry.index.count / 3;
        const room = Math.min(Math.floor(budget / triangles), kinds.reduce((sum, one) => sum + (one.form === form ? one.count : 0), 0));
        for (const name of names) geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(T.DynamicDrawUsage));
        geometry.instanceCount = 0;
        const [mesh, cut] = [materials.shade, materials.cut].map((material) => new T.Mesh(geometry, material));
        mesh.name = `Plants ${form}`;
        cut.name = `Plants ${form} cut`;
        order(cut, mesh);
        for (const one of [mesh, cut]) {
            one.frustumCulled = false;
            one.receiveShadow = true;
            one.visible = false;
            one.userData.noPick = true;
            group.add(one);
        }
        meshes.set(form, { mesh, cut, geometry, triangles, room, used: 0 });
    }
    const beds = kinds.map(({ form }) => ({ bed: meshes.get(form), limit: shapes[form].sides ? sharp.tree : sharp.shrub }));

    const scores = new Float32Array(count);
    const near = new Uint8Array(count);
    const turn = new Float32Array(count);
    const view = new T.Matrix4();
    const seen = new T.Matrix4();
    const frustum = new T.Frustum();
    const ball = new T.Sphere();
    let stale = true;
    let lens = 0;

    function update() {
        camera.updateMatrixWorld();
        view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        // As at rest, or plants would change shape when a slow machine draws movement smaller.
        const pixels = Math.round(app.stage.size.height * app.stage.fullRatio);
        if (!stale && lens === pixels && view.equals(seen)) return;
        stale = false;
        lens = pixels;
        seen.copy(view);
        frustum.setFromProjectionMatrix(view);
        const floors = uniforms.plantFloors.value;
        const grown = uniforms.plantGrowth.value;
        const place = camera.matrixWorld.elements;
        const [ex, ey, ez] = [place[12], place[13], place[14]];
        const scale = (camera.projectionMatrix.elements[5] * pixels) / 2;

        // How far each plant is beyond the limit of its picture. A plant that is already drawn in
        // full stays so a little longer, or it would flicker at the limit.
        for (let i = 0; i < count; i++) {
            const at = i * 4;
            const floor = floors[plantSize[at + 3]];
            scores[i] = 0;
            if (floor.y < 0.5) continue;
            const tall = Math.min(plantSize[at] * grown.x, plantSize[at + 2]);
            const x = plantAt[at];
            const y = plantAt[at + 1] + floor.x + tall / 2;
            const z = plantAt[at + 2];
            const distance = Math.hypot(x - ex, y - ey, z - ez);
            const score = ((scale * tall) / distance / beds[kind[i]].limit) * (near[i] ? 1.18 : 1);
            if (score < 1) continue;
            ball.center.set(x, y, z);
            ball.radius = Math.max(tall, plantSize[at + 1] * grown.y) * 0.75;
            if (frustum.intersectsSphere(ball)) scores[i] = score;
        }
        // Raise the bar until the rest fits.
        let bar = 1;
        for (let tries = 0; tries < 40; tries++, bar *= 1.12) {
            let sum = 0;
            for (let i = 0; i < count; i++) if (scores[i] >= bar) sum += beds[kind[i]].bed.triangles;
            if (sum <= budget) break;
        }
        let changed = false;
        for (let i = 0; i < count; i++) {
            const on = scores[i] >= bar ? 1 : 0;
            if (on === near[i]) continue;
            near[i] = on;
            changed = true;
            // Seen from here the full shape shows the same side as its picture.
            if (on) turn[i] = turns[Math.floor(plants.plantLean[i * 4 + 2] * turns.length)] + Math.atan2(ex - plantAt[i * 4], ez - plantAt[i * 4 + 2]);
        }
        if (!changed) return;
        for (const bed of meshes.values()) bed.used = 0;
        for (let i = 0; i < count; i++) {
            mark.array[i] = 0;
            const { bed } = beds[kind[i]];
            if (!near[i] || bed.used === bed.room) continue;
            mark.array[i] = 1;
            for (const name of names) {
                const from = plants[name];
                const { array } = bed.geometry.attributes[name];
                for (let k = 0; k < 4; k++) array[bed.used * 4 + k] = from[i * 4 + k];
            }
            bed.geometry.attributes.plantAt.array[bed.used * 4 + 3] = turn[i];
            bed.used++;
        }
        mark.needsUpdate = true;
        for (const { mesh, cut, geometry, used } of meshes.values()) {
            mesh.visible = cut.visible = used > 0;
            geometry.instanceCount = used;
            if (used) for (const name of names) geometry.attributes[name].needsUpdate = true;
        }
    }
    return { group, update, touch: () => { stale = true; } };
}
