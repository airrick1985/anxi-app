import * as T from 'three';

// What lies outside the picture need not be sent to the graphics chip. three.js judges an object by
// the ball around it, which for a storey, 80 m wide and 4 m high, is nearly the whole tower. After
// the ball, the box is asked as well.
const box = new T.Box3();
const inBall = T.Frustum.prototype.intersectsObject;
T.Frustum.prototype.intersectsObject = function (object) {
    if (!inBall.call(this, object)) return false;
    // Shapes that a shader or an instance moves about have no box worth asking.
    if (!object.userData.boxed) return true;
    const { geometry } = object;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    return this.intersectsBox(box.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld));
};

export function boxed(root) {
    root.traverse((object) => {
        if (object.isMesh && !object.isInstancedMesh && !object.isSkinnedMesh) object.userData.boxed = true;
    });
}

// Cuts a wide mesh into 2^depth pieces with the same number of triangles, so that those beside and
// behind the camera are left out, and nearly all of them in the shadow map. The pieces share the
// buffers of the mesh. The mesh keeps its name, its shape and its material for whoever looks at
// them, but only the pieces are drawn.
export function tile(mesh, depth) {
    const { geometry, material } = mesh;
    const { position } = geometry.attributes;
    const { array } = geometry.index;
    const count = array.length / 3;
    const middle = [0, 2].map((axis) => Float32Array.from({ length: count }, (_, t) => {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += position.getComponent(array[t * 3 + k], axis);
        return sum;
    }));
    const order = Uint32Array.from({ length: count }, (_, t) => t);
    const cuts = [];
    (function split(from, to, left) {
        if (!left) return cuts.push([from, to]);
        const part = order.subarray(from, to);
        const wide = middle.map((values) => {
            let low = Infinity;
            let high = -Infinity;
            for (const t of part) {
                low = Math.min(low, values[t]);
                high = Math.max(high, values[t]);
            }
            return high - low;
        });
        const along = middle[wide[0] > wide[1] ? 0 : 1];
        const half = (from + to) >> 1;
        const pivot = Float32Array.from(part, (t) => along[t]).sort()[half - from];
        const sides = [part.filter((t) => along[t] < pivot), part.filter((t) => along[t] === pivot), part.filter((t) => along[t] > pivot)];
        let at = 0;
        for (const side of sides) {
            part.set(side, at);
            at += side.length;
        }
        split(from, half, left - 1);
        split(half, to, left - 1);
    })(0, count, depth);
    const before = array.slice();
    order.forEach((t, i) => {
        for (let k = 0; k < 3; k++) array[i * 3 + k] = before[t * 3 + k];
    });
    geometry.index.needsUpdate = true;

    const point = new T.Vector3();
    for (const [from, to] of cuts) {
        const part = new T.BufferGeometry();
        part.setIndex(geometry.index);
        for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
        part.setDrawRange(from * 3, (to - from) * 3);
        part.boundingBox = new T.Box3();
        for (let i = from * 3; i < to * 3; i++) part.boundingBox.expandByPoint(point.fromBufferAttribute(position, array[i]));
        part.boundingSphere = part.boundingBox.getBoundingSphere(new T.Sphere());
        const piece = new T.Mesh(part, material);
        piece.name = `${mesh.name} tile`;
        for (const name of ['renderOrder', 'castShadow', 'receiveShadow', 'customDepthMaterial', 'onBeforeRender']) piece[name] = mesh[name];
        piece.userData.boxed = true;
        mesh.add(piece);
    }
    // No camera looks at this layer.
    mesh.layers.set(31);
}
