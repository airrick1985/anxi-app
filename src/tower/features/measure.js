import * as T from 'three';
import { button, choice, h } from '../ui/dom.js';
import { createRulers } from './space/rulers.js';
import { sceneryOf } from './space/scenery.js';
import { createSnap } from './space/snap.js';
import { createStreet } from './space/street.js';
import { windowOf } from './space/window.js';
import './measure.css';

const { abs, hypot, max, min, PI } = Math;
const limit = 10; // measurements at a time, the oldest gives way
const fov = 32;
const reach = 2 * Math.tan((fov * PI) / 360);
const numbers = { p: [6, 8], d: [6, 7], h: [3], t: [0] };

// Dimensions on the model. The state `measure` holds them all, separated by ';':
//   p x y z x y z n m   between two points on storeys n and m, 0 for none
//   d x y z x y z n     depth of a balcony on storey n
//   h n x z             height of storey n
//   t                   height of the building
// All in the building as it stands. Where its storeys are pulled apart the lines move with them
// and still give the true size.
export default {
    id: 'measure',
    install(app) {
        const { model, modes, state, ui, units, view } = app;
        const { bounds, ground = 0 } = app.meta;
        const scenery = sceneryOf(app);
        const snap = createSnap(app);
        const onStreet = createStreet(app);
        const rulers = createRulers(app, { onpick: (item) => put(codes().filter((code) => code !== item.code)) });
        const [start, cursor] = rulers.dots;
        for (const dot of rulers.dots) Object.assign(dot, { rest: new T.Vector3(), floor: 0 });

        state.define('measure', {
            initial: '',
            parse: (text) => text.split(';').filter(valid).slice(-limit).join(';'),
        });
        const codes = () => state.get('measure').split(';').filter(Boolean);
        const put = (list) => state.set('measure', list.slice(-limit).join(';'));

        let ready = false;
        let tool = 'p';
        let draft = null; // the line that follows the mouse
        let before = null; // what the last tap changed, for a double tap that meant to zoom
        let unhover = null;
        const top = units.floors.at(-1).n;
        const liftOf = (n) => model.floorState(n)?.lift ?? 0;
        const gone = (n) => model.floorState(n)?.visible === false;

        /* Controls */
        const tools = choice([['p', '兩點'], ['h', '樓高'], ['d', '陽台']], use, { label: '量測方式' });
        const total = button('總高', () => (codes().includes('t') ? put(codes().filter((code) => code !== 't')) : addTotal()), { pressed: 'false' });
        const wipe = button('清除', () => {
            drop();
            put([]);
        }, { icon: 'reset' });
        const note = h('span', { class: 'measure-note', role: 'status' });
        const bar = ui.bar({
            id: 'measure',
            label: '量測',
            content: [tools.el, total, note, wipe, button('', () => modes.exit('measure'), { icon: 'close', title: '結束量測' })],
        });
        const key = ui.dock.add({
            id: 'measure',
            group: 'building',
            label: '量測',
            order: 4,
            onclick() {
                if (!modes.isOn('measure')) modes.enter('measure');
                else if (bar.isOpen) modes.exit('measure');
                else bar.open();
            },
        });
        function prompt() {
            note.textContent = tool === 'p' ? (start.on ? '點第二點' : '點第一點') : tool === 'h' ? '點樓層' : '點陽台';
            wipe.disabled = !rulers.items.length && !start.on;
        }
        function use(next) {
            tool = next;
            tools.set(tool);
            drop();
            unhover?.();
            unhover = tool === 'p' && modes.isOn('measure') ? app.on('hover', follow) : null;
        }

        /* From text to lines and back */
        const text = (kind, ...values) => kind + values.map((value) => String(Math.round(value * 1000) / 1000)).join(',');
        function valid(code) {
            const list = code.slice(1).split(',').filter(Boolean).map(Number);
            return numbers[code[0]]?.includes(list.length) && list.every(Number.isFinite) && (code[0] !== 'h' || Boolean(units.floor(list[0])));
        }
        function build(code) {
            const kind = code[0];
            const list = code.slice(1).split(',').map(Number);
            if (kind === 't') return tower();
            if (kind === 'h') {
                const [n, x, z] = list;
                const { y, h: high } = units.floor(n);
                return ride({ name: `${units.floorLabel(n)} 樓高`, a: new T.Vector3(x, y, z), b: new T.Vector3(x, y + high, z) }, n);
            }
            const [n = 0, m = n] = list.slice(6);
            return ride({ name: kind === 'd' ? '陽台' : '', notes: kind === 'p', a: new T.Vector3(...list), b: new T.Vector3(...list.slice(3)) }, n, m);
        }
        // The ends move with their storeys, the number stays.
        function ride(item, n, m = n) {
            const { a, b } = item;
            const rest = [a.clone(), b.clone()];
            return {
                ...item,
                rest,
                follow(self) {
                    a.y = rest[0].y + liftOf(n);
                    b.y = rest[1].y + liftOf(m);
                    self.off = gone(n) || gone(m);
                },
            };
        }
        function show() {
            const wanted = codes();
            for (const item of [...rulers.items]) if (item !== draft && !wanted.includes(item.code)) rulers.remove(item);
            for (const code of wanted)
                if (!rulers.items.some((item) => item.code === code)) rulers.add({ code, ...build(code) });
            total.setAttribute('aria-pressed', String(wanted.includes('t')));
            rulers.lookAgain();
            prompt();
        }

        /* The height of the building stands beside it, wherever the camera goes. */
        let roof = null;
        function tower() {
            // The top of the core is the official height, the canopy over it is a little higher.
            roof ??= new T.Box3().setFromObject(model.node('Core') ?? model.root).max.y;
            const a = new T.Vector3(0, ground, 0);
            const b = new T.Vector3(0, roof, 0);
            const stem = new T.Vector3(0, roof, 0);
            const { elements } = app.camera.matrixWorld;
            const beside = bounds.radius * 1.02;
            return {
                name: '總高', always: true, a, b, stem, rest: [a.clone(), b.clone()],
                follow(self) {
                    b.y = stem.y = roof + liftOf(top);
                    self.off = gone(top);
                    const long = hypot(elements[0], elements[2]) || 1;
                    a.x = b.x = (elements[0] / long) * beside;
                    a.z = b.z = (elements[2] / long) * beside;
                    stem.x = a.x * 0.32;
                    stem.z = a.z * 0.32;
                },
            };
        }
        function addTotal() {
            put([...codes(), 't']);
            const peak = roof + liftOf(top);
            const high = peak - ground;
            const screen = windowOf(app, fov);
            const dist = 1.2 * screen.dist(bounds.radius * 2.6, high);
            // Only when it is not in the picture already.
            const { target } = view.pose();
            const fits = view.distance > dist * 0.95 && view.distance < dist * 1.8 && abs(target[1] - (peak + ground) / 2) < high * 0.25 && hypot(target[0], target[2]) < bounds.radius * 0.5;
            if (!fits) view.flyTo({ target: [0, (peak + ground) / 2, 0], el: min(view.elevation, 12), dist, fov }, { duration: 1300 });
        }

        // A storey or a balcony is small in a picture of the whole building.
        function approach(x, y, z, size) {
            const dist = max(48, size / 0.09 / reach);
            if (view.distance > dist * 1.3) view.flyTo({ target: [x, y, z], dist, fov });
        }

        /* Two points */
        const spot = new T.Vector3();
        const snapReach = (event) => (event.pointerType === 'mouse' ? 3 : 5) * min(12, max(4, app.stage.size.width * 0.003125));
        function find(hit, event) {
            const seen = onStreet(hit, event.clientX, event.clientY);
            const kind = seen.object && snap(seen, event.clientX, event.clientY, snapReach(event), spot);
            if (!kind) spot.copy(seen.point);
            return kind;
        }
        function mark(dot, kind, { floor }) {
            dot.position.copy(spot);
            dot.floor = floor ?? 0;
            dot.rest.copy(spot).setY(spot.y - liftOf(dot.floor));
            dot.el.classList.toggle('on-edge', Boolean(kind));
            dot.on = true;
        }
        function follow({ hit, event }) {
            const was = cursor.on;
            cursor.on = false;
            if (hit) mark(cursor, find(hit, event), hit);
            if (hit && start.on) {
                draft ??= rulers.add({ a: start.position, b: cursor.position, rest: [start.rest, cursor.rest], notes: true, dummy: true });
                draft.el.classList.add('is-draft');
                rulers.write(draft);
            } else if (draft) lose();
            if (hit || was) app.draw();
        }
        function lose() {
            if (draft) rulers.remove(draft);
            draft = null;
        }
        // Forget a first point without a second.
        function drop() {
            lose();
            start.on = cursor.on = false;
            prompt();
            app.draw();
        }
        function twoPoints(hit, event) {
            const kind = find(hit, event);
            if (!start.on) mark(start, kind, hit);
            else if (start.position.distanceTo(spot) > 0.05) {
                const { x, y, z } = start.rest;
                const floor = hit.floor ?? 0;
                const code = text('p', x, y, z, spot.x, spot.y - liftOf(floor), spot.z, start.floor, floor);
                drop();
                put([...codes(), code]);
            }
            prompt();
            app.draw();
        }

        /* Storey height, beside the edge of the slab in the direction of the tap */
        const plan = new T.Vector3();
        function storeyHeight({ point, floor }) {
            const long = hypot(point.x, point.z) || 1;
            const ux = point.x / long;
            const uz = point.z / long;
            let edge = 0;
            for (const { id, polygon } of units.list) {
                if (!units.has(id, floor)) continue;
                const corners = polygon.map((p) => units.toWorld(p, floor, 0, plan).toArray());
                corners.forEach(([ax, , az], i) => {
                    const [bx, , bz] = corners[(i + 1) % corners.length];
                    const cross = ux * (bz - az) - uz * (bx - ax);
                    if (!cross) return;
                    const along = (ax * (bz - az) - az * (bx - ax)) / cross;
                    const share = (ax * uz - az * ux) / cross;
                    if (share >= 0 && share <= 1 && along > edge) edge = along;
                });
            }
            const away = max(edge || long, 0) + 0.6;
            put([...codes(), text('h', floor, ux * away, uz * away)]);
            const { y, h: high } = units.floor(floor);
            approach(ux * away, y + liftOf(floor) + high / 2, uz * away, high);
        }

        /* Depth of a balcony, from the glass of the home to the edge of the slab */
        const ray = new T.Raycaster();
        const vertex = new T.Vector3();
        function balconyDepth({ point, normal, floor }) {
            const lift = liftOf(floor);
            const y = units.floor(floor).y + lift;
            let glass = null;
            let slab = null;
            model.floor(floor)?.traverse((mesh) => {
                if (mesh.isMesh && mesh.material.name.includes('facade_glass')) glass = mesh;
                if (mesh.isMesh && mesh.material.name.includes('stone_white')) slab = mesh;
            });
            if (!glass || !slab || !units.floor(floor).units?.length) return false;
            // The nearest place on the panes, seen from above.
            const { position } = glass.geometry.attributes;
            const { index } = glass.geometry;
            const corners = Array.from({ length: position.count }, (_, i) => {
                vertex.fromBufferAttribute(position, i).applyMatrix4(glass.matrixWorld);
                return [vertex.x, vertex.z];
            });
            let best = Infinity;
            let gx = 0;
            let gz = 0;
            for (let i = 0; i < index.count; i++) {
                const [ax, az] = corners[index.getX(i)];
                const [bx, bz] = corners[index.getX(i % 3 === 2 ? i - 2 : i + 1)];
                const long = (bx - ax) ** 2 + (bz - az) ** 2;
                const share = long ? min(1, max(0, ((point.x - ax) * (bx - ax) + (point.z - az) * (bz - az)) / long)) : 0;
                const x = ax + (bx - ax) * share;
                const z = az + (bz - az) * share;
                const away = hypot(point.x - x, point.z - z);
                if (away < best) [best, gx, gz] = [away, x, z];
            }
            let ux = point.x - gx;
            let uz = point.z - gz;
            if (best < 0.1) [ux, uz] = [normal.x, normal.z];
            const long = hypot(ux, uz);
            if (long < 0.01) return false;
            ux /= long;
            uz /= long;
            // From outside back to the first face of the slab.
            ray.set(vertex.set(gx + ux * (best + 8), y - units.slab / 2, gz + uz * (best + 8)), spot.set(-ux, 0, -uz));
            ray.far = best + 8;
            const [hit] = ray.intersectObject(slab, false);
            const depth = hit ? ray.far - hit.distance : 0;
            if (depth < 0.3 || depth > 12 || depth < best - 0.6) return false;
            put([...codes(), text('d', gx, y - lift + 1.1, gz, gx + ux * depth, y - lift + 1.1, gz + uz * depth, floor)]);
            approach(gx + (ux * depth) / 2, y + 1.1, gz + (uz * depth) / 2, depth);
            return true;
        }

        // Works on the building as it stands and on its storeys taken apart. Every other mode puts the
        // building or the camera somewhere else.
        modes.define('measure', {
            over: ['floors'],
            enter() {
                if (modes.current !== 'floors') scenery.finish();
                key.setActive(true);
                bar.open();
                use(tool);
            },
            exit() {
                unhover?.();
                unhover = null;
                state.set('measure', '');
                drop();
                key.setActive(false);
                bar.close();
            },
            tap(hit, event) {
                before = { value: state.get('measure'), on: start.on, at: start.position.clone(), rest: start.rest.clone(), floor: start.floor };
                if (!hit) return;
                if (tool === 'p') twoPoints(hit, event);
                else if (!(hit.floor > 0) || !(tool === 'h' ? (storeyHeight(hit), true) : balconyDepth(hit))) ui.toast(note.textContent, { icon: 'measure' });
            },
        });
        // Two quick taps bring the camera closer, so the first of them was not meant as a point.
        app.on('doubletap', () => {
            if (!modes.isOn('measure') || !before) return;
            drop();
            start.on = before.on;
            start.position.copy(before.at);
            start.rest.copy(before.rest);
            start.floor = before.floor;
            state.set('measure', before.value);
            before = null;
            prompt();
        });
        app.shortcut('Backspace', () => {
            if (!modes.isOn('measure')) return false;
            if (start.on) drop();
            else put(codes().slice(0, -1));
        });

        // Alone again after the storeys have come back together.
        app.on('mode', (id) => { if (id === 'measure') bar.open(); });
        let looking = 0;
        app.on('floor', ({ floor, lift }) => {
            if (!modes.isOn('measure')) return;
            if (start.on && start.floor === floor) start.position.y = start.rest.y + lift;
            looking ||= setTimeout(() => {
                looking = 0;
                if (rulers.items.length) rulers.lookAgain();
            }, 250);
        });

        state.watch('measure', (value) => {
            if (!ready) return;
            if (value && !modes.isOn('measure')) modes.enter('measure');
            show();
        }, { now: false });
        app.on('ready', () => {
            ready = true;
            if (!state.get('measure')) return;
            modes.enter('measure');
            show();
        });
    },
};
