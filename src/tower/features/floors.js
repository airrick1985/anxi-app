import { button, choice, h, slider } from '../ui/dom.js';
import { createSprings, reducedMotion } from './space/motion.js';
import { sceneryOf } from './space/scenery.js';
import { createSleeve } from './space/sleeve.js';
import { createTags } from './space/tags.js';
import { windowOf } from './space/window.js';
import './floors.css';

const spread = 3; // metres added per storey, fully apart
const cellar = { spread: 15, base: 9 }; // the same between basements, and over the isolators
const away = 46; // how far a storey rises before it is gone
const fov = 32;
const uses = { '-1': '泳池・公設', '-2': '停車', '-3': '停車', '-4': '停車' };

const { cos, max, min, PI, round, sin } = Math;
const rad = PI / 180;
const clamp = (value, low, high) => min(high, max(low, value));

// Convex outline of points [x, z].
function hull(points) {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => {
        const out = [];
        for (const p of list) {
            while (out.length > 1) {
                const [a, b] = out.slice(-2);
                if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
                out.pop();
            }
            out.push(p);
        }
        return out.slice(0, -1);
    };
    return [...half(sorted), ...half(sorted.reverse())];
}

// The building taken apart like a physical sand table: all storeys pulled apart, one storey seen
// from above, or the basements. The three states `explode`, `level` and `basement` say what is
// shown, everything else follows from them.
export default {
    id: 'floors',
    install(app) {
        const { meta, model, modes, state, ui, units, view } = app;
        const { floors } = units;
        const { bounds, ground = 0 } = meta;
        const scenery = sceneryOf(app);
        const sleeve = createSleeve(app);
        const order = units.indexOfFloor;
        const upper = floors.filter(({ n }) => n > 0);
        const lower = floors.filter(({ n }) => n < 0);
        const top = order.get(upper.at(-1).n);
        const homes = upper.filter((floor) => floor.units?.length);
        const rank = new Map([...upper, ...lower].map((floor) => [floor.n, (floor.n > 0 ? upper : lower).indexOf(floor)]));
        const roofless = bounds.height + 2;

        state.define('explode', {
            initial: 0,
            parse: (text) => clamp(Number(text), 0, 1),
            format: (value) => String(round(value * 100) / 100),
        });
        state.define('level', {
            initial: '',
            parse: (text) => (model.floor(Number(text)) ? Number(text) : undefined),
        });
        state.define('basement', { initial: false });

        // One spring per storey and one for the height at which the core is cut off.
        const cut = floors.length;
        const springs = createSprings(cut + 1);
        springs.goal[cut] = springs.at[cut] = roofless;
        const gone = new Array(floors.length).fill(false);
        const liftOf = (n) => springs.at[order.get(n)];
        let running = false;
        let ready = false;
        let own = false; // the change comes from the controls below
        let ride = null; // the camera follows the slider
        let last = homes[homes.length >> 1].n;

        const now = () => ({
            explode: state.get('explode'),
            level: state.get('level') === '' ? null : Number(state.get('level')),
            basement: state.get('basement'),
        });
        const tabOf = ({ level, basement }) => (basement || level < 0 ? 'basement' : level === null ? 'explode' : 'level');

        /* Controls */
        const tabs = choice([['explode', '拉開'], ['level', '單層'], ['basement', '地下']], showTab, { label: '分層方式' });
        const apart = slider({ max: 1, step: 0.01, label: '拉開程度', oninput: (value) => pull(value) });
        const levels = slider({ max: upper.length - 1, label: '樓層', oninput: (i) => choose(upper[i].n) });
        const name = h('b', { class: 'value space-level' });
        const cellars = choice([['', '全部'], ...lower.map(({ n }) => [n, units.floorLabel(n)]).reverse()], (n) => put(n === '' ? { basement: true, level: '' } : { level: n }), { label: '地下層' });
        const spaces = button('車位', () => state.set('parking', units.floorLabel(now().level)), { icon: 'M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5zM9.5 17V7h3a3 3 0 0 1 0 6h-3' });
        const parts = {
            explode: h('div', { class: 'space-part' }, apart.el),
            level: h('div', { class: 'space-part' },
                button('', () => step(-1), { icon: 'down', title: '下一層' }),
                levels.el,
                button('', () => step(1), { icon: 'up', title: '上一層' }),
                name),
            basement: h('div', { class: 'space-part' }, cellars.el, spaces),
        };
        const bar = ui.bar({
            id: 'floors',
            label: '分層',
            content: [tabs.el, ...Object.values(parts), button('', () => modes.exit('floors'), { icon: 'close', title: '結束分層' })],
        });
        const key = ui.dock.add({
            id: 'floors',
            group: 'building',
            label: '分層',
            order: 1,
            onclick() {
                if (modes.current !== 'floors') showTab('explode');
                else if (bar.isOpen) modes.exit('floors');
                else bar.open();
            },
        });

        // Several states change at once, the scene follows once.
        function put(next) {
            own = true;
            for (const [name, value] of Object.entries(next)) state.set(name, value);
            own = false;
            apply();
        }
        function showTab(tab) {
            if (tab === 'explode') put({ level: '', basement: false, explode: state.get('explode') || 1 });
            else if (tab === 'level') put({ basement: false, level: last });
            else put({ level: '', basement: true });
        }
        const choose = (n) => put({ basement: false, level: n });
        function step(by) {
            const { level } = now();
            const list = level < 0 ? lower : upper;
            const next = list[list.findIndex(({ n }) => n === level) + by];
            if (next) put({ level: next.n });
        }
        function pull(value) {
            own = true;
            state.set('explode', value);
            own = false;
            const from = springs.at[top] / (spread * rank.get(upper.at(-1).n));
            if (!ride) {
                const { target, size } = stack(from);
                const screen = windowOf(app, fov);
                ride = { screen, zoom: view.distance / screen.dist(...size), rise: view.pose().target[1] - target[1] };
            }
            apply({ fly: false });
        }
        for (const [code, by] of [['ArrowUp', 1], ['ArrowDown', -1]])
            app.shortcut(code, () => (modes.current === 'floors' && now().level !== null ? step(by) : false));

        /* The column of storey names */
        const tags = createTags(app, { side: 'left', onpick: (id) => (id === 'isolators' ? state.set('xray', true) : put({ level: id })) });
        const circle = (radius, y) => Float32Array.from({ length: 72 }, (_, i) => [cos((i / 3 | 0) * 15 * rad) * radius, y, sin((i / 3 | 0) * 15 * rad) * radius][i % 3]);
        const outline = hull(units.list.flatMap(({ polygon }) => polygon));
        const plate = (n) => Float32Array.from(outline.flatMap((p) => units.toWorld(p, n, -units.slab / 2).toArray()));
        const tagOf = ({ n, y, kind }) => ({
            id: n,
            content: n < 0 ? `${units.floorLabel(n)} ${uses[n] ?? ''}` : units.floorLabel(n),
            points: n < 0 ? circle(bounds.radius * 0.93, y + 1.5) : kind === 'lobby' ? circle(bounds.radius * 0.53, y + 2) : plate(n),
            ring: true,
            lift: () => springs.at[order.get(n)],
        });
        const upperTags = upper.map(tagOf).reverse();
        const lowerTags = lower.map(tagOf).reverse();
        const isolators = { id: 'isolators', content: '隔震層', points: circle(bounds.radius * 0.94, lower[0].y - 2), ring: true };
        let shownTags = '';
        function showTags({ explode, level, basement }) {
            const next = !modes.current ? '' : level !== null ? `one ${level}` : basement ? 'cellar' : explode > 0.02 ? 'stack' : '';
            if (next === shownTags) return;
            shownTags = next;
            if (next === 'stack') tags.set(upperTags);
            else if (next === 'cellar') tags.set([...lowerTags, isolators]);
            else tags.set([...upperTags, ...lowerTags].filter(({ id }) => next && id === level));
            tags.mark(level);
        }

        /* Names of the two homes on the storey seen from above */
        let homeLabels = [];
        let labelled = null;
        function showHomes(level) {
            const floor = level > 0 ? level : null;
            if (floor === labelled) return;
            labelled = floor;
            for (const label of homeLabels) label.remove();
            homeLabels = units.list.filter(({ id }) => floor && units.has(id, floor)).map(({ id, label }) => {
                const spot = units.center(id, floor);
                spot.y = 0;
                return Object.assign(
                    ui.label(h('span', {}, h('b', {}, label), ` ${units.facing(id, floor)}`), spot, {
                        class: 'space-home',
                        onclick: () => state.get('unit') !== undefined && state.set('unit', `${floor}${id}`),
                    }),
                    { base: units.floor(floor).y + 3.2 },
                );
            });
        }

        /* Camera */
        const width = bounds.radius * 1.9;
        function stack(share) {
            const high = bounds.height - ground + spread * rank.get(upper.at(-1).n) * share;
            return { target: [0, ground + high / 2, 0], el: 13, size: [width * 1.45, high * 1.14 + 12] };
        }
        function pose({ explode, level, basement }) {
            if (level !== null) {
                const lift = springs.goal[order.get(level)];
                return { target: [0, units.floor(level).y + lift, 0], el: 50, size: [width * 1.05, width] };
            }
            if (basement) {
                const high = cellar.base + cellar.spread * (lower.length - 1) + 8 - lower[0].y;
                return { target: [0, lower[0].y - 4 + high / 2, 0], el: 30, size: [width * 1.3, high * 0.9 + width * 0.57] };
            }
            return stack(explode);
        }
        function fly() {
            // Pictures wider or lower than the usual limits.
            Object.assign(view.limits, { high: bounds.height * 2, low: -60, minY: now().basement || now().level < 0 ? -80 : ground + 1.3 });
            const { target, el, size } = pose(now());
            const screen = windowOf(app, fov);
            const dist = screen.dist(...size);
            view.flyTo({ target, el, dist, fov }, { duration: ready ? 1300 : 0 });
        }

        /* Storeys */
        function aim({ explode, level, basement }) {
            const tab = tabOf({ level, basement });
            const from = level === null ? (tab === 'basement' ? -1 : Infinity) : level;
            for (const [i, { n }] of floors.entries()) {
                const rest = n > 0 ? spread * rank.get(n) * explode : tab === 'basement' && level === null ? cellar.base + cellar.spread * rank.get(n) : 0;
                gone[i] = n > from;
                springs.goal[i] = rest + (gone[i] ? away : 0);
                // The upper storeys lead on the way out, the lower ones on the way back.
                springs.time[i] = gone[i] ? 0.2 + 0.006 * (floors.length - i) : 0.26 + 0.008 * max(0, i);
            }
            springs.goal[cut] = level > 0 ? units.floor(level).y - 0.45 : roofless;
        }
        // Out of sight once it has risen most of the way, back as soon as it is wanted.
        function dress() {
            const { level, basement } = now();
            const tab = modes.current === 'floors' ? tabOf({ level, basement }) : 'explode';
            const below = tab === 'basement';
            const seen = (i) => !gone[i] || springs.goal[i] - springs.at[i] > away * 0.4;
            for (const [i, { n }] of floors.entries()) if (n > 0) model.setVisible(n, seen(i));
            const open = below ? lower.filter(({ n }) => seen(order.get(n))).map(({ n }) => n) : [];
            const wish = !below ? '' : open.join() || 'closed';
            if (wish === dressed) return;
            dressed = wish;
            scenery.want('floors', below ? { hide: ['Site', 'Podium', 'Core'], show: level === null ? ['Structure_Isolators'] : [], dig: open, bare: true } : null);
        }
        let dressed = '';
        function draw() {
            for (const { n } of floors) model.setLift(n, liftOf(n));
            const whole = springs.at[cut] >= roofless - 0.01;
            const calm = whole && springs.at[top] === 0;
            sleeve.wear(!calm);
            if (!calm) sleeve.shape(liftOf, whole ? 1e4 : springs.at[cut]);
            for (const label of homeLabels) label.position.y = label.base + liftOf(labelled);
            dress();
        }
        function tick(dt) {
            const moving = springs.step(dt);
            draw();
            if (ride) {
                const { target, size } = stack(springs.at[top] / (spread * rank.get(upper.at(-1).n)));
                view.flyTo({ target: [0, target[1] + ride.rise, 0], dist: ride.screen.dist(...size) * ride.zoom }, { duration: 0 });
            }
            if (moving) return true;
            running = false;
            ride = null;
            return false;
        }
        function go() {
            if (reducedMotion.matches || !ready) {
                springs.jump();
                draw();
                app.draw();
            } else if (!running) {
                running = true;
                app.animate(tick);
            }
        }
        function finish() {
            springs.jump();
            draw();
        }
        scenery.onFinish(finish);

        let flown = '';
        function apply({ fly: flying = true } = {}) {
            const want = now();
            const on = want.explode > 0 || want.level !== null || want.basement;
            if (modes.current !== 'floors') {
                if (!on) return;
                modes.enter('floors');
            }
            if (want.level > 0) last = want.level;
            aim(want);
            draw();
            const tab = tabOf(want);
            tabs.set(tab);
            for (const [id, el] of Object.entries(parts)) el.hidden = id !== tab;
            apart.set(want.explode);
            cellars.set(want.level ?? '');
            spaces.hidden = uses[want.level] !== '停車';
            if (want.level > 0) {
                levels.set(rank.get(want.level));
                name.textContent = units.floorLabel(want.level);
                levels.el.setAttribute('aria-valuetext', name.textContent);
            }
            showTags(want);
            showHomes(want.level);
            const here = JSON.stringify(want);
            if (flying) ride = null;
            if (flying && here !== flown && !(state.get('cam') && !ready)) fly();
            flown = here;
            go();
        }

        modes.define('floors', {
            enter() {
                scenery.finish();
                if (ready || !state.get('cam')) scenery.remember();
                key.setActive(true);
                bar.open();
            },
            exit() {
                own = true;
                state.set('explode', 0);
                state.set('level', '');
                state.set('basement', false);
                own = false;
                key.setActive(false);
                bar.close();
                ride = null;
                flown = '';
                showTags(now());
                showHomes(null);
                aim(now());
                // The next mode finds the building whole and the camera at home.
                const next = modes.current;
                if (next && next !== 'measure') finish();
                else go();
                scenery.goBack(next && !['structure', 'measure'].includes(next) ? { duration: 0 } : {});
            },
            tap(hit) {
                if (!hit || hit.floor === null) return;
                const { level } = now();
                if (hit.floor !== level) put({ level: hit.floor });
                else homeLabels[units.list.findIndex(({ id }) => id === hit.unitId)]?.el.click();
            },
        });

        // Back from measuring.
        app.on('mode', (id) => { if (id === 'floors' && !modes.tool) bar.open(); });

        // Someone else, such as a link, the tour or the remote control, set a state.
        function changed() {
            if (own || !ready) return;
            const { explode, level, basement } = now();
            if (!explode && level === null && !basement) modes.exit('floors');
            else apply();
        }
        for (const name of ['explode', 'level', 'basement']) state.watch(name, changed, { now: false });
        app.on('resize', () => {
            if (ready && modes.current === 'floors') fly();
        });
        app.on('ready', () => {
            apply();
            ready = true;
        });
    },
};
