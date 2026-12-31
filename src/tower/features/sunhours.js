import { button, h } from '../ui/dom.js';
import { createLabels } from './sun/labels.js';
import { createLegend, dayText, hoursText } from './sun/look.js';
import { createPaint } from './sun/paint.js';
import { createStudy } from './sun/study.js';
import './sun/sunhours.css';

// The hours of direct sun of every home on the chosen day, as a map on the building. solar.js
// has the key that starts it and the choice of the day.
export default {
    id: 'sunhours',
    install(app) {
        const { light, meta, modes, sales, state, ui, units, view } = app;
        // The scene that the map needs: a fixed clear day and no other lamps.
        const fixed = { time: 600, weather: 'clear', wind: '', live: false, status: '' };
        // What it was before. A state of its own, so that a tour, which notes all states and puts
        // them back, does not lose it. It is put back in this order, the lamps before the demo.
        state.define('sunBefore', { initial: null, url: false });
        state.define('sunhours', { initial: false });

        const study = createStudy(app, { size: matchMedia('(pointer: coarse)').matches ? 1024 : 2048 });
        const paint = createPaint(app);
        const labels = createLabels(app);
        const legend = createLegend(ui, () => state.set('sunhours', false));
        const cache = new Map(); // day → result of the study
        let on = false;
        let shown = null; // the result on the building
        let busy = false;
        let fed = false;

        const homes = units.floors.flatMap(({ n, units: present = [] }) => present.map((unitId) => ({ unitId, floor: n })));
        const hoursOf = (key) => shown?.homes.get(key)?.hours;

        /* The figures */

        function feed(result) {
            if (!result && !fed) return;
            fed = !!result;
            for (const { unitId, floor } of homes) sales.set(unitId, floor, { sunHours: result?.homes.get(floor + unitId)?.hours });
        }
        function show(result) {
            shown = result;
            if (!on) return;
            paint.set(({ unitId, floor }) => hoursOf(floor + unitId));
            paint.show(true);
            labels.show((key) => hoursOf(key)?.toFixed(1) ?? '未計算');
            renderCard();
        }
        // One day at a time. While the visitor drags through the year the map follows with the
        // days that it gets done, and ends on the last one.
        async function update() {
            const { date } = light;
            const known = cache.get(date);
            if (known) {
                feed(known);
                show(known);
                return;
            }
            // The card of a home must not show the hours of another day.
            feed(null);
            if (!on || busy) return;
            busy = true;
            let result = null;
            try {
                result = await study.run(date);
                if (result) cache.set(date, result);
            } catch (error) {
                console.error('Sunlight hours failed', error);
            }
            busy = false;
            if (light.date === date) {
                feed(result);
                show(result);
            } else {
                if (result) show(result);
                update();
            }
        }

        /* The card of the chosen home */

        const facts = Object.fromEntries(['直射日照', '日期', '朝向', '坪數', '玻璃平均', '白晝'].map((name) => {
            const el = h('dd', {});
            return [name, { el, row: h('div', {}, h('dt', {}, name), el) }];
        }));
        const card = ui.panel({
            id: 'sunhome',
            title: '',
            content: [
                h('dl', { class: 'facts sun-facts' }, Object.values(facts).map(({ row }) => row)),
                button('陽台視野', () => state.set('outlook', true), { icon: 'outlook', class: 'primary' }),
            ],
            // Another panel that took its place is open one task later.
            onclose: () => queueMicrotask(() => { if (on && !ui.openPanel) state.set('unit', ''); }),
        });
        const chosen = () => homes.find(({ unitId, floor }) => floor + unitId === state.get('unit'));
        function renderCard() {
            const home = chosen();
            if (!on || !home) return;
            const { unitId, floor } = home;
            const result = shown?.homes.get(floor + unitId);
            const record = sales.get(unitId, floor);
            card.setTitle(h('span', {}, `${units.floorLabel(floor)} · ${units.unit(unitId).label ?? unitId}`));
            const values = {
                直射日照: hoursText(result?.hours),
                日期: dayText(shown?.date ?? light.date),
                朝向: units.facing(unitId, floor),
                坪數: record?.ping ? `${record.ping.toFixed(1)} 坪` : '—',
                玻璃平均: hoursText(result?.mean),
                白晝: hoursText(shown?.day),
            };
            for (const [name, text] of Object.entries(values)) facts[name].el.textContent = text;
        }
        // insist: the visitor has just chosen a home, so its card replaces an open panel.
        function openCard(insist) {
            if (!on || !chosen()) return;
            renderCard();
            if (insist || !ui.openPanel) card.open();
        }
        app.on('panel', (id) => { if (!id && on) queueMicrotask(() => openCard()); });
        // On narrow screens the card and the legend cover the lower homes, so the camera aims lower.
        const { height } = meta.bounds;
        const middle = height * 0.49;
        const aimAt = (home) => (home && app.stage.size.width < 720 ? Math.min(middle, units.floor(home.floor).y) : middle);
        let lowered = false;
        state.watch('unit', (key) => {
            labels.mark();
            if (!on) return;
            const home = chosen();
            const lead = !state.get('tour');
            const aim = aimAt(home);
            const next = {};
            if (lowered || aim < middle) next.target = [0, aim, 0];
            // The map stays in view. Only a home on the far side turns the building.
            if (home && !labels.faces(key)) next.az = units.bearing(home.unitId, home.floor);
            lowered = aim < middle;
            if (home) openCard(true);
            else card.close();
            if (lead && Object.keys(next).length) view.flyTo(next);
        }, { now: false });

        /* On and off */

        // All storeys from the side, as large as the screen allows, so that every home shows its
        // hours. A link that holds a camera and a tour keep their own.
        function overlook() {
            if (state.get('tour') || (linked && state.get('cam'))) return;
            state.set('cam', null);
            const aim = aimAt(chosen());
            lowered = aim < middle;
            view.flyTo({ target: [0, aim, 0], el: 6, dist: height * 2, fov: 32 }, { keep: false });
        }
        function enter() {
            const before = state.get('sunBefore') ?? {
                ...Object.fromEntries(Object.keys(fixed).map((key) => [key, state.get(key)])),
                view: state.get('view'),
                cam: state.get('cam'),
            };
            state.set('sunBefore', before);
            for (const key of Object.keys(fixed).reverse()) state.set(key, fixed[key]);
            on = true;
            document.body.classList.add('sunhours');
            legend.show();
            update();
            openCard();
            overlook();
        }
        function exit() {
            on = false;
            lowered = false;
            document.body.classList.remove('sunhours');
            legend.hide();
            labels.hide();
            paint.show(false);
            card.close();
            const { time, live, status, view: preset, cam, ...others } = state.get('sunBefore');
            state.set('sunBefore', null);
            for (const [key, value] of Object.entries({ time, ...others, status, live })) state.set(key, value);
            state.set('sunhours', false);
            // The tour and a home that is being looked out of lead the camera themselves.
            if (state.get('tour') || state.get('outlook')) return;
            // Other modes start from the visitor's own view.
            const options = modes.current && !['structure', 'measure'].includes(modes.current) ? { duration: 0 } : {};
            if (!cam) view.go(preset, options);
            else {
                state.set('cam', cam);
                const [x, y, z, az, el, dist, fov] = cam;
                view.flyTo({ target: [x, y, z], az, el, dist, fov }, { keep: false, ...options });
            }
        }
        modes.define('sunhours', {
            enter, exit,
            tap(hit) {
                if (hit?.unitId && units.has(hit.unitId, hit.floor)) state.set('unit', hit.floor + hit.unitId);
            },
        });
        // A tap opens the card, which moves the legend under the finger before the browser sends
        // its click there.
        app.canvas.addEventListener('touchend', (event) => { if (on && event.cancelable) event.preventDefault(); }, { passive: false });
        // Whoever changes the hour, the weather or the lamps wants to see that, not this map.
        for (const key of Object.keys(fixed)) {
            state.watch(key, (value) => {
                if (!on || value === fixed[key]) return;
                state.set('sunBefore', { ...state.get('sunBefore'), [key]: value });
                state.set('sunhours', false);
            }, { now: false });
        }
        // The preset views are for the building in its present state.
        ui.host.querySelector('.dock').addEventListener('click', (event) => {
            if (!on || !event.target.closest('[data-feature="view"]')) return;
            event.stopPropagation();
            ui.views.toggle();
        }, true);

        let linked = true;
        app.on('ready', () => {
            state.watch('sunhours', (wanted) => (wanted ? modes.enter('sunhours') : modes.exit('sunhours')));
            linked = false;
            state.watch('date', () => { if (on || fed || cache.size) update(); }, { now: false });
        });
    },
};
