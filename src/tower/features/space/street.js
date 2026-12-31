import * as T from 'three';

// app.pick() knows the building only, so a ray that meets the street first runs on through it
// and ends on a wall below ground. onStreet(hit, clientX, clientY) gives the hit the visitor
// sees: the same one, or a place on the street outside the plot.
export function createStreet({ camera, canvas, context, meta }) {
    const { ground = 0, siteOutline } = meta;
    const ray = new T.Raycaster();
    const pointer = new T.Vector2();
    const point = new T.Vector3();

    function onPlot(x, z) {
        let inside = false;
        for (let i = 0, k = siteOutline.length - 1; i < siteOutline.length; k = i++) {
            const [ax, az] = siteOutline[i];
            const [bx, bz] = siteOutline[k];
            if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
        }
        return inside;
    }
    return function onStreet(hit, clientX, clientY) {
        if (!hit || !siteOutline || !context.visible || hit.point.y > ground + 1) return hit;
        const box = canvas.getBoundingClientRect();
        pointer.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2);
        ray.setFromCamera(pointer, camera);
        const { origin, direction } = ray.ray;
        if (direction.y > -1e-3) return hit;
        // The street is nearly level: a few steps settle on its true height.
        let level = ground;
        let far = 0;
        for (let i = 0; i < 4; i++) {
            far = (level - origin.y) / direction.y;
            point.copy(direction).multiplyScalar(far).add(origin);
            level = context.heightAt(point.x, point.z);
        }
        if (far < 0 || far > hit.distance - 0.05 || onPlot(point.x, point.z)) return hit;
        return { point: point.clone(), normal: new T.Vector3(0, 1, 0), distance: far, object: null, node: null, floor: null, unitId: null };
    };
}
