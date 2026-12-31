import * as T from 'three';

export function createPick({ stage, model, units }) {
    const ray = new T.Raycaster();
    const pointer = new T.Vector2();
    const hits = [];

    function visible(object) {
        for (let o = object; o; o = o.parent) if (!o.visible) return false;
        return true;
    }
    // The first thing of the building under a point of the page, or null:
    // { point, normal, distance, object, node, floor, unitId }.
    // node is the named part, such as 'Floor_07'. floor and unitId are null where none applies.
    function pick(clientX, clientY, root = model.root) {
        const box = stage.canvas.getBoundingClientRect();
        pointer.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2);
        ray.setFromCamera(pointer, stage.camera);
        ray.near = stage.camera.near;
        hits.length = 0;
        ray.intersectObject(root, true, hits);
        for (const { point, distance, object, face } of hits) {
            if (object.userData.noPick || !visible(object)) continue;
            const node = model.partOf(object);
            const place = units.at(point);
            const floor = model.floorOf(node) ?? place.floor;
            return {
                point,
                normal: face ? face.normal.clone().transformDirection(object.matrixWorld) : new T.Vector3(0, 1, 0),
                distance,
                object,
                node,
                floor,
                unitId: floor === null ? null : units.unitAt(point.x, point.z, floor),
            };
        }
        return null;
    }
    return pick;
}
