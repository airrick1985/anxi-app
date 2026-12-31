import * as T from 'three';
import { home } from './plan.js';

const { clamp, damp, degToRad, smoothstep } = T.MathUtils;
const { cos, sin, tan, abs, max, min } = Math;

// The camera over the open home: the drawing from straight above and the model from the side are
// one and the same move. Seen from very far with a very long lens the drawing has no perspective.
// az: degrees from the axis of the home that points away from the core, towards its +z.
export function createRig(app) {
    const poses = {
        plan: { el: 90, fov: 2 },
        doll: { el: 52, az: 32, fov: 26 },
    };
    const keys = ['x', 'z', 'az', 'el', 'size', 'fov'];
    const now = { x: 0, z: 0, az: 0, el: 0, size: 20, fov: 26 };
    const goal = { ...now };
    const free = { left: 0, right: 0, top: 0, bottom: 0 }; // CSS pixels kept clear
    let kind = 'doll';
    let zoom = 1; // of the visitor, on top of the fit
    let rate = 9;
    // What has to be in the picture: the home and its balcony.
    const points = home.terrace.flatMap(({ outline }) => outline).concat(home.indoor);
    const upright = () => app.stage.size.height > app.stage.size.width * 1.05;

    // Metres in the full height of the picture so that everything fits, and the middle of it.
    function fit(az, el) {
        const [a, e] = [degToRad(az), degToRad(el)];
        // To the right and up on the screen, on the plan of the home
        const [rx, rz] = [sin(a), -cos(a)];
        const [ux, uz] = [-cos(a) * sin(e), -sin(a) * sin(e)];
        let [r0, r1, u0, u1] = [Infinity, -Infinity, Infinity, -Infinity];
        for (const [x, z] of points) {
            const r = x * rx + z * rz;
            const u = x * ux + z * uz;
            r0 = min(r0, r); r1 = max(r1, r); u0 = min(u0, u); u1 = max(u1, u);
        }
        u1 += cos(e) * 2.4; // Walls and trees stand up from the floor
        const { width, height } = app.stage.size;
        const wide = max(120, width - free.left - free.right);
        const high = max(120, height - free.top - free.bottom);
        const share = kind === 'plan' ? 0.86 : 0.82;
        const scale = min((wide * (upright() ? 0.94 : share)) / (r1 - r0), (high * (kind === 'plan' ? 0.86 : 0.94)) / (u1 - u0));
        const [r, u] = [(r0 + r1) / 2, (u0 + u1) / 2 - cos(e) * 0.8];
        // Back from the screen to the floor
        const down = max(0.2, sin(e));
        return { size: height / scale, x: r * rx + (u / down) * -cos(a), z: r * rz + (u / down) * -sin(a) };
    }
    function aim(next, { instant = false, reset = true } = {}) {
        if (reset) {
            kind = next;
            zoom = 1;
            Object.assign(goal, poses[kind]);
            if (kind === 'plan') goal.az = upright() ? 0 : 90;
        }
        const { size, x, z } = fit(goal.az, goal.el);
        Object.assign(goal, { x, z, size: size * zoom });
        rate = 5;
        if (instant) Object.assign(now, goal);
    }
    const fitted = () => fit(goal.az, goal.el);
    function turn(daz, del) {
        if (kind === 'plan') return;
        // Behind the home stands the core: from there only its wall would be seen.
        goal.az = clamp(goal.az + daz, -100, 100);
        goal.el = clamp(goal.el + del, 24, 80);
        const { size, x, z } = fitted();
        Object.assign(goal, { x, z, size: size * zoom });
        rate = 20;
    }
    function scale(factor) {
        zoom = clamp(zoom * factor, 0.22, 1.15);
        goal.size = fitted().size * zoom;
        if (zoom > 0.98) { const { x, z } = fitted(); Object.assign(goal, { x, z }); }
        rate = 14;
    }
    // By pixels on the screen
    function pan(dx, dy) {
        const metres = goal.size / app.stage.size.height;
        const a = degToRad(goal.az);
        const e = degToRad(goal.el);
        const [r, u] = [-dx * metres, (dy * metres) / max(0.35, sin(e))];
        goal.x = clamp(goal.x + r * sin(a) - u * cos(a), 6, 36);
        goal.z = clamp(goal.z - r * cos(a) - u * sin(a), -13, 13);
        rate = 26;
    }
    function step(dt) {
        let moving = false;
        for (const key of keys) {
            if (abs(goal[key] - now[key]) > (key === 'fov' || key === 'size' ? 0.004 : 0.008)) {
                now[key] = damp(now[key], goal[key], rate, dt);
                moving = true;
            } else now[key] = goal[key];
        }
        return moving;
    }
    // Writes the camera. place: { matrix, bearing }.
    const spot = new T.Vector3();
    function write(shot, place) {
        const { width, height } = app.stage.size;
        const e = degToRad(now.el);
        const a = degToRad(now.az);
        const dist = now.size / 2 / tan(degToRad(now.fov / 2));
        spot.set(now.x + cos(a) * cos(e) * dist, 0.6 + sin(e) * dist, now.z + sin(a) * cos(e) * dist).applyMatrix4(place.matrix);
        shot.position.copy(spot);
        shot.yaw = place.bearing + now.az + 180;
        shot.pitch = -now.el;
        shot.fov = now.fov;
        shot.near = max(1, dist - 60);
        shot.x = (free.right - free.left) / 2;
        shot.y = (free.bottom - free.top) / 2;
        // How much of a drawing it is
        return { plan: smoothstep(now.el, 66, 88), width, height };
    }
    return { now, goal, free, aim, turn, scale, pan, step, write, get kind() { return kind; }, get zoom() { return zoom; } };
}
