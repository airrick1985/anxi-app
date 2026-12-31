import * as T from 'three';
import { button, choice, h, icon } from '../ui/dom.js';
import { labelOf, loadParking, statuses, types } from './parking/data.js';
import { createPlan, layer } from './parking/plan.js';
import { createStalls } from './parking/stalls.js';
import './parking/parking.css';

const fov = 8; // Seen from far above, which is as good as a drawing without perspective
const flat = 89;
const ids = [...statuses, ...types].map(({ id }) => id);
const { hypot, max, min, PI, tan } = Math;
const half = tan((fov * PI) / 360);

// The parking levels as a plan. The state `parking` is a space ('B3-012'), a level ('B3'), 'on'
// for the first level, or ''. `parkingOnly` holds the filter, as in 'available.ev'.
export default {
    id: 'parking',
    install(app) {
        const { camera, modes, stage, state, ui, units, view } = app;
        // Where to go back to. As a state it survives a tour, which puts all states back.
        state.define('parkingBefore', { initial: null, url: false });
        state.define('parkingOnly', { initial: '', parse: (text) => text.split('.').filter((id) => ids.includes(id)).join('.') });
        state.define('parking', { initial: '', parse: (text) => (/^(on|B\d+(-\w+)?)$/.test(text) ? text : '') });

        let levels = null;
        let level = null; // the one on screen
        let spot = null; // the chosen space
        let on = false;
        let near = false; // the camera came closer by itself
        let stalls = null;
        const plans = new Map();
        const height = units.floor(-2)?.y ?? -9; // All levels are drawn at this height

        const only = () => state.get('parkingOnly').split('.').filter(Boolean);
        const passes = (picked) => (one) =>
            [[statuses, one.status], [types, one.type]].every(([list, id]) => {
                const wanted = list.filter((item) => picked.includes(item.id));
                return !wanted.length || wanted.some((item) => item.id === id);
            });

        /* Levels, at the place of the header */

        const pick = choice([], () => {});
        const switcher = h('div', { class: 'dark overlay parking-levels', hidden: true });
        ui.host.append(switcher);

        /* Legend and filter in one */

        const mark = (id) => h('i', { class: `parking-mark ${id}` }, { standard: '標', large: '大' }[id] ?? (id === 'ev' ? icon('M13 2 5 14h6l-2 8 10-13h-7l3-7z') : null));
        const chips = new Map([...statuses, ...types].map(({ id, label }) => {
            const count = h('b', {});
            return [id, { count, el: h('button', { type: 'button', class: 'legend-item', onclick: () => toggle(id) }, mark(id), label, count) }];
        }));
        const row = (list) => h('div', { class: 'parking-row' }, list.map(({ id }) => chips.get(id).el));
        const legend = h('section', { class: 'dark legend parking-legend', 'aria-label': '圖例與篩選' }, row(statuses), row(types));
        function toggle(id) {
            const picked = only();
            state.set('parkingOnly', ids.filter((one) => (one === id) !== picked.includes(one)).join('.'));
        }
        function renderLegend() {
            const picked = only();
            for (const list of [statuses, types]) {
                const own = picked.filter((id) => list.some((item) => item.id === id));
                // How many there are of each among what the other row lets through
                const among = level.spots.filter(passes(picked.filter((id) => !own.includes(id))));
                for (const { id } of list) {
                    const { el, count } = chips.get(id);
                    el.setAttribute('aria-pressed', String(!own.length || own.includes(id)));
                    count.textContent = among.filter((one) => one.status === id || one.type === id).length;
                }
            }
        }

        /* The card of the chosen space */

        const facts = Object.fromEntries(['編號', '樓層', '類型', '尺寸', '狀態'].map((name) => {
            const el = h('dd', {});
            return [name, { el, row: h('div', {}, h('dt', {}, name), el) }];
        }));
        const card = ui.panel({
            id: 'parking',
            title: '',
            content: h('dl', { class: 'facts' }, Object.values(facts).map(({ row: el }) => el)),
            // Another panel that took its place is open one task later.
            onclose: () => queueMicrotask(() => { if (on && !ui.openPanel) state.set('parking', level.id); }),
        });
        function renderCard() {
            card.setTitle(h('span', {}, `${level.id} · ${spot.code}`), h('span', { class: `tag parking-tag ${spot.status}` }, mark(spot.status), labelOf(statuses, spot.status)));
            const values = {
                編號: spot.code,
                樓層: level.id,
                類型: labelOf(types, spot.type),
                尺寸: `${spot.w.toFixed(1)} × ${spot.d.toFixed(1)} m`,
                狀態: labelOf(statuses, spot.status),
            };
            for (const [name, text] of Object.entries(values)) facts[name].el.textContent = text;
        }

        /* Drawing */

        let notes = [];
        let tag = null;
        function draw() {
            for (const [id, { group }] of plans) group.visible = id === level.id;
            stalls.set(level.spots, passes(only()), spot, height);
        }
        function annotate() {
            for (const note of [...notes, tag]) note?.remove();
            tag = null;
            notes = [
                ui.label('車梯・梯廳', [0, height, 0], { class: 'parking-note core' }),
                ...plans.get(level.id).ramps.map(({ text, spot: [x, z] }) => ui.label(text, [x, height, z], { class: 'parking-note' })),
            ];
            if (spot) tag = ui.label([icon('check'), `${level.id} · ${spot.code}`], [spot.x, height, spot.z], { class: 'parking-note chosen' });
        }
        // Pixels of the page for one metre of the plan.
        const scale = () => stage.size.height / (2 * tan((camera.fov * PI) / 360) * max(1, camera.position.y - height));
        app.on('frame', () => {
            if (!on) return;
            const { uniforms } = stalls;
            const { elements: e } = camera.matrixWorld;
            uniforms.right.value.set(e[0], e[2]).normalize();
            uniforms.up.value.set(e[4], e[6]).normalize();
            const css = min(12, max(4, stage.size.width * 0.003125)) / 4; // the art direction is 1280 wide
            const wide = (2.5 * scale()) / css;
            uniforms.unit.value = css * app.renderer.getPixelRatio();
            const digits = min(14, (wide - 4) / 1.8);
            uniforms.digits.value = digits * css < 10.5 ? 0 : digits;
            uniforms.sign.value = wide < 24 ? 0 : 14;
            if (!tag) return;
            // Beyond the nose of the space. The label is wider than it is high.
            const turn = (spot.angle * PI) / 180;
            const across = Math.abs(Math.cos(turn) * e[0] - Math.sin(turn) * e[2]);
            if (stage.size.width < 720) {
                // Over it where the screen has no room at its side.
                const { x, y } = uniforms.up.value;
                const way = (spot.d * Math.abs(Math.cos(turn) * x - Math.sin(turn) * y) + spot.w * across) / 2 + 26 / scale();
                tag.position.set(spot.x + x * way, height, spot.z + y * way);
                return;
            }
            const way = spot.d / 2 + ((24 + 36 * across) * css) / scale();
            tag.position.set(spot.x + Math.cos(turn) * way, height, spot.z - Math.sin(turn) * way);
        });

        /* Camera */

        function overview() {
            const { width, height: tall } = stage.size;
            const across = 2 * plans.get(level.id).wall;
            // The viewer fits the height, or 0.74 of it across on narrow screens.
            return { target: [0, height, 0], dist: ((across * 1.13) / 2 / half) * max(1, min(1.25, (0.8 * tall) / width)) };
        }
        function approach(options) {
            near = true;
            // The space becomes 64 pixels wide, so that both of its signs can be read.
            const goal = (spot.w * scale() * view.distance) / 64;
            view.flyTo({ target: [spot.x * 0.92, height, spot.z * 0.92], el: flat, dist: min(view.distance, goal), fov }, { keep: false, ...options });
        }

        /* On and off */

        function enter() {
            const before = state.get('parkingBefore') ?? home(linked);
            state.set('parkingBefore', before);
            on = true;
            Object.assign(view.limits, { low: height, high: height, minY: -100, minEl: flat, maxEl: flat, minDist: 90, maxDist: 1100, radius: 40 });
            camera.layers.set(layer);
            stalls.mesh.visible = true;
            switcher.hidden = false;
            const bar = ui.host.querySelector('.deck-row .bar');
            bar.before(legend);
        }
        // What the visitor came from: { view, cam, from: states that show it again }
        const home = (byLink) => ({ view: state.get('view'), cam: byLink ? null : state.get('cam'), from: origin });
        let origin = {};
        function exit() {
            on = false;
            const { view: preset, cam } = state.get('parkingBefore');
            state.set('parkingBefore', null);
            for (const note of [...notes, tag]) note?.remove();
            notes = [];
            tag = level = spot = null;
            for (const { group } of plans.values()) group.visible = false;
            stalls.mesh.visible = false;
            switcher.hidden = true;
            legend.remove();
            card.close();
            state.set('parking', '');
            camera.layers.set(0);
            view.resetLimits();
            // Shadows drawn meanwhile would have been those of the plan.
            app.refreshShadows();
            if (state.get('tour')) return;
            // The next mode starts from the visitor's own view.
            const options = returning || (modes.current && !['structure', 'measure'].includes(modes.current)) ? { duration: 0 } : {};
            if (!cam) view.go(preset, options);
            else {
                state.set('cam', cam);
                const [x, y, z, az, el, dist, lens] = cam;
                view.flyTo({ target: [x, y, z], az, el, dist, fov: lens }, { keep: false, ...options });
            }
        }
        // Back to where the visitor came from: the basement or the shared rooms.
        let returning = false;
        function leave() {
            const { from } = state.get('parkingBefore');
            const { n } = level;
            returning = Object.keys(from).length > 0;
            state.set('parking', '');
            returning = false;
            for (const [key, value] of Object.entries(from)) state.set(key, key === 'level' && value !== '' ? n : value);
        }

        function follow(text) {
            if (!levels) return;
            if (!text) return modes.exit('parking');
            const place = levels.find(({ id }) => id === text.split('-')[0]) ?? levels[0];
            const chosen = place.spots.find(({ id }) => id === text) ?? null;
            const fresh = !on;
            if (fresh) {
                origin = Object.fromEntries(['amenity', 'route', 'level', 'basement'].map((key) => [key, state.get(key)]).filter(([, value]) => value));
                modes.enter('parking');
            }
            level = place;
            spot = chosen;
            if (!plans.has(level.id)) plans.set(level.id, createPlan(app, level, { floor: height, ways }));
            pick.set(level.id);
            draw();
            annotate();
            renderLegend();
            if (spot) {
                renderCard();
                card.open();
            } else card.close();
            if (fresh && !(linked && state.get('cam'))) {
                state.set('cam', null);
                const { target, dist } = overview();
                view.flyTo({ target, az: 180, el: flat, dist: dist * 1.1, fov }, { duration: 0, keep: false });
                view.flyTo({ dist }, { duration: linked ? 0 : 600, keep: false });
                near = false;
            }
            if (spot && !stalls.uniforms.digits.value && !fresh) approach();
            else if (!spot && near) {
                near = false;
                view.flyTo({ ...overview(), el: flat, fov }, { keep: false });
            }
        }

        /* On the plan */

        const ray = new T.Raycaster();
        const sheet = new T.Plane(new T.Vector3(0, 1, 0), -height);
        const point = new T.Vector3();
        const screen = new T.Vector2();
        function pointAt({ clientX, clientY }) {
            const { width, height: tall } = stage.size;
            ray.setFromCamera(screen.set((clientX / width) * 2 - 1, 1 - (clientY / tall) * 2), camera);
            return ray.ray.intersectPlane(sheet, point);
        }
        // The nearest space, at most a finger's half width away.
        function spotAt(event) {
            const at = pointAt(event);
            const shown = passes(only());
            let best = null;
            let least = 22 / scale();
            for (const one of at ? level.spots : []) {
                const turn = (one.angle * PI) / 180;
                const [x, z] = [at.x - one.x, at.z - one.z];
                const along = Math.abs(x * Math.cos(turn) - z * Math.sin(turn)) - one.d / 2;
                const aside = Math.abs(x * Math.sin(turn) + z * Math.cos(turn)) - one.w / 2;
                const away = hypot(max(0, along), max(0, aside)) + min(0, max(along, aside)) * 1e-3;
                if (away < least && shown(one)) [best, least] = [one, away];
            }
            return best;
        }
        modes.define('parking', {
            enter, exit,
            tap(_, event) {
                const next = spotAt(event);
                state.set('parking', next?.id ?? level.id);
            },
        });
        // A tap opens the card, which moves the legend under the finger before the browser sends
        // its click there.
        app.canvas.addEventListener('touchend', (event) => { if (on && event.cancelable) event.preventDefault(); }, { passive: false });
        // The viewer would come closer to the building, which is not there.
        app.on('doubletap', ({ event }) => {
            if (!on || !pointAt(event)) return;
            view.flyTo({ target: [point.x, height, point.z], el: flat, dist: max(view.limits.minDist, view.distance * 0.5), fov }, { keep: true });
        });
        app.shortcut('Escape', () => (on && !ui.hidden ? leave() : false));
        // The other tools are about the building, so it comes back first.
        ui.host.querySelector('.dock').addEventListener('click', (event) => {
            const key = event.target.closest('.dock-key')?.dataset.feature;
            if (on && key && !['photo', 'share', 'ar', 'remote'].includes(key)) state.set('parking', '');
        }, true);

        let linked = true;
        let ways = [];
        app.on('ready', async () => {
            try {
                const [data, routes] = await Promise.all([loadParking(app), app.loadJson('routes.json')]);
                levels = data.levels;
                ways = (routes?.routes.find(({ id }) => id === 'drive')?.paths ?? []).flat()
                    .filter(({ from, to, points }) => from < 0 && to < from && points[0]?.arc);
            } catch (error) {
                console.error('Parking plan failed to load', error);
                return;
            }
            stalls = createStalls(app, max(...levels.map(({ spots }) => spots.length)));
            const { el, set } = choice(levels.map(({ id }) => [id, id]), (id) => state.set('parking', id), { label: '停車樓層' });
            pick.set = set;
            switcher.append(el, button('', leave, { icon: 'close', title: '結束停車平面' }));
            state.watch('parking', follow);
            state.watch('parkingOnly', () => {
                if (!on) return;
                if (spot && !passes(only())(spot)) return state.set('parking', level.id);
                draw();
                renderLegend();
            }, { now: false });
            linked = false;
        });
    },
};
