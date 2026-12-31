import * as T from 'three';
import { createStands } from '../journey/stand.js';
import { createShot, readShot, swoop, wrap, writeShot } from '../journey/shot.js';
import { createSurvey } from '../journey/survey.js';
import { build, slots } from './build.js';
import { createLightmap } from './lightmap.js';
import { createOverlay } from './overlay.js';
import { areas, home, inside, layout, pieces } from './plan.js';
import { createRig } from './rig.js';
import { createStorey } from './storey.js';
import { createSurface, schemes } from './surface.js';
import { createWalk } from './walk.js';

const { clamp, damp, degToRad, lerp, radToDeg, smoothstep } = T.MathUtils;
const { abs, atan2, cos, sin, hypot, max, min, PI } = Math;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const eye = 1.55;
const pace = 1.2; // metres per second on the pads and keys
const ease = (t) => t * t * (3 - 2 * t);
const breathe = () => new Promise((resolve) => setTimeout(resolve));
const paper = new T.Color('#EAE7E1');
const dark = new T.Color('#1C2836');

// One home from the inside. Made when it is opened for the first time and kept for the next.
export async function createSession(app, { leave }) {
    const { camera, light, model, scene, sky, state, units, view } = app;
    const { size } = app.stage;

    /* What is drawn */

    const slab = units.slab;
    const residential = units.floors.find(({ n }) => units.list.some(({ id }) => units.has(id, n)) && n > 0);
    const tall = residential.h - slab;
    const maps = createLightmap();
    const made = build(tall);
    await breathe();
    const surface = createSurface(app, { maps, slots: slots.first + made.cuts.length, tags: made.pillars + 1 });
    const solid = new T.Mesh(made.solid, surface.solid);
    const pane = new T.Mesh(made.pane, surface.pane);
    solid.customDepthMaterial = surface.depth;
    solid.castShadow = solid.receiveShadow = true;
    pane.renderOrder = 3;
    const ring = new T.Mesh(new T.RingGeometry(0.15, 0.19, 40).rotateX(-PI / 2), new T.MeshBasicMaterial({ color: '#fff', transparent: true, depthWrite: false, toneMapped: false }));
    ring.visible = false;
    ring.renderOrder = 4;
    // By itself the home hides the plants of its neighbour on the same storey: these faces fill
    // the depth in front of them and paint nothing.
    const shade = new T.Mesh(
        new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([
            4.9, -40, -90, 4.9, 60, -90, 4.9, 60, 90, 4.9, -40, -90, 4.9, 60, 90, 4.9, -40, 90,
            -90, 9, -90, 4.9, 9, -90, 4.9, 9, 90, -90, 9, -90, 4.9, 9, 90, -90, 9, 90,
        ], 3)),
        new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide }),
    );
    shade.renderOrder = -3;
    shade.frustumCulled = false;
    shade.visible = false;
    const group = new T.Group();
    group.name = 'Interior';
    group.visible = false;
    group.userData.noPick = true;
    group.add(solid, pane, ring, shade);
    scene.add(group);
    const storey = createStorey(app);
    const rig = createRig(app);
    const { items } = (await app.loadJson('plants.json').catch(() => null)) ?? {};
    const stand = createStands(app, items);
    const survey = createSurvey(app);

    /* What is shown */

    let place = null; // { floor, unitId, matrix, bearing, … }
    let plan = layout(state.get('layout'));
    let walk = null;
    let kind = null; // 'plan', 'doll' or 'walk'
    const me = { x: 0, z: 0, yaw: 0, pitch: 0, fov: 58 }; // place in the home, look in the world
    let stood = false; // whether the visitor has been given a place in this home
    const look = { yaw: 0, pitch: 0, fov: 58 };
    const now = createShot();
    const outside = createShot();
    const between = createShot();
    const point = new T.Vector3();
    let rate = 26;
    let stop = null;
    let flight = null; // between the building and the home
    let tour = null; // on foot to a place
    const held = new Set();
    const pads = new Map();
    const pointers = new Map();
    const lens = () => (size.height > size.width * 1.35 ? 74 : 58);

    function placeOf({ floor, unitId }) {
        const { twist = 0, y } = units.floor(floor);
        const lift = model.floorState(floor)?.lift ?? 0;
        const matrix = new T.Matrix4().makeRotationY(degToRad(twist + (home.turn[unitId] ?? 0))).setPosition(0, y + lift + 0.006, 0); // clear of the slab
        const back = matrix.clone().invert();
        const outline = units.outline(unitId, floor).map((p) => { point.copy(p).applyMatrix4(back); return [point.x, point.z]; });
        const way = point.set(1, 0, 0).transformDirection(matrix);
        return { floor, unitId, matrix, frame: back, outline, tall, y: y + lift, bearing: radToDeg(atan2(way.x, -way.z)) };
    }
    const toLocal = (world) => point.copy(world).applyMatrix4(place.frame);

    /* Changes: colours, layout, height of the cut */

    const fades = new Map();
    function fade(name, ms, fn, done) {
        const was = fades.get(name);
        if (was) was.stop();
        if (!ms || calm.matches || !group.visible) {
            fades.delete(name);
            fn(1);
            done?.();
            app.draw();
            return;
        }
        let t = 0;
        const end = app.animate((dt) => {
            t = min(1, t + (dt * 1000) / ms);
            fn(t);
            if (t < 1) return true;
            fades.delete(name);
            done?.();
            return false;
        });
        fades.set(name, { stop: end });
    }
    let scheme = null;
    function finish(id) {
        const next = schemes.find((one) => one.id === id)?.id ?? schemes[0].id;
        overlay.setFinish(next);
        if (next === scheme) return;
        const first = scheme === null;
        scheme = next;
        surface.hold();
        fade('paint', first ? 0 : 600, (k) => surface.paint(next, ease(k)));
    }
    const show = surface.uniforms.homeShow.value;
    function tags() {
        const tag = pieces.findIndex((piece) => piece.plan?.id === plan.id);
        return { tag, columns: place && home.columnsOn(place.floor) ? 1 : 0 };
    }
    function plain() {
        const { tag, columns } = tags();
        for (let i = 1; i < pieces.length; i++) show[i] = i === tag ? 1 : 0;
        show[made.pillars] = columns;
    }
    function arrange(id) {
        const next = layout(id);
        if (!place || next === plan) return;
        plan = next;
        overlay.setLayout(plan, areas(record()?.ping));
        const blocked = createWalk(plan, place.floor);
        const go = () => {
            walk = blocked;
            overlay.setWalk(plan);
            // Out goes the old one, then the new one comes in.
            const { tag } = tags();
            const start = Float32Array.from(show);
            maps.show(plan, 0);
            fade('layout', 260, (t) => {
                for (let i = 1; i < pieces.length; i++) show[i] = i === tag ? max(start[i], clamp(t * 2 - 1, 0, 1)) : start[i] * clamp(1 - t * 2, 0, 1);
                maps.show(plan, t);
            }, () => { plain(); app.refreshShadows(); });
        };
        // Whoever stands where a wall or a bed will be goes to a free place first.
        const spot = kind === 'walk' ? blocked.closest(me.x, me.z) : null;
        if (spot && blocked.clearance(me.x, me.z) < 0.26) {
            const out = blocked.closest(spot.x + clamp(spot.x - me.x, -0.8, 0.8), spot.z + clamp(spot.z - me.z, -0.8, 0.8)) ?? spot;
            stroll([{ x: me.x, z: me.z }, out], { yaw: look.yaw, speed: 2.4, then: go });
        } else go();
    }
    const cutNow = new Float32Array(slots.first + made.cuts.length).fill(9);
    const cutGoal = cutNow.slice();
    // Low where a wall hides the room behind it, full on the far side.
    function aimCuts() {
        if (kind === 'walk') { cutGoal.fill(9); return; }
        cutGoal[slots.ceiling] = 0;
        if (rig.kind === 'plan') {
            cutGoal[slots.item] = cutGoal[slots.core] = 1.2;
            cutGoal.fill(1.2, slots.first);
            return;
        }
        const [cx, cz] = [cos(degToRad(rig.goal.az)), sin(degToRad(rig.goal.az))];
        cutGoal[slots.item] = 1.62;
        cutGoal[slots.core] = 9;
        made.cuts.forEach(({ x, z, nx, nz }, i) => {
            const facing = abs(nx * cx + nz * cz);
            const behind = inside(home.indoor, x - cx * 1.1, z - cz * 1.1);
            const depth = (x - 19) * cx + z * cz; // towards the camera
            cutGoal[slots.first + i] = !behind || (facing < 0.3 && depth < 0) ? 9 : depth > -5.5 ? 0.9 : 9;
        });
    }
    function stepCuts(dt, instant) {
        let moving = false;
        for (let i = 0; i < cutNow.length; i++) {
            const top = min(cutGoal[i], tall + 0.02);
            const was = min(cutNow[i], tall + 0.02);
            const next = instant || abs(top - was) < 0.004 ? top : damp(was, top, 9, dt);
            if (next !== cutNow[i]) { cutNow[i] = next; surface.setCut(i, next >= tall ? 99 : next); moving ||= next !== top; }
        }
        return moving;
    }

    /* Light */

    const ground = new T.Color();
    const { skyRange, skyHaze } = sky.uniforms;
    // The hour as the scene has it
    const lit = { intensity: 0, color: new T.Color(), groundColor: new T.Color(), range: skyRange.value.clone(), haze: 0 };
    function relight(event) {
        const { ambient, current } = light;
        if (event) {
            lit.intensity = ambient.intensity;
            lit.color.copy(ambient.color);
            lit.groundColor.copy(ambient.groundColor);
            lit.range.copy(skyRange.value);
            lit.haze = skyHaze.value;
        }
        if (!place) return;
        surface.relight(kind !== 'walk', lit.color);
        if (kind !== 'walk') { backdrop(); return; }
        const { day, dusk, night } = current;
        app.renderer.toneMappingExposure = day * 1.08 + dusk * 1.08 + night * 0.96;
        ambient.intensity = lit.intensity;
        skyRange.value.copy(lit.range);
        skyHaze.value = lit.haze;
        ambient.color.copy(lit.color);
        ambient.groundColor.copy(lit.groundColor);
    }
    // Behind the model it is the hour of the scene, behind the drawing always paper, and the
    // balcony around the drawing is lit to match.
    function backdrop() {
        const { ambient } = light;
        const { day, dusk, night } = light.current;
        const share = surface.uniforms.homePlan.value;
        // The drawing is seen from very far with a very long lens: no air in between.
        skyRange.value.set(1e6, 2e6, lit.range.z);
        skyHaze.value = 0;
        ground.copy(paper).lerp(dark, (1 - share) * smoothstep(night, 0.05, 0.5));
        scene.background = ground;
        ambient.intensity = lerp(lit.intensity + night * 0.5, max(lit.intensity, 1.7), share);
        ambient.color.copy(lit.color).lerp(paper, share);
        ambient.groundColor.copy(lit.groundColor).lerp(paper, share);
        app.renderer.toneMappingExposure = lerp(day * 1.08 + dusk * 1.1 + night * 1.2, 1.08, share);
    }

    /* The camera */

    function apply() {
        if (kind === 'walk') {
            point.set(me.x, eye, me.z).applyMatrix4(place.matrix);
            now.position.copy(point);
            now.yaw = me.yaw;
            now.pitch = me.pitch;
            now.fov = me.fov;
            now.near = 0.12;
            now.x = now.y = 0;
        } else {
            const { plan: share } = rig.write(now, place);
            if (share !== surface.uniforms.homePlan.value) {
                surface.uniforms.homePlan.value = share;
                backdrop();
            }
        }
        if (!flight) writeShot(camera, now, size);
        overlay.follow(kind === 'walk' ? me : null, place.bearing);
        app.draw();
    }
    function wake() {
        stop ??= app.animate((dt) => {
            let moving = place && (kind === 'walk' ? step(dt) : rig.step(dt));
            if (!place) { // Left, perhaps just now: the step may have been the last one to the rail
                stop = null;
                return false;
            }
            if (kind !== 'walk') aimCuts();
            if (stepCuts(dt, calm.matches)) moving = true;
            apply();
            if (moving) return true;
            stop = null;
            overlay.rest();
            app.refreshShadows();
            return false;
        });
    }
    function step(dt) {
        let moving = false;
        if (tour) moving = pass(dt) || !!tour;
        else {
            const axis = (plus, minus) => Number(pressed(plus)) - Number(pressed(minus));
            const turn = axis('ArrowRight', 'ArrowLeft');
            if (turn) { look.yaw += turn * 70 * dt; rate = 20; }
            const ahead = clamp(axis('KeyW', 'KeyS') + axis('ArrowUp', 'ArrowDown'), -1, 1);
            const aside = axis('KeyD', 'KeyA');
            if (ahead || aside) {
                const a = degToRad(me.yaw - place.bearing); // from the +x of the home towards its +z
                const l = (pace * (pressed('Shift') ? 2 : 1.25) * dt) / hypot(ahead, aside);
                walk.move(me, (cos(a) * ahead - sin(a) * aside) * l, (sin(a) * ahead + cos(a) * aside) * l);
            }
            moving = !!(turn || ahead || aside);
        }
        for (const name of ['yaw', 'pitch', 'fov']) {
            if (abs(look[name] - me[name]) > 0.01) {
                me[name] = damp(me[name], look[name], rate, dt);
                moving = true;
            } else me[name] = look[name];
        }
        return moving;
    }
    const pressed = (code) => {
        if (held.has(code)) return true;
        for (const other of pads.values()) if (other === code) return true;
        return false;
    };

    /* On foot to a place */

    // path: points in the home. yaw: where to look on arrival; without it the way ahead decides.
    function stroll(path, { yaw = null, pitch = null, fov = lens(), speed, then, marker = false } = {}) {
        const long = walk.length(path);
        const marks = [0];
        for (let i = 1; i < path.length; i++) marks.push(marks[i - 1] + hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
        const top = speed ?? clamp(long / 3.2, pace, 3.4);
        tour = { path, marks, long, s: 0, v: 0, top, yaw, pitch, then, start: { yaw: look.yaw, pitch: look.pitch } };
        look.fov = fov;
        rate = 7;
        const goal = path.at(-1);
        ring.visible = marker;
        ring.position.set(goal.x, 0.02, goal.z);
        if (calm.matches) {
            Object.assign(me, goal);
            if (yaw !== null) me.yaw = look.yaw = yaw;
            if (pitch !== null) me.pitch = look.pitch = pitch;
            me.fov = look.fov;
            arrive();
        }
        wake();
    }
    const spot2 = { x: 0, z: 0 };
    function along(s) {
        const { path, marks } = tour;
        let i = 1;
        while (i < marks.length - 1 && marks[i] < s) i++;
        const span = marks[i] - marks[i - 1] || 1;
        const t = clamp((s - marks[i - 1]) / span, 0, 1);
        spot2.x = lerp(path[i - 1].x, path[i].x, t);
        spot2.z = lerp(path[i - 1].z, path[i].z, t);
        return spot2;
    }
    function pass(dt) {
        const { long, top } = tour;
        const left = long - tour.s;
        // Slows down early enough to come to rest at the end.
        tour.v = min(top, tour.v + dt * 3, Math.sqrt(max(0.0004, 2 * 2.6 * left)));
        tour.s = min(long, tour.s + tour.v * dt);
        const next = along(tour.s);
        // The corners of the way are taken a little rounder than the grid has them.
        const soft = left < 0.6 ? 1 : 1 - Math.exp(-dt * 9);
        const [dx, dz] = [(next.x - me.x) * soft, (next.z - me.z) * soft];
        if (!walk.move(me, dx, dz)) { me.x = next.x; me.z = next.z; }
        const share = long > 0.05 ? clamp(tour.s / long, 0, 1) : 1;
        const ahead = along(min(long, tour.s + 1.4));
        const far = hypot(ahead.x - me.x, ahead.z - me.z);
        const { yaw, pitch } = tour;
        if (yaw !== null && (left < max(1.8, long * 0.4) || long < 2.5)) look.yaw += wrap(yaw - look.yaw) * min(1, dt * 4);
        else if (tour.lead !== false && far > 0.5 && long > 1.2) {
            const way = place.bearing + radToDeg(atan2(ahead.z - me.z, ahead.x - me.x));
            look.yaw += wrap(way - look.yaw) * min(1, dt * 3.2);
        }
        if (pitch !== null) look.pitch = lerp(tour.start.pitch, pitch, ease(share));
        if (left > 0.004 && tour.s < long) return true;
        arrive();
        return true;
    }
    function arrive() {
        const { then } = tour;
        tour = null;
        ring.visible = false;
        then?.();
    }
    function halt() {
        if (tour?.then) return false; // Under way to the balcony or out of a wall: not to be stopped
        tour = null;
        ring.visible = false;
        return true;
    }
    function goTo(x, z, options) {
        const path = walk.route(me, { x, z });
        if (!path || walk.length(path) < 0.05) return false;
        stroll(path, options);
        return true;
    }
    // At once to a place in the home, looking to another one.
    function put(x, z, lookX, lookZ, tilt = -5) {
        const spot = walk.closest(x, z) ?? walk.closest(...home.start.at);
        Object.assign(me, spot);
        me.yaw = look.yaw = place.bearing + radToDeg(atan2(lookZ - spot.z, lookX - spot.x));
        me.pitch = look.pitch = tilt;
        me.fov = look.fov = lens();
        stood = true;
    }

    /* From one view to the other */

    function change(next, { from = null, instant = false } = {}) {
        if (kind === next && !from) return;
        const was = kind;
        halt();
        tour = null;
        held.clear();
        pads.clear();
        // The model and the drawing are one move of the camera, everything else is a dissolve.
        const smooth = was && was !== 'walk' && next !== 'walk';
        if (was && !smooth && !instant) overlay.dissolve();
        kind = next;
        overlay.setView(next);
        shade.visible = next !== 'walk';
        if (next === 'walk') {
            surface.uniforms.homePlan.value = 0;
            scene.background = null;
            if (was !== 'walk') storey.show(place, 'walk');
            // Whoever came by the drawing or the model starts where the others do.
            if (from) put(...from);
            else if (!stood) put(...home.start.at, ...home.start.look);
        } else {
            if (!smooth) storey.show(place, 'solo');
            Object.assign(rig.free, overlay.free(next));
            rig.aim(next, { instant: !smooth || instant });
            if (!smooth && !instant) rig.now.size *= 1.12;
        }
        aimCuts();
        stepCuts(0, !smooth || instant || calm.matches);
        relight();
        app.refreshShadows();
        apply();
        wake();
    }
    function record() {
        return place ? app.sales?.get(place.unitId, place.floor) ?? null : null;
    }
    // Another home, the same view.
    function settle(next) {
        place = placeOf(next);
        group.matrixAutoUpdate = false;
        group.matrix.copy(place.matrix);
        group.updateMatrixWorld(true);
        const a = degToRad(units.floor(next.floor).twist + (home.turn[next.unitId] ?? 0));
        surface.uniforms.homeTurn.value.set(cos(a), sin(a));
        walk = createWalk(plan, place.floor);
        plain();
        overlay.setHome(place, areas(record()?.ping));
        overlay.setWalk(plan);
    }

    /* In and out */

    // came: where the camera was when the visitor asked, orbit: the building as it was seen.
    function enter({ to, view: next, came, balcony, instant }) {
        if (flight) land(); // Still on the way out
        plan = layout(state.get('layout'));
        settle(to);
        overlay.setLayout(plan, areas(record()?.ping));
        kind = null;
        stood = false;
        group.visible = true;
        view.release();
        overlay.open();
        maps.show(plan);
        finish(state.get('finish'));
        plain();
        const [x, z] = home.start.at;
        if (next !== 'walk') {
            if (!instant) overlay.dissolve();
            change(next, { instant });
            return;
        }
        const { x: px, z: pz } = toLocal(came.position);
        // The place at the rail may lie a step beyond where one can walk.
        const near = balcony && (walk.clearance(px, pz) > 0 ? { x: px, z: pz } : walk.closest(px, pz));
        if (near && hypot(near.x - px, near.z - pz) < 2.5) {
            // In from the balcony: on through the open door, the way the eye went before.
            change('walk', { from: [x, z, ...home.start.look], instant: true });
            me.x = px;
            me.z = pz;
            me.yaw = look.yaw = came.yaw;
            me.pitch = look.pitch = came.pitch;
            me.fov = came.fov;
            const path = walk.route(near, { x, z });
            if (path && near.x !== px) path.unshift({ x: px, z: pz });
            const [lx, lz] = home.start.look;
            if (path) stroll(path, { yaw: place.bearing + radToDeg(atan2(lz - z, lx - x)), pitch: -5, speed: clamp(walk.length(path) / 3, 1.6, 4.5) });
            apply();
            return;
        }
        change('walk', { from: [x, z, ...home.start.look], instant: true });
        if (instant || calm.matches) return;
        Object.assign(outside, { ...came, position: outside.position.copy(came.position) });
        fly(1);
    }
    function fly(way) {
        if (!flight) {
            const round = abs(wrap(radToDeg(atan2(outside.position.x, -outside.position.z) - atan2(now.position.x, -now.position.z))));
            flight = { t: way > 0 ? 0 : 1, turns: {}, time: 2 + round / 200 };
            document.body.toggleAttribute('data-flight', true);
            app.animate((dt) => {
                if (!flight) return false;
                flight.t = clamp(flight.t + (flight.way * dt) / flight.time, 0, 1);
                if (flight.way > 0 && flight.t === 1) land();
                return !!flight;
            });
        }
        flight.way = way;
    }
    // The frame round the selected home comes back when the camera is out of the rooms.
    const frames = () => scene.children.filter(({ name }) => name === 'Sales frame');
    const unframe = (away) => { for (const frame of frames()) frame.layers.set(away ? 30 : 0); };
    const swing = (t) => t * t * t * (t * (6 * t - 15) + 10);
    function land() {
        const { way } = flight;
        flight = null;
        document.body.toggleAttribute('data-flight', false);
        if (way > 0) apply();
        else {
            clear();
            writeShot(camera, outside, size);
        }
    }
    app.on('frame', () => {
        if (flight) {
            if (flight.way < 0) {
                // The orbit view has the camera again. It may move it on: then that is the aim.
                if (!view.active || app.modes.current) return land();
                if (!camera.position.equals(between.position)) readShot(camera, outside);
                if (flight.t === 0) return land();
                if (flight.t < 0.6 && !flight.framed) unframe(!(flight.framed = true));
            }
            writeShot(camera, swoop(outside, now, swing(flight.t), flight.turns, between), size);
        }
        if (!place) return;
        const { x, y, z } = toLocal(camera.position);
        storey.cull(kind === 'walk' && y > 0 && y < tall && inside(home.indoor, x, z));
        if (kind !== 'walk') overlay.notes(camera, place.matrix, surface.uniforms.homePlan.value);
    });
    // Everything as it was before.
    function clear() {
        if (!place) return;
        for (const { stop: end } of fades.values()) end();
        fades.clear();
        storey.end();
        storey.cull(false);
        place = null;
        kind = null;
        tour = null;
        group.visible = ring.visible = false;
        unframe(false);
        scene.background = null;
        surface.uniforms.homePlan.value = 0;
        light.set({ cover: light.weather.cover }); // Exposure and lights are set anew by the hour
        app.refreshShadows();
    }
    // taken: another feature is waiting for the camera.
    function exit({ taken }) {
        held.clear();
        pads.clear();
        pointers.clear();
        tour = null;
        const onFoot = kind === 'walk';
        if (!taken && !onFoot && !calm.matches) overlay.dissolve();
        overlay.close();
        if (flight && taken) {
            flight = null;
            document.body.toggleAttribute('data-flight', false);
        }
        between.position.copy(camera.position);
        view.resume();
        view.setLens(view.lens); // Writes the orbit camera at once
        if (taken || !onFoot || calm.matches) {
            clear();
            return;
        }
        readShot(camera, outside);
        writeShot(camera, now, size);
        between.position.copy(camera.position);
        unframe(true);
        fly(-1);
        flight.framed = false;
    }
    // The look with which the view from the balcony starts, as features/outlook.js has it
    function ahead() {
        const open = survey(place).open ?? units.bearing(place.unitId, place.floor);
        const off = wrap(stand(place, open).square - open);
        return open + Math.sign(off) * clamp(abs(off) - 5, 0, 25);
    }
    // Out to the rail, to the very place where the view from the balcony starts.
    function toBalcony(done) {
        const outdoors = kind === 'walk' && !inside(home.indoor, me.x, me.z);
        const { position, bearing } = stand(place, outdoors ? look.yaw : ahead());
        const out = () => done({ yaw: bearing, pitch: -2 });
        if (kind !== 'walk') { out(); return; }
        const { x, z } = toLocal(position);
        const path = walk.route(me, { x, z });
        if (!path) { out(); return; }
        const last = path.at(-1);
        if (hypot(last.x - x, last.z - z) > 0.02) path.push({ x, z });
        const wide = size.height > size.width * 1.35 ? 74 : 55;
        stroll(path, { yaw: bearing, pitch: -2, fov: wide, speed: clamp(walk.length(path) / 3, 1.6, 4.5), then: out });
    }

    /* Hands */

    const ray = new T.Raycaster();
    const pixel = new T.Vector2();
    const local = new T.Vector3();
    function aimAt(event) {
        pixel.set((event.clientX / size.width) * 2 - 1, 1 - (event.clientY / size.height) * 2);
        ray.setFromCamera(pixel, camera);
        ray.near = 0;
    }
    // Where a ray meets the floor of the home
    function onFloor() {
        const { origin, direction } = ray.ray;
        const t = (place.y - origin.y) / direction.y;
        return t > 0 && t < 5000 ? local.copy(direction).multiplyScalar(t).add(origin).applyMatrix4(place.frame) : null;
    }
    function tap(event) {
        if (!place || flight) return;
        aimAt(event);
        if (kind !== 'walk') {
            const spot = onFloor();
            const room = spot && plan.rooms.find(({ area }) => inside(home.indoor, spot.x, spot.z) && area.some(([a, b, c, d]) => spot.x >= a && spot.x < c && spot.z >= b && spot.z < d));
            if (room) visit(room);
            return;
        }
        ray.far = 40;
        const info = made.solid.attributes.homeInfo;
        const { index } = made.solid;
        const hit = ray.intersectObject(solid, false).find(({ faceIndex }) => {
            const v = index.getX(faceIndex * 3);
            return show[info.getY(v)] > 0.5 && info.getZ(v) !== 5;
        });
        const spot = hit ? local.copy(hit.point).applyMatrix4(place.frame).clone() : onFloor()?.clone();
        if (!spot) return;
        if (!hit && walk.clearance(spot.x, spot.z) <= 0 && !walk.outdoors(spot.x, spot.z)) return;
        // In front of what was touched, not inside it
        if (hit && spot.y > 0.05) {
            const [dx, dz] = [me.x - spot.x, me.z - spot.z];
            const l = hypot(dx, dz) || 1;
            spot.x += (dx / l) * min(0.45, l);
            spot.z += (dz / l) * min(0.45, l);
        }
        if (hypot(spot.x - 19, spot.z) > 26) return;
        halt();
        goTo(spot.x, spot.z, { marker: true });
    }
    function visit({ spot }) {
        state.set('interior', 'walk');
        change('walk', { from: spot });
    }
    const apart = (a, b) => hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const controls = {
        down(event) {
            pointers.set(event.pointerId, event);
        },
        up: (event) => pointers.delete(event.pointerId),
        move(event) {
            const last = pointers.get(event.pointerId);
            if (!last || !place) return;
            pointers.set(event.pointerId, event);
            if (flight) return;
            const [dx, dy] = [event.clientX - last.clientX, event.clientY - last.clientY];
            const mate = [...pointers.values()].find((p) => p !== event);
            if (kind === 'walk') {
                if (mate) zoom(max(10, apart(last, mate)) / max(10, apart(event, mate)));
                else {
                    if (tour && !tour.then) tour.lead = false; // Look around on the way
                    if (tour?.then) return;
                    const k = me.fov / size.height;
                    if (tour) tour.yaw = null;
                    look.yaw -= dx * k * 1.15;
                    look.pitch = clamp(look.pitch + dy * k * 1.15, -70, 60);
                    rate = 26;
                }
            } else if (mate) {
                rig.scale(max(10, apart(last, mate)) / max(10, apart(event, mate)));
                rig.pan(dx / 2, dy / 2);
            } else if (kind === 'plan' || event.shiftKey || event.buttons & 6) rig.pan(dx, dy);
            else rig.turn((dx * 180) / min(size.width, size.height), (dy * 120) / min(size.width, size.height));
            wake();
        },
        wheel(event) {
            if (!place || flight) return;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
            const factor = Math.exp(clamp(event.deltaY * unit, -240, 240) * (event.ctrlKey ? 0.009 : 0.0013));
            if (kind === 'walk') zoom(factor);
            else rig.scale(factor);
            wake();
        },
        key(event) {
            const { code } = event;
            if (!place) return false;
            const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
            if (!codes.includes(code)) return false;
            if (flight) return true;
            if (kind !== 'walk') {
                if (kind === 'plan') rig.pan(...({ ArrowLeft: [90, 0], ArrowRight: [-90, 0], ArrowUp: [0, 90], ArrowDown: [0, -90] }[code] ?? [0, 0]));
                else rig.turn(...({ ArrowLeft: [9, 0], ArrowRight: [-9, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[code] ?? [0, 0]));
                wake();
                return true;
            }
            if (!event.repeat && halt()) {
                held.add(code);
                if (event.shiftKey) held.add('Shift');
                wake();
            }
            return true;
        },
    };
    function zoom(factor) {
        look.fov = clamp(look.fov * factor, 28, 80);
        rate = 14;
        wake();
    }
    window.addEventListener('keyup', ({ code, key }) => {
        held.delete(code);
        if (key === 'Shift') held.delete('Shift');
    }, true);
    window.addEventListener('blur', () => { held.clear(); pads.clear(); });

    const overlay = createOverlay(app, {
        leave,
        visit,
        // The small plan: a tap walks there.
        walkTo(x, z) {
            if (!place || flight || kind !== 'walk' || !halt()) return;
            goTo(x, z, { marker: true });
        },
        press(id, code) {
            if (!code) { pads.delete(id); return; }
            if (flight || !halt()) return;
            pads.set(id, code);
            wake();
        },
        nudge(code) {
            if (kind !== 'walk' || flight) return;
            pads.set('nudge', code);
            wake();
            setTimeout(() => pads.delete('nudge'), 260);
        },
    });
    relight(light.current);
    app.on('light', relight);
    app.on('resize', () => {
        if (!place) return;
        look.fov = me.fov = lens();
        if (kind !== 'walk') {
            Object.assign(rig.free, overlay.free(rig.kind));
            rig.aim(rig.kind, { instant: true });
        }
        overlay.rest();
        apply();
        wake();
    });

    // Colours and light first, then the programs, so that the first picture comes without a halt.
    await breathe();
    maps.show(plan);
    await breathe();
    surface.paint(schemes.find(({ id }) => id === state.get('finish'))?.id ?? schemes[0].id);
    surface.relight(false, lit.color);
    for (let i = 0; i < cutNow.length; i++) surface.setCut(i, 99);
    await app.renderer.compileAsync(group, camera, scene).catch(() => {});

    return {
        enter, exit, change, finish, arrange, tap, controls, toBalcony,
        // Another floor or unit while inside
        move(to) {
            if (!place || (to.floor === place.floor && to.unitId === place.unitId)) return;
            overlay.dissolve();
            const was = kind;
            const offset = look.yaw - place.bearing;
            halt();
            tour = null;
            settle(to);
            storey.show(place, was === 'walk' ? 'walk' : 'solo');
            me.yaw = look.yaw = place.bearing + offset;
            Object.assign(me, walk.closest(me.x, me.z) ?? {});
            app.refreshShadows();
            apply();
            wake();
        },
        /* For tests and for other features */
        get place() { return place && { floor: place.floor, unitId: place.unitId }; },
        get view() { return kind; },
        get busy() { return !!(flight || tour || stop || fades.size); },
        get me() { return { ...me, clearance: walk?.clearance(me.x, me.z), outdoors: walk ? walk.outdoors(me.x, me.z) : null }; },
        get plan() { return plan; },
        home: {
            // The closed bays of the glass line, each from [x, z] to [x, z]
            panes: Array.from({ length: home.bays }, (_, k) => k).filter((k) => !home.isOpen(k)).map((k) => [k, k + 1].map((i) => { const { x, z } = home.along(i * home.step); return [x, z]; })),
        },
        get free() { return !flight; },
        put: (...at) => { put(...at); apply(); wake(); },
        walkTo: goTo,
        push: (dx, dz) => { const ok = walk.move(me, dx, dz); apply(); return ok; },
        triangles: made.triangles,
        group,
    };
}
