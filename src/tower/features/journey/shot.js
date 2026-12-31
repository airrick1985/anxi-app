import * as T from 'three';

const { clamp, degToRad, lerp, radToDeg } = T.MathUtils;
const smooth = (t) => {
    const k = clamp(t, 0, 1);
    return k * k * (3 - 2 * k);
};
const way = new T.Vector3();
export const wrap = (degrees) => ((((degrees % 360) + 540) % 360) - 180);

// A camera without roll: place, compass bearing and pitch in degrees, lens, and the offset of
// the picture that the orbit view uses to keep clear of the panels.
export const createShot = () => ({ position: new T.Vector3(), yaw: 0, pitch: 0, fov: 50, near: 0.5, x: 0, y: 0 });

export function readShot(camera, shot) {
    camera.getWorldDirection(way);
    shot.position.copy(camera.position);
    shot.yaw = radToDeg(Math.atan2(way.x, -way.z));
    shot.pitch = radToDeg(Math.asin(clamp(way.y, -1, 1)));
    shot.fov = camera.fov;
    shot.near = camera.near;
    const offset = camera.view?.enabled ? camera.view : null;
    shot.x = offset?.offsetX ?? 0;
    shot.y = offset?.offsetY ?? 0;
    return shot;
}
export function writeShot(camera, shot, { width, height }) {
    camera.position.copy(shot.position);
    camera.rotation.set(degToRad(shot.pitch), -degToRad(shot.yaw), 0, 'YXZ');
    camera.fov = shot.fov;
    camera.near = shot.near;
    if (shot.x || shot.y) camera.setViewOffset(width, height, shot.x, shot.y, width, height);
    else {
        camera.clearViewOffset();
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
}

// The way between a view of the building and a place on its façade: round the tower at a
// distance, then straight in. k = 0 outside, 1 on the façade. `turns` keeps the sense of rotation
// while the ends move.
export function swoop(outside, inside, k, turns, out) {
    const { position: a } = outside;
    const { position: b } = inside;
    const near = (value, last) => (last === undefined ? value : value + 360 * Math.round((last - value) / 360));
    const from = radToDeg(Math.atan2(a.x, -a.z));
    turns.round = near(wrap(radToDeg(Math.atan2(b.x, -b.z)) - from), turns.round);
    turns.yaw = near(wrap(inside.yaw - outside.yaw), turns.yaw);
    const bearing = degToRad(from + turns.round * smooth(k / 0.72));
    const start = Math.hypot(a.x, a.z);
    const wide = lerp(start, Math.max(start * 0.6, 58), smooth(k / 0.6));
    const radius = lerp(wide, Math.hypot(b.x, b.z), smooth((k - 0.45) / 0.55));
    out.position.set(
        Math.sin(bearing) * radius,
        lerp(a.y, b.y, smooth((k - 0.05) / 0.7)),
        -Math.cos(bearing) * radius,
    );
    const turn = smooth(k);
    out.yaw = outside.yaw + turns.yaw * smooth((k - 0.08) / 0.92);
    out.pitch = lerp(outside.pitch, inside.pitch, turn);
    out.fov = lerp(outside.fov, inside.fov, turn);
    out.near = k > 0.4 ? Math.min(outside.near, inside.near) : outside.near;
    out.x = outside.x * (1 - turn);
    out.y = outside.y * (1 - turn);
    return out;
}
