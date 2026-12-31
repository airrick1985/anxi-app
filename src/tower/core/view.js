import * as T from 'three';

const { clamp, degToRad, lerp, radToDeg, smoothstep } = T.MathUtils;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const fields = ['x', 'y', 'z', 'az', 'el', 'dist', 'fov'];
const round = (value, digits) => Number(value.toFixed(digits));

// Orbit camera. az is the compass bearing of the camera seen from the target, el its height
// in degrees, dist in metres. A pose given to flyTo is { position, target, fov } or any mix of
// { target, az, el, dist, fov }. Whatever is left out stays as it is.
export function createView({ stage, state, bus, meta, units }) {
    const { camera, size, draw, animate } = stage;
    const { bounds, ground: street = 0 } = meta;
    const now = { x: 0, y: 0, z: 0, az: 0, el: 0, dist: 100, fov: 32 };
    const goal = { ...now };
    const target = new T.Vector3();
    const toward = new T.Vector3();
    const limits = {};
    const inset = { left: 0, right: 0, top: 0, bottom: 0 };
    const insetGoal = { ...inset };
    let active = true;
    let stop = null;
    let flight = null;
    let rate = 12;
    let lens = null;
    let touched = false;
    let saving = false;
    let shot = null; // the named view that the camera is on or flies to, until somebody moves it
    let placed = false; // the interface has said once how much room it takes

    function resetLimits() {
        Object.assign(limits, {
            minDist: 4,
            maxDist: bounds.height * 6,
            minEl: -40,
            maxEl: 89,
            minY: street + 1.3, // Eye level over the ground
            low: street,
            high: bounds.height + 10,
            radius: bounds.radius * 2,
        });
    }
    resetLimits();

    function resolve(pose, base = goal) {
        const out = { ...base };
        if (pose.target) [out.x, out.y, out.z] = pose.target.toArray?.() ?? pose.target;
        if (pose.position) {
            const [x, y, z] = pose.position.toArray?.() ?? pose.position;
            const dx = x - out.x;
            const dy = y - out.y;
            const dz = z - out.z;
            out.dist = Math.max(0.01, Math.hypot(dx, dy, dz));
            out.el = radToDeg(Math.asin(dy / out.dist));
            if (Math.hypot(dx, dz) > 1e-3) out.az = radToDeg(Math.atan2(dx, -dz));
        }
        for (const key of ['az', 'el', 'dist', 'fov']) if (pose[key] !== undefined) out[key] = pose[key];
        return out;
    }
    function poseOf(p) {
        const e = degToRad(p.el);
        const a = degToRad(p.az);
        const level = p.dist * Math.cos(e);
        return {
            position: [
                round(p.x + level * Math.sin(a), 2),
                round(p.y + p.dist * Math.sin(e), 2),
                round(p.z - level * Math.cos(a), 2),
            ],
            target: [round(p.x, 2), round(p.y, 2), round(p.z, 2)],
            fov: round(p.fov, 1),
        };
    }
    const pose = () => poseOf(now);
    const kept = (p) => fields.map((key) => round(p[key], key === 'fov' ? 1 : 2));
    // Where the camera comes to rest if nobody interferes: the pose, and the value of the state
    // `cam` that belongs to it. Without a movement that is where it stands.
    function heading() {
        const end = flight?.to ?? goal;
        return { pose: poseOf(end), cam: touched ? kept(end) : state.get('cam') };
    }
    function confine(p) {
        p.el = clamp(p.el, limits.minEl, limits.maxEl);
        p.dist = clamp(p.dist, limits.minDist, limits.maxDist);
        p.y = clamp(p.y, limits.low, limits.high);
        const off = Math.hypot(p.x, p.z);
        if (off > limits.radius) {
            p.x *= limits.radius / off;
            p.z *= limits.radius / off;
        }
    }

    // The part of the screen that panels leave free, and how much further the camera steps back to
    // fit the same picture into it.
    function roomIn(margins) {
        const { width, height } = size;
        const free = {
            width: Math.max(width * 0.3, width - margins.left - margins.right),
            height: Math.max(height * 0.3, height - margins.top - margins.bottom),
        };
        free.fit = Math.max(height / free.height, (0.74 * height) / free.width, 1);
        return free;
    }
    // Low angles would put the camera under the ground.
    const lowest = (p, d) => radToDeg(Math.asin(clamp((limits.minY - p.y) / d, -1, 1)));
    // Near the horizon keep the lens level and shift the picture instead of tilting, so that
    // upright edges stay upright, as in architectural photography.
    const tiltOf = (el) => el * smoothstep(Math.abs(radToDeg(el)), 10, 22);

    // Where points lie on the screen, in pixels from the target, for a pose at the real distance d.
    // Returns { left, right, low, high }. Only the first `wide` points count for the sides.
    function extent(points, p, d, { height }, wide = points.length) {
        const el = degToRad(Math.max(p.el, lowest(p, d)));
        const az = degToRad(p.az);
        const tilt = tiltOf(el);
        const [sa, ca, st, ct] = [Math.sin(az), Math.cos(az), Math.sin(tilt), Math.cos(tilt)];
        const eye = [p.x + d * sa * Math.cos(el), p.y + d * Math.sin(el), p.z - d * ca * Math.cos(el)];
        const lens = height / 2 / Math.tan(degToRad(p.fov / 2));
        const middle = -Math.tan(el - tilt) * lens;
        const out = { left: Infinity, right: -Infinity, low: Infinity, high: -Infinity };
        points.forEach(({ x, y, z }, i) => {
            const [dx, dy, dz] = [x - eye[0], y - eye[1], z - eye[2]];
            const level = -sa * dx + ca * dz;
            const depth = Math.max(0.5, level * ct - dy * st);
            const up = ((level * st + dy * ct) / depth) * lens - middle;
            out.low = Math.min(out.low, up);
            out.high = Math.max(out.high, up);
            if (i >= wide) return;
            const across = ((-ca * dx - sa * dz) / depth) * lens;
            out.left = Math.min(out.left, across);
            out.right = Math.max(out.right, across);
        });
        return out;
    }
    const shotOf = ({ x, y, z, az, el, dist, fov }) => ({ target: [x, y, z], az, el, dist, fov });
    // The pose that fills the free part of the screen with these points: direction and lens as
    // given, distance and target found. snug: share of the room that they take. steady: the target
    // stays over its place on the ground, for a building that is walked round.
    function frame(points, pose, { snug = 0.9, steady = false, wide } = {}) {
        const p = resolve(pose);
        const room = roomIn(insetGoal);
        const { height } = size;
        const lens = height / 2 / Math.tan(degToRad(p.fov / 2));
        for (let i = 0; i < 12; i++) {
            const d = p.dist * room.fit;
            const { left, right, low, high } = extent(points, p, d, size, wide);
            const [el, az] = [degToRad(p.el), degToRad(p.az)];
            const up = (((low + high) / 2) * d) / lens;
            const across = (((left + right) / 2) * d) / lens;
            if (steady) p.y += up / Math.cos(el);
            else {
                const back = up * Math.sin(tiltOf(el));
                p.x += -Math.cos(az) * across - Math.sin(az) * back;
                p.y += up * Math.cos(tiltOf(el));
                p.z += -Math.sin(az) * across + Math.cos(az) * back;
            }
            const broad = steady ? 2 * Math.max(-left, right) : right - left;
            p.dist *= Math.max((high - low) / room.height, broad / room.width) / snug;
        }
        return shotOf(p);
    }
    // A shot of the whole tower, in meta.views or in the guided tour, is composed for a bare screen.
    // Here it fills what is free of the one in use, the plot with it, though a narrow screen may cut
    // the plot at the sides. Any other shot stays as it is.
    const plain = { width: 1920, height: 1080 };
    const tower = units.floors.filter(({ units: list }, i) => list?.length && i % 3 === 0)
        .flatMap(({ n, units: list }) => list.flatMap((id) => units.outline(id, n)));
    const crown = units.floors.findLast(({ units: list }) => list?.length);
    if (crown) tower.push(...crown.units.flatMap((id) => units.outline(id, crown.n, bounds.height - crown.y)));
    const plot = (meta.siteOutline ?? []).map(([x, z]) => ({ x, y: street, z }));
    function compose(pose, least = 0) {
        const p = resolve(pose);
        if (!tower.length || Math.hypot(p.x, p.z) > 5 || Math.abs(p.y - bounds.height / 2) > 12) return shotOf(p);
        const { left, right, low, high } = extent(tower, p, p.dist, plain);
        if (Math.max(-left, right) > plain.width / 2 || Math.max(-low, high) > plain.height / 2) return shotOf(p);
        const full = frame([...tower, ...plot], shotOf(p), { snug: 0.94, steady: true, wide: tower.length });
        return full.dist < p.dist * least ? { ...shotOf(p), dist: p.dist * least } : full;
    }

    function apply() {
        if (!active) return;
        const { width, height } = size;
        // Fit the picture into the part of the screen that the panels leave free.
        const d = now.dist * roomIn(inset).fit;
        target.set(now.x, now.y, now.z);
        const el = degToRad(Math.max(now.el, lowest(now, d)));
        const az = degToRad(now.az);
        camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
        camera.position.multiplyScalar(d).add(target);
        const tilt = tiltOf(el);
        toward.set(-Math.sin(az) * Math.cos(tilt), -Math.sin(tilt), Math.cos(az) * Math.cos(tilt));
        camera.lookAt(toward.add(camera.position));
        camera.fov = lens ?? now.fov;
        const shift = (Math.tan(el - tilt) / Math.tan(degToRad(camera.fov / 2))) * (height / 2);
        camera.near = clamp((d - bounds.radius) * 0.05, 0.1, 2);
        camera.setViewOffset(
            width,
            height,
            (inset.right - inset.left) / 2,
            (inset.bottom - inset.top) / 2 + shift,
            width,
            height,
        );
    }

    function finish(done) {
        const { resolve: settle } = flight;
        flight = null;
        settle(done);
    }
    function step(dt) {
        let moving = false;
        if (flight) {
            flight.t = Math.min(1, flight.t + dt / flight.duration);
            const t = flight.t;
            const k = t * t * t * (t * (6 * t - 15) + 10);
            for (const key of fields) now[key] = lerp(flight.from[key], flight.to[key], k);
            // Distances feel even when they change by ratio. Long turns swing out a little.
            now.dist = Math.exp(lerp(Math.log(flight.from.dist), Math.log(flight.to.dist), k));
            now.dist *= 1 + flight.swing * Math.sin(Math.PI * k);
            Object.assign(goal, now);
            if (t === 1) {
                Object.assign(now, flight.to);
                Object.assign(goal, flight.to);
                finish(true);
            } else moving = true;
        } else {
            const k = 1 - Math.exp(-dt * rate);
            for (const key of fields) {
                const gap = goal[key] - now[key];
                if (Math.abs(gap) > 1e-3) {
                    now[key] += gap * k;
                    moving = true;
                } else now[key] = goal[key];
            }
        }
        const slide = 1 - Math.exp(-dt * 10);
        for (const side in inset) {
            const gap = insetGoal[side] - inset[side];
            if (Math.abs(gap) > 0.5) {
                inset[side] += gap * slide;
                moving = true;
            } else inset[side] = insetGoal[side];
        }
        apply();
        bus.emit('camera');
        if (!moving) {
            stop = null;
            if (touched) save();
            return false;
        }
        return true;
    }
    function wake() {
        if (!stop) stop = animate(step);
    }
    // Put the exact view into the link once the camera has come to rest.
    function save() {
        touched = false;
        saving = true;
        state.set('cam', kept(goal));
        saving = false;
    }

    // Resolves true on arrival, false when a gesture or another flight takes over.
    // duration in milliseconds, by default longer for larger moves. The shots of the guided tour
    // are composed for the screen in use; an exact place, { position }, is not.
    function flyTo(next, { duration, keep = true } = {}) {
        if (flight) finish(false);
        shot = null;
        const to = !next.position && state.get('tour') ? resolve(compose(next, 0.75)) : resolve(next);
        const from = { ...now };
        to.az = from.az + ((((to.az - from.az) % 360) + 540) % 360) - 180;
        const turn = Math.abs(to.az - from.az);
        const travel = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
        const zoom = Math.abs(Math.log(to.dist / from.dist));
        const natural = clamp(700 + turn * 7 + travel * 6 + zoom * 260, 900, 2600);
        const ms = duration ?? natural;
        touched = keep;
        if (ms <= 0 || reducedMotion.matches || !active) {
            Object.assign(now, to);
            Object.assign(goal, to);
            wake();
            return Promise.resolve(true);
        }
        return new Promise((settle) => {
            flight = { from, to, t: 0, duration: ms / 1000, swing: turn > 60 ? (turn - 60) / 600 : 0, resolve: settle };
            wake();
        });
    }
    const presets = meta.views;
    const preset = (id) => presets.find((view) => view.id === id);
    function fly(id, options) {
        state.set('cam', null);
        const arrival = flyTo(compose(preset(id)), { ...options, keep: false });
        shot = id;
        return arrival;
    }
    let arriving = Promise.resolve(true);
    // Fly to one of meta.views.
    function go(id, options) {
        if (!preset(id)) return Promise.resolve(false);
        if (state.get('view') === id) return fly(id, options);
        state.set('view', id);
        return arriving;
    }

    function take(speed) {
        if (flight) finish(false);
        shot = null;
        rate = speed;
        touched = true;
        wake();
    }
    // Turn by degrees.
    function rotate(daz, del, speed = 26) {
        goal.az += daz;
        goal.el += del;
        take(speed);
        confine(goal);
    }
    // Multiply the distance, below 1 comes closer.
    function zoom(factor, speed = 12) {
        goal.dist *= factor;
        take(speed);
        confine(goal);
    }
    // Move the target by screen pixels.
    function pan(dx, dy, speed = 26) {
        const scale = (2 * goal.dist * Math.tan(degToRad((lens ?? now.fov) / 2))) / size.height;
        const a = degToRad(now.az);
        const e = degToRad(now.el);
        const right = -dx * scale;
        const up = dy * scale;
        goal.x += -Math.cos(a) * right - Math.sin(a) * Math.sin(e) * up;
        goal.y += Math.cos(e) * up;
        goal.z += -Math.sin(a) * right + Math.cos(a) * Math.sin(e) * up;
        take(speed);
        confine(goal);
    }
    // Come closer to a point of the model.
    const focus = (point) => flyTo({ target: point, dist: clamp(goal.dist * 0.45, 14, goal.dist) });

    // Hands the camera to a feature. It then sets stage.camera itself and calls draw().
    function release() {
        if (flight) finish(false);
        active = false;
        camera.clearViewOffset();
        camera.aspect = size.width / size.height;
        camera.updateProjectionMatrix();
        bus.emit('orbit', false);
    }
    // Takes it back. { fly: true } returns from where the camera is now instead of cutting.
    function resume({ fly: flying = false } = {}) {
        if (active) return Promise.resolve(true);
        active = true;
        bus.emit('orbit', true);
        const back = { ...goal };
        if (!flying) {
            Object.assign(now, back);
            wake();
            return Promise.resolve(true);
        }
        camera.getWorldDirection(toward);
        const depth = Math.max(4, Math.hypot(camera.position.x, camera.position.z));
        const start = resolve(
            { position: camera.position, target: toward.multiplyScalar(depth).add(camera.position), fov: camera.fov },
            now,
        );
        Object.assign(now, start);
        return flyTo(back, { keep: false });
    }
    // Margins in CSS pixels that panels cover.
    function setInset(next) {
        Object.assign(insetGoal, next);
        // A named view is composed again for the room that is left.
        if (shot) {
            const { target: [, y], dist } = compose(preset(shot));
            Object.assign(flight?.to ?? goal, { y, dist });
        }
        if (!placed) {
            Object.assign(now, goal);
            Object.assign(inset, insetGoal);
            placed = true;
        }
        wake();
    }
    // A fixed field of view in degrees that overrides the pose, null to end.
    function setLens(fov) {
        lens = fov;
        apply();
        draw();
    }

    state.define('view', {
        initial: presets[0].id,
        parse: (id) => (preset(id) ? id : undefined),
    });
    state.define('cam', {
        format: (values) => values.join(','),
        parse(text) {
            const values = text.split(',').map(Number);
            return values.length === fields.length && values.every(Number.isFinite) ? values : undefined;
        },
    });
    const custom = (values) => Object.fromEntries(fields.map((key, i) => [key, values[i]]));
    const fromFields = ({ x, y, z, ...rest }) => ({ target: [x, y, z], ...rest });
    Object.assign(goal, resolve(preset(state.get('view'))));
    if (state.get('cam')) Object.assign(goal, custom(state.get('cam')));
    else shot = state.get('view');
    Object.assign(now, goal);
    state.watch('view', (id) => { arriving = fly(id); }, { now: false });
    state.watch(
        'cam',
        (values) => {
            if (values && !saving) flyTo(fromFields(custom(values)), { keep: false });
        },
        { now: false },
    );
    bus.on('resize', () => {
        apply();
        draw();
    });
    reducedMotion.addEventListener('change', wake);
    apply();

    return {
        presets, limits, resetLimits, pose, heading, frame, flyTo, go, rotate, zoom, pan, focus, release, resume, setInset, setLens,
        get active() { return active; },
        get flying() { return !!flight; },
        get lens() { return lens; },
        // Free width and height in pixels, and how much further than its pose the camera stands.
        get room() { return roomIn(insetGoal); },
        get azimuth() { return ((now.az % 360) + 360) % 360; },
        get elevation() { return now.el; },
        get distance() { return now.dist; },
    };
}
