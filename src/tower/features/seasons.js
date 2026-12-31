import { choice, h } from '../ui/dom.js';
import { createFoliage } from './plants/foliage.js';
import './seasons.css';

const seasons = ['spring', 'summer', 'autumn', 'winter'];
const names = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
// Size against the tree list, which shows the garden after five years, and share of the leaves.
const sizes = {
    0: { height: 0.72, width: 0.62, full: 0.55 },
    5: { height: 1, width: 1, full: 0.9 },
    10: { height: 1.2, width: 1.3, full: 1 },
};
const dateSeason = (date) => seasons[Math.floor(((Number(date.slice(5, 7)) + 9) % 12) / 3)];

export default {
    id: 'seasons',
    install(app) {
        const { state, ui, light, model, units } = app;
        const query = new URLSearchParams(location.search).get('plants');
        const forced = ['low', 'high'].includes(query) ? query : null;
        const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;

        // `season` is what is shown. `seasonPick` is the choice behind it, 'auto' follows the date.
        const isSeason = (text) => (seasons.includes(text) ? text : undefined);
        state.define('seasonPick', { initial: 'auto', url: 'season', parse: isSeason });
        const wanted = () => (state.get('seasonPick') === 'auto' ? dateSeason(light.date) : state.get('seasonPick'));
        state.define('season', { initial: wanted(), url: false });
        state.define('growth', { initial: 5, parse: (text) => (text in sizes ? Number(text) : undefined) });
        // ?plants=0 hides them. ?plants=low and ?plants=high set the level of detail.
        state.define('plants', {
            initial: true,
            always: !!forced,
            parse: (text) => text !== '0',
            format: (on) => (on ? forced ?? '1' : '0'),
        });

        const season = choice([['auto', '自動'], ...seasons.map((id) => [id, names[id]])], (id) => state.set('seasonPick', id), { label: '季節' });
        const growth = choice([[0, '交屋'], [5, '5 年'], [10, '10 年']], (years) => state.set('growth', years), { label: '成長' });
        const shown = choice([[true, '顯示'], [false, '隱藏']], (on) => state.set('plants', on), { label: '植栽' });
        const line = (name, { el }) => h('div', { class: 'season-line' }, h('span', { class: 'name' }, name), el);
        const panel = ui.panel({ id: 'seasons', title: '四季', content: [line('季節', season), line('成長', growth), line('植栽', shown)] });
        ui.dock.add({ id: 'seasons', group: 'scene', label: '四季', order: 2, panel });

        let own = false;
        function follow() {
            own = true;
            state.set('season', wanted());
            own = false;
        }
        state.watch('seasonPick', (id) => {
            season.set(id);
            follow();
        });
        // Whoever else sets the season, a tour for example, has made a choice.
        state.watch('season', (id) => own || state.set('seasonPick', id), { now: false });
        app.on('light', follow);
        state.watch('growth', growth.set);
        state.watch('plants', shown.set);

        app.loadJson('plants.json').catch((error) => console.error(error)).then((data) => {
            const foliage = createFoliage(app, data, { tier: forced ?? (phone ? 'low' : 'high') });
            const { group } = foliage;

            // Weights of the four seasons and the three sizes glide to the new choice.
            const weights = seasons.map((id) => Number(id === state.get('season')));
            const size = { ...sizes[state.get('growth')] };
            foliage.setSeason(weights);
            foliage.setGrowth(size);
            const stops = {};
            function glide(name, step) {
                stops[name]?.();
                const time = parseFloat(app.token('--light')) || 0;
                let t = 0;
                let drawn = 0;
                stops[name] = app.animate((dt) => {
                    t = time ? Math.min(1, t + (dt * 1000) / time) : 1;
                    step(t * t * (3 - 2 * t));
                    // The shadows follow in a few steps, they cost more than the picture.
                    if (group.visible && (t === 1 || t - drawn > 0.24)) {
                        drawn = t;
                        app.refreshShadows();
                    }
                    return t < 1;
                });
            }
            state.watch('season', (id) => {
                const from = [...weights];
                glide('season', (t) => {
                    for (let i = 0; i < 4; i++) weights[i] = from[i] + (Number(seasons[i] === id) - from[i]) * t;
                    foliage.setSeason(weights);
                });
            }, { now: false });
            state.watch('growth', (years) => {
                const from = { ...size };
                const to = sizes[years] ?? sizes[5];
                glide('growth', (t) => {
                    for (const key in size) size[key] = from[key] + (to[key] - from[key]) * t;
                    foliage.setGrowth(size);
                });
            }, { now: false });

            function show() {
                const on = state.get('plants') && !state.get('xray');
                if (group.visible === on) return;
                group.visible = on;
                app.refreshShadows();
            }
            state.watch('plants', show);
            state.watch('xray', show);

            // Plants ride on their floor. The garden goes with the ground it stands on.
            function garden() {
                const dug = units.floors.some(({ n }) => n < 0 && model.floorState(n)?.visible);
                foliage.setFloor(0, 0, !dug && model.node('Site')?.visible !== false);
            }
            app.on('floor', ({ floor, lift, visible }) => {
                if (floor > 0) foliage.setFloor(floor, lift, visible);
                else garden();
            });
            for (const { n } of units.floors) {
                const now = n > 0 && model.floorState(n);
                if (now) foliage.setFloor(n, now.lift, now.visible);
            }
            garden();

            // `wind` belongs to the weather: 'winter' blows from the north-east, 'summer' from the
            // south-west. The leaves move only while it is on.
            let stop = null;
            const { wind } = foliage;
            state.watch('wind', (from) => {
                stop?.();
                stop = null;
                const angle = { winter: 55, summer: 215 }[from];
                if (angle !== undefined) {
                    wind.x = -Math.sin((angle * Math.PI) / 180);
                    wind.y = Math.cos((angle * Math.PI) / 180);
                }
                stop = app.animate((dt) => {
                    wind.z = Math.max(0, Math.min(1, wind.z + (from ? dt : -dt)));
                    wind.w += dt;
                    return !!from || wind.z > 0;
                });
            });

            // Compile before the first picture with plants, so that nothing stutters.
            foliage.ready().then(() => {
                app.scene.add(group);
                app.refreshShadows();
                app.emit('seasons:ready');
            });
        });
    },
};
