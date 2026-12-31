import * as T from 'three';
import { button, h } from '../ui/dom.js';
import { dropCamera, homeOf, parseHome, takeCamera } from './journey/borrow.js';
import { createShot, readShot, swoop, wrap, writeShot } from './journey/shot.js';
import { createStands } from './journey/stand.js';
import { createSurvey } from './journey/survey.js';
import './outlook.css';

const { clamp, damp } = T.MathUtils;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const names = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const low = -50;
const high = 35;
const level = -2; // The first look is a little down, so that the balustrade closes the picture.
const apart = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

// The view from the balcony of a home. Two storeys can stand side by side.
export default {
    id: 'outlook',
    async install(app) {
        const { camera, modes, renderer, state, ui, units, view } = app;
        const { size } = app.stage;
        // `balcony` is the home whose balcony is shown when it is not the selected one, `against`
        // the storey next to it, `gaze` the bearing and pitch of the look.
        state.define('outlook', { initial: false });
        state.define('balcony', { initial: '' });
        state.define('against', { initial: '' });
        state.define('gaze', { initial: '' });
        const { items } = (await app.loadJson('plants.json').catch(() => null)) ?? {};
        const stand = createStands(app, items);
        const survey = createSurvey(app);
        const storeys = (unitId) => units.floors.filter(({ n }) => units.has(unitId, n)).map(({ n }) => n);

        let home = null;
        let other = null; // floor in the left or upper half
        const now = createShot();
        const goal = { yaw: 0, pitch: level, fov: 55 };
        const second = new T.PerspectiveCamera(55, 1, 0.4, camera.far);
        const secondAt = new T.Vector3();
        let rate = 26;
        let stop = null;
        let settling;

        /* Interface */

        const stepper = (step) => {
            const label = h('b', {});
            const up = button('', () => step(1), { icon: 'up', title: '上一層' });
            const down = button('', () => step(-1), { icon: 'down', title: '下一層' });
            const el = h('div', { class: 'outlook-step', role: 'group', 'aria-label': '樓層' }, down, label, up);
            return {
                el,
                set(unitId, floor) {
                    const list = storeys(unitId);
                    label.textContent = units.floorLabel(floor);
                    up.disabled = floor === list.at(-1);
                    down.disabled = floor === list[0];
                },
            };
        };
        const main = stepper(climb);
        const right = stepper(climb);
        const left = stepper((by) => {
            const list = storeys(home.unitId);
            const next = list[list.indexOf(other) + by];
            if (next !== undefined) state.set('against', String(next));
        });
        const back = button('返回', leave, { icon: 'left', class: 'dark outlook-back' });
        const plate = h('span', { class: 'dark outlook-home' });
        const indoors = button('室內', () => state.set('interior', 'walk'), { icon: 'M4 21V3h10v18M14 7h6v14M2 21h20M10.5 11.5v1.5', class: 'dark outlook-back' });
        const top = h('div', { class: 'overlay outlook-top', hidden: true }, back, plate, indoors);
        const halves = h('div', { class: 'overlay outlook-halves', hidden: true },
            h('div', {}, h('div', { class: 'dark' }, left.el)),
            h('div', {}, h('div', { class: 'dark' }, right.el)));
        ui.host.append(top);
        ui.host.querySelector('.deck').before(halves); // The strip lies on the line between the halves
        const split = button('對照', () => state.set('against', other === null ? String(opposite()) : ''), { pressed: 'false' });
        const sights = h('div', { class: 'choice outlook-sights' });
        const heading = h('span', { class: 'outlook-heading' });
        const bar = ui.bar({
            id: 'outlook',
            label: '視野',
            content: [main.el, split, sights, heading],
            onclose: leave,
        });
        const key = ui.dock.add({ id: 'outlook', group: 'sales', label: '視野', order: 3, onclick: () => state.set('outlook', !state.get('outlook')) });
        function leave() {
            state.set('outlook', false);
        }
        let shownHeading = null;
        function read() {
            const yaw = Math.round((now.yaw % 360) + 360) % 360;
            if (yaw === shownHeading) return;
            shownHeading = yaw;
            heading.replaceChildren(h('b', {}, names[Math.round(yaw / 45) % 8]), `${yaw}°`);
        }

        /* Which home */

        // The storey that differs most from this one.
        function opposite() {
            const list = storeys(home.unitId);
            return list.indexOf(home.floor) > list.length / 2 ? list[Math.min(3, list.length - 1)] : list.at(-2) ?? list.at(-1);
        }
        function climb(by) {
            const list = storeys(home.unitId);
            const next = list[list.indexOf(home.floor) + by];
            if (next !== undefined) state.set('balcony', next + home.unitId);
        }
        // Straight out, unless a neighbour stands right in front. No more than a few degrees off square
        // to the balustrade, so that it lies level along the foot of the picture.
        const ahead = (place) => {
            const open = survey(place).open ?? units.bearing(place.unitId, place.floor);
            const off = wrap(stand(place, open).square - open);
            return open + Math.sign(off) * clamp(Math.abs(off) - 5, 0, 25);
        };
        const wanted = () => parseHome(app, state.get('balcony')) ?? homeOf(app);
        const lens = () => (halfHeight() > halfWidth() * 1.35 ? 74 : 55);
        const stacked = () => size.height > size.width;
        const halfWidth = () => (other !== null && !stacked() ? size.width / 2 : size.width);
        const halfHeight = () => (other !== null && stacked() ? size.height / 2 : size.height);

        // Goes to the balcony of `home` and keeps the direction of the look.
        function place() {
            const at = stand(home, goal.yaw);
            now.position.copy(at.position);
            if (at.bearing !== goal.yaw && Math.abs(wrap(goal.yaw - at.bearing)) > 100) goal.yaw = now.yaw = at.bearing;
            plate.textContent = `${units.floorLabel(home.floor)} ${units.unit(home.unitId).label}`;
            main.set(home.unitId, home.floor);
            right.set(home.unitId, home.floor);
            compare();
            apply();
            clearTimeout(settling);
            settling = setTimeout(look, 160);
        }
        // Words for what there is to see. Clicking one turns there.
        function look() {
            if (!home) return;
            const { sights: list } = survey(home);
            sights.replaceChildren(
                ...list.map(({ label, bearing }) => button(label, () => glide({ yaw: goal.yaw + wrap(bearing - goal.yaw), pitch: level }), {})),
            );
            sights.hidden = !list.length;
        }
        function compare() {
            const floor = Number(state.get('against'));
            const was = other;
            other = state.get('against') !== '' && units.has(home.unitId, floor) ? floor : null;
            split.setAttribute('aria-pressed', String(other !== null));
            document.body.toggleAttribute('data-split', other !== null);
            halves.hidden = other === null;
            if (other !== null) {
                left.set(home.unitId, other);
                secondAt.copy(stand({ unitId: home.unitId, floor: other }, goal.yaw).position);
            } else whole();
            if (was === null !== (other === null)) goal.fov = now.fov = lens();
        }

        /* Camera */

        function whole() {
            renderer.setScissorTest(false);
            renderer.setViewport(0, 0, size.width, size.height);
        }
        function apply() {
            now.yaw = goal.yaw + wrap(now.yaw - goal.yaw);
            if (!flight) writeShot(camera, now, { width: halfWidth(), height: halfHeight() });
            read();
            app.draw();
        }
        function wake() {
            stop ??= app.animate((dt) => {
                if (!home) return (stop = null) ?? false;
                let moving = false;
                for (const name of ['yaw', 'pitch', 'fov']) {
                    if (Math.abs(goal[name] - now[name]) > 0.01) {
                        now[name] = damp(now[name], goal[name], rate, dt);
                        moving = true;
                    } else now[name] = goal[name];
                }
                apply();
                if (moving) return true;
                stop = null;
                state.set('gaze', `${Math.round(((goal.yaw % 360) + 360) % 360)},${Math.round(goal.pitch)}`);
                return false;
            });
        }
        function turn(yaw, pitch, speed = 26) {
            goal.yaw += yaw;
            goal.pitch = clamp(goal.pitch + pitch, low, high);
            rate = speed;
            wake();
        }
        function glide(to) {
            Object.assign(goal, to);
            rate = reducedMotion.matches ? 1e3 : 5;
            wake();
        }
        function zoom(factor) {
            goal.fov = clamp(goal.fov * factor, 24, 80);
            rate = 14;
            wake();
        }

        /* The flight in and out */

        const outside = createShot();
        const between = createShot();
        let flight = null; // { k, way: 1 or -1, turns, time, eased }
        const ease = (t) => t * t * t * (t * (6 * t - 15) + 10);
        function fly(direction) {
            if (!flight) {
                const round = Math.abs(wrap(Math.atan2(outside.position.x, -outside.position.z) * 57.3 - Math.atan2(now.position.x, -now.position.z) * 57.3));
                flight = { t: direction > 0 ? 0 : 1, turns: {}, time: 1.7 + round / 200 };
                document.body.toggleAttribute('data-flight', true);
                app.animate((dt) => {
                    if (!flight) return false;
                    flight.t = clamp(flight.t + (flight.way * dt) / flight.time, 0, 1);
                    // The blocks in the way stay low until the camera is past them.
                    if (flight.way > 0 && flight.t > 0.62 && view.active) view.release();
                    if (flight.way > 0 && flight.t === 1) land();
                    return !!flight;
                });
            }
            flight.way = direction;
        }
        function land() {
            const { way } = flight;
            flight = null;
            document.body.toggleAttribute('data-flight', false);
            if (way > 0) apply();
            else writeShot(camera, outside, size);
        }
        app.on('frame', () => {
            if (flight) {
                // On the way back the orbit view has the camera. It may move it on: then that is the aim.
                if (flight.way < 0 && !camera.position.equals(between.position)) readShot(camera, outside);
                if (flight.way < 0 && flight.t === 0) return land();
                writeShot(camera, swoop(outside, now, ease(flight.t), flight.turns, between), size);
                return;
            }
            if (!home || other === null) return;
            const [w, tall] = [halfWidth(), halfHeight()];
            second.fov = camera.fov;
            second.aspect = w / tall;
            second.position.copy(secondAt);
            second.quaternion.copy(camera.quaternion);
            second.updateProjectionMatrix();
            // Viewports count from the lower edge. The left or the upper half first, the renderer
            // then draws the other one itself.
            renderer.setScissorTest(true);
            renderer.setScissor(0, stacked() ? tall : 0, w, tall);
            renderer.setViewport(0, stacked() ? tall : 0, w, tall);
            renderer.render(app.scene, second);
            const x = stacked() ? 0 : w;
            renderer.setScissor(x, 0, w, tall);
            renderer.setViewport(x, 0, w, tall);
        });
        app.on('resize', () => {
            if (!home) return;
            whole();
            goal.fov = now.fov = lens();
            apply();
        });

        /* Mode */

        const pointers = new Map();
        let ready = false;
        modes.define('outlook', {
            enter() {
                takeCamera(app, 'outlook');
                if (!flight) readShot(camera, outside);
                // From inside the home the camera is at the rail already.
                const instant = !ready || reducedMotion.matches || !!state.get('interior');
                home = wanted();
                const [yaw, pitch] = state.get('gaze').split(',').map(Number);
                const told = state.get('gaze') !== '' && Number.isFinite(yaw + pitch);
                goal.yaw = now.yaw = told ? yaw : ahead(home);
                goal.pitch = now.pitch = told ? clamp(pitch, low, high) : level;
                other = null;
                goal.fov = now.fov = lens();
                now.near = 0.4;
                key.setActive(true);
                // The tour has its own strip.
                if (!state.get('tour')) {
                    top.hidden = false;
                    bar.open();
                }
                if (instant) view.release();
                else fly(1);
                place();
            },
            exit() {
                clearTimeout(settling);
                pointers.clear();
                const taken = !!modes.current; // Another mode is waiting for the camera
                state.set('against', '');
                compare();
                between.position.copy(camera.position);
                home = null;
                state.set('outlook', false);
                state.set('balcony', '');
                state.set('gaze', '');
                key.setActive(false);
                top.hidden = true;
                bar.close();
                const was = dropCamera('outlook');
                if (was && !state.get('tour')) {
                    if (state.get('cam') !== was.cam) state.set('cam', was.cam);
                    // Normally it is still there, to the last digit.
                    if (String(Object.values(view.pose())) !== String(Object.values(was.pose))) view.flyTo(was.pose, { duration: 0, keep: false });
                }
                view.resume();
                if (taken || reducedMotion.matches) {
                    if (flight) {
                        flight = null;
                        document.body.toggleAttribute('data-flight', false);
                    }
                } else fly(-1);
            },
            tap() {},
            controls: {
                down: (event) => pointers.set(event.pointerId, event),
                up: (event) => pointers.delete(event.pointerId),
                move(event) {
                    const last = pointers.get(event.pointerId);
                    if (!last) return;
                    const mate = [...pointers.values()].find((p) => p !== last);
                    if (mate) zoom(Math.max(10, apart(last, mate)) / Math.max(10, apart(event, mate)));
                    else {
                        // The point under the finger stays there.
                        const k = now.fov / halfHeight();
                        turn(-(event.clientX - last.clientX) * k, (event.clientY - last.clientY) * k);
                    }
                    pointers.set(event.pointerId, event);
                },
                wheel(event) {
                    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
                    zoom(Math.exp(clamp(event.deltaY * unit, -240, 240) * (event.ctrlKey ? 0.009 : 0.0012)));
                },
                key({ code }) {
                    if (code === 'ArrowUp') climb(1);
                    else if (code === 'ArrowDown') climb(-1);
                    else if (code === 'ArrowLeft') turn(-12, 0, 8);
                    else if (code === 'ArrowRight') turn(12, 0, 8);
                    else return false;
                    return true;
                },
            },
        });

        app.on('ready', () => {
            state.watch('outlook', (on) => (on ? modes.enter('outlook') : modes.exit('outlook')));
            ready = true;
            const move = () => {
                if (!home) return;
                const next = wanted();
                if (next.floor === home.floor && next.unitId === home.unitId) return;
                // The other side of the building looks the other way.
                if (next.unitId !== home.unitId) goal.yaw = now.yaw = ahead(next);
                home = next;
                place();
            };
            state.watch('balcony', move, { now: false });
            state.watch('unit', () => {
                if (home) state.set('balcony', '');
                move();
            }, { now: false });
            state.watch('against', () => {
                if (!home) return;
                compare();
                apply();
            }, { now: false });
            state.watch('gaze', (text) => {
                const [yaw, pitch] = text.split(',').map(Number);
                if (!home || !text || !Number.isFinite(yaw + pitch)) return;
                if (Math.abs(wrap(yaw - goal.yaw)) < 1 && Math.abs(pitch - goal.pitch) < 1) return;
                glide({ yaw: goal.yaw + wrap(yaw - goal.yaw), pitch: clamp(pitch, low, high) });
            }, { now: false });
            app.on('floor', ({ floor }) => {
                if (home && (floor === home.floor || floor === other)) place();
            });
        });
    },
};
