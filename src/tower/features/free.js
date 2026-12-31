import * as T from 'three';
import { button, h, slider } from '../ui/dom.js';
import './free.css';

const { clamp, degToRad, radToDeg } = T.MathUtils;
const pitchLimit = degToRad(89.9);
const paces = [['慢速', 0.24], ['標準', 1], ['快速', 3]];
const moves = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const apart = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

// Fly through the scene. The orbit view stays as it was and returns when the mode ends.
export default {
    id: 'free',
    install(app) {
        const { camera, meta, ui, view } = app;
        const { size } = app.stage;
        const keys = new Set();
        const presses = new Map();
        const pointers = new Map();
        const position = new T.Vector3();
        const rotation = new T.Euler(0, 0, 0, 'YXZ');
        const delta = new T.Vector3();
        const ray = new T.Raycaster();
        const center = new T.Vector2();
        let origin = null;
        let flight = null;
        let stop = null;
        let yaw = 0;
        let pitch = 0;
        let fov = 45;
        let pace = 1;

        const speed = button(paces[pace][0], () => {
            pace = (pace + 1) % paces.length;
            speed.querySelector('span').textContent = paces[pace][0];
        }, { icon: 'speed', title: '移動速度' });
        const lens = slider({ min: 18, max: 105, label: '視角', oninput: (value) => { fov = value; apply(); } });
        const bar = ui.bar({
            id: 'free',
            label: '自由模式',
            content: [
                button('回起點', reset, { icon: 'reset' }),
                speed,
                h('span', { class: 'free-lens' }, '視角'),
                lens.el,
                button('離開', () => app.modes.exit('free'), { icon: 'close' }),
            ],
            onclose: () => app.modes.exit('free'),
        });
        const pad = (code, name, title) => {
            const el = button('', null, { icon: name, title, class: 'key' });
            el.onpointerdown = (event) => {
                event.preventDefault();
                el.setPointerCapture(event.pointerId);
                presses.set(event.pointerId, code);
                go();
            };
            el.onlostpointercapture = (event) => presses.delete(event.pointerId);
            // Keyboard and assistive technology press buttons without a pointer.
            el.onclick = (event) => {
                if (event.detail === 0) {
                    move(0.15, new Set([code]));
                    apply();
                }
            };
            el.dataset.code = code;
            return el;
        };
        const pads = h('div', { class: 'overlay free-pads', hidden: true },
            h('div', { class: 'dark free-move', role: 'group', 'aria-label': '移動' },
                pad('KeyW', 'up', '前進'), pad('KeyA', 'left', '向左'), pad('KeyS', 'down', '後退'), pad('KeyD', 'right', '向右')),
            h('div', { class: 'dark free-rise', role: 'group', 'aria-label': '升降' },
                pad('KeyE', 'up', '上升'), pad('KeyQ', 'down', '下降')),
        );
        ui.host.append(pads);
        const key = ui.dock.add({ id: 'free', group: 'show', label: '自由', order: 2, onclick: () => app.modes.toggle('free') });

        app.modes.define('free', {
            enter() {
                // The middle of a shifted picture is not where the camera points.
                ray.setFromCamera(center, camera);
                const { direction } = ray.ray;
                origin = {
                    position: camera.position.clone(),
                    yaw: Math.atan2(-direction.x, -direction.z),
                    pitch: Math.asin(clamp(direction.y, -1, 1)),
                    fov: camera.fov,
                };
                view.release();
                key.setActive(true);
                bar.open();
                pads.hidden = false;
                reset();
            },
            exit() {
                clearInput();
                origin = null;
                key.setActive(false);
                pads.hidden = true;
                bar.close();
                view.resume({ fly: true });
            },
            controls: { down, move: drag, up, wheel, key: keydown },
        });

        function clearInput() {
            keys.clear();
            presses.clear();
            pointers.clear();
            flight = null;
        }
        window.addEventListener('blur', clearInput);
        window.addEventListener('keyup', (event) => keys.delete(event.code), true);
        app.on('resize', () => origin && apply());

        const above = ({ x, z }) => app.context.heightAt(x, z) + 0.4;
        function reset() {
            clearInput();
            position.copy(origin.position);
            ({ yaw, pitch, fov } = origin);
            lens.set(fov);
            apply();
        }
        function apply() {
            const { radius, height } = meta.bounds;
            position.clampLength(0, Math.max(height * 7, origin.position.length()));
            position.y = Math.max(above(position), position.y);
            pitch = clamp(pitch, -pitchLimit, pitchLimit);
            camera.position.copy(position);
            camera.rotation.set(pitch, yaw, 0, 'YXZ');
            camera.fov = view.lens ?? fov;
            camera.near = clamp((Math.hypot(position.x, position.z) - radius) * 0.05, 0.08, 2);
            camera.updateProjectionMatrix();
            app.draw();
        }

        // Steps of a metre near the façade, long strides far away from it.
        function stride() {
            const { radius, height } = meta.bounds;
            const away = Math.hypot(position.x, position.z, Math.max(0, position.y - height));
            return clamp((away - radius * 0.5) * 0.35, 3.6, 54) * paces[pace][1];
        }
        function translate(right, up, forward) {
            rotation.set(pitch, yaw, 0);
            position.add(delta.set(right, up, -forward).applyEuler(rotation));
        }
        function move(dt, held) {
            const axis = (plus, minus) => Number(held.has(plus)) - Number(held.has(minus));
            const turn = dt * degToRad(70) * Math.min(1, camera.fov / 26);
            yaw += axis('ArrowLeft', 'ArrowRight') * turn;
            pitch = clamp(pitch + axis('ArrowUp', 'ArrowDown') * turn, -pitchLimit, pitchLimit);
            const x = axis('KeyD', 'KeyA');
            const y = axis('KeyE', 'KeyQ');
            const z = axis('KeyW', 'KeyS');
            const step = (dt * stride()) / Math.max(1, Math.hypot(x, y, z));
            translate(x * step, 0, z * step);
            position.y += y * step;
        }
        function go() {
            flight = null;
            wake();
        }
        function wake() {
            stop ??= app.animate((dt, now) => {
                if (!origin || !(flight || keys.size || presses.size)) {
                    stop = null;
                    return false;
                }
                if (flight) glide(now);
                else move(dt, new Set([...keys, ...presses.values()]));
                apply();
                return true;
            });
        }
        function glide(now) {
            flight.start ??= now;
            const t = reducedMotion.matches ? 1 : clamp((now - flight.start) / 650, 0, 1);
            const eased = t * t * (3 - 2 * t);
            position.lerpVectors(flight.from, flight.to, eased);
            yaw = flight.yaw + flight.turn * eased;
            pitch = T.MathUtils.lerp(flight.pitch, flight.tilt, eased);
            if (t === 1) flight = null;
        }
        // Two taps on the building bring the camera up to it.
        app.on('doubletap', ({ hit }) => {
            if (!origin || !hit) return;
            const direction = hit.point.clone().sub(position).normalize();
            const turn = Math.atan2(-direction.x, -direction.z) - yaw;
            const gap = Math.min(hit.distance, clamp(hit.distance * 0.12, 1.25, 8));
            const to = hit.point.clone().addScaledVector(direction, -gap);
            to.y = Math.max(above(to), to.y);
            flight = {
                from: position.clone(),
                to,
                yaw,
                pitch,
                turn: Math.atan2(Math.sin(turn), Math.cos(turn)),
                tilt: Math.asin(clamp(hit.point.clone().sub(to).normalize().y, -1, 1)),
            };
            wake();
        });

        function down(event) {
            flight = null;
            pointers.set(event.pointerId, event);
        }
        function drag(event) {
            const last = pointers.get(event.pointerId);
            if (!last) return;
            const dx = event.clientX - last.clientX;
            const dy = event.clientY - last.clientY;
            const other = [...pointers.values()].find((p) => p !== last);
            if (other || event.buttons === 2 || event.shiftKey) {
                const scale = (stride() * 2) / size.height / (other ? 2 : 1);
                const zoom = other ? (apart(event, other) - apart(last, other)) * scale * 2 : 0;
                translate(-dx * scale, dy * scale, zoom);
            } else {
                const turn =
                    (degToRad(clamp(camera.fov * 1.6, 64, 110)) * Math.min(1, camera.fov / 26)) /
                    Math.min(size.width, size.height);
                yaw += dx * turn;
                pitch += dy * turn;
            }
            pointers.set(event.pointerId, event);
            apply();
        }
        function up(event) {
            pointers.delete(event.pointerId);
        }
        function wheel(event) {
            flight = null;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
            translate(0, 0, -clamp(event.deltaY * unit, -160, 160) * stride() * 0.0016);
            apply();
        }
        function keydown(event) {
            if (!moves.includes(event.code) && !arrows.includes(event.code)) return false;
            if (!event.repeat) {
                keys.add(event.code);
                go();
            }
            return true;
        }
    },
};
