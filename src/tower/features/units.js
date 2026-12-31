import * as T from 'three';
import { button, h } from '../ui/dom.js';
import { celebrate, celebrating, endCelebration } from './sales/celebrate.js';
import { fits, parseFilter } from './sales/filter.js';
import { createHomes } from './sales/homes.js';
import { area, badge, homeName, keyOf, placeOf, price, sunshine, swatch, unitName } from './sales/look.js';
import './units.css';

const lens = 32;
const { atan2, max, min, PI, tan } = Math;
const half = tan((lens * PI) / 360);

export default {
    id: 'units',
    install(app) {
        const { modes, sales, stage, state, ui, units, view } = app;
        const homes = createHomes(app);
        const valid = (key) => !!placeOf(app, key);
        state.define('unit', { initial: '', parse: (key) => (valid(key) ? key : '') });
        state.define('compare', {
            initial: '',
            parse(text) {
                const both = text.split(',').filter(valid);
                return both.length === 2 && both[0] !== both[1] ? both.join() : '';
            },
        });
        const chosen = () => placeOf(app, state.get('unit'));
        const pair = () => {
            const both = (state.get('compare') ?? '').split(',').map((key) => placeOf(app, key));
            return both.length === 2 && both.every(Boolean) ? both : null;
        };
        const recordOf = ({ unitId, floor }) => sales.get(unitId, floor) ?? { unitId, floor };
        const storeys = units.floors.filter(({ n, units: present = [] }) => present.some((id) => units.has(id, n)));
        const highest = storeys.at(-1).n;
        let waiting = ''; // the first home of a comparison until the second is chosen

        function choose(key) {
            if (waiting && key !== waiting) {
                const first = waiting;
                state.set('unit', key);
                state.set('compare', `${first},${key}`);
                return;
            }
            state.set('compare', '');
            state.set('unit', key);
            check(true);
        }

        /* Every floor with its homes, highest first, coloured by state */

        const cells = new Map();
        const columns = units.list.length < 4 ? 2 : 1;
        const rows = Math.ceil(storeys.length / columns);
        const blocks = Array.from({ length: columns }, (_, i) =>
            h('div', { class: 'grid-block', style: `--homes: ${units.list.length}` },
                h('span', {}),
                units.list.map(({ id }) => h('span', { class: 'name' }, unitName(app, id))),
                [...storeys].reverse().slice(i * rows, (i + 1) * rows).flatMap(({ n }) => [
                    h('span', { class: 'name' }, units.floorLabel(n)),
                    ...units.list.map(({ id }) => {
                        if (!units.has(id, n)) return h('span', {});
                        const key = keyOf(id, n);
                        const cell = h('button', { type: 'button', class: 'cell', onclick: () => choose(key), 'aria-label': homeName(app, { unitId: id, floor: n }) });
                        cells.set(key, cell);
                        return cell;
                    }),
                ]),
            ),
        );
        const picker = ui.panel({
            id: 'units',
            title: '選戶',
            content: h('div', { class: 'grid' }, blocks),
            onopen: renderPicker,
            onclose() { waiting = ''; },
        });
        function renderPicker() {
            picker.setTitle(waiting ? '再選一戶' : '選戶');
            const filter = parseFilter(state.get('status'));
            const marked = [state.get('unit'), waiting, ...(state.get('compare') ?? '').split(',')];
            for (const [key, cell] of cells) {
                const record = recordOf(placeOf(app, key));
                cell.replaceChildren(record.status ? swatch(record.status) : '—');
                cell.setAttribute('aria-pressed', String(marked.includes(key)));
                cell.classList.toggle('faint', filter.on && !fits(filter, record));
            }
        }

        /* The card of one home */

        const fact = (name) => {
            const el = h('dd', {});
            return { el, row: h('div', {}, h('dt', {}, name), el) };
        };
        const facts = {
            floor: fact('樓層'), unit: fact('戶別'), ping: fact('坪數'),
            facing: fact('朝向'), status: fact('狀態'), sun: fact('日照時數'),
        };
        if (sales.showPrice) Object.assign(facts, { layout: fact('格局'), price: fact('示意總價') });
        const compareKey = button('加入比較', () => {
            waiting = state.get('unit');
            picker.open();
        });
        const deal = button('成交', sell, { class: 'key deal-key' });
        const card = ui.panel({
            id: 'unit',
            title: '',
            content: [
                h('dl', { class: 'facts unit-facts' }, Object.values(facts).map(({ row }) => row)),
                h('div', { class: 'unit-views' },
                    button('陽台視野', () => state.set('outlook', true), { icon: 'outlook', class: 'primary' }),
                    button('室內', () => state.set('interior', 'walk'), { icon: 'M4 21V3h10v18M14 7h6v14M2 21h20M10.5 11.5v1.5', class: 'primary' })),
                h('div', { class: 'unit-actions' }, compareKey, deal),
            ],
            onclose: () => leave(card),
        });
        function renderCard() {
            const place = chosen();
            if (!place) return;
            const record = recordOf(place);
            card.setTitle(h('span', {}, `${units.floorLabel(place.floor)} · ${unitName(app, place.unitId)}`), badge(record.status));
            const show = {
                floor: `${place.floor} / ${highest} 樓`,
                unit: unitName(app, place.unitId),
                ping: area(record),
                facing: record.facing ?? '—',
                status: badge(record.status).lastChild.textContent,
                sun: sunshine(record),
                layout: record.layout ?? '—',
                price: price(record),
            };
            for (const [name, { el }] of Object.entries(facts)) el.textContent = show[name];
            deal.hidden = !state.get('live');
            deal.lastElementChild.textContent = record.status === 'sold' ? '復原' : '成交';
        }
        // The show at the stand: the home is sold on the model itself, or opened again.
        function sell() {
            const place = chosen();
            const sold = recordOf(place).status === 'sold';
            sales.set(place.unitId, place.floor, { status: sold ? 'available' : 'sold' });
            if (sold) return;
            const home = homes.get(state.get('unit'));
            const point = new T.Vector3(0, home.bottom + home.height / 2 + homes.lift(home), 0);
            celebrate(app, { title: '成交', text: homeName(app, place), point: homes.front(home, app.camera.position, 0, point) });
            // Once the lighting has taken in the new state.
            setTimeout(() => app.emit('sales:pulse', { key: home.key, times: 4 }), 50);
        }

        /* Two homes side by side */

        const table = h('div', { class: 'compare' });
        const comparison = ui.panel({ id: 'compare', title: '比較', content: table, onclose: () => leave(comparison) });
        const lines = [
            ['狀態', ({ status }) => status, ({ status }) => badge(status)],
            ['樓層', ({ floor }) => units.floorLabel(floor)],
            ['坪數', area],
            ['格局', ({ layout }) => layout ?? '—'],
            ['朝向', ({ facing }) => facing ?? '—'],
            ['日照', sunshine],
        ];
        if (sales.showPrice) lines.push(['總價', price]);
        function renderComparison() {
            const both = pair()?.map(recordOf);
            if (!both) return;
            table.replaceChildren(
                h('span', {}),
                ...both.map((record) =>
                    h('button', { type: 'button', class: 'key compare-home', onclick: () => choose(keyOf(record.unitId, record.floor)) },
                        homeName(app, record))),
                ...lines.flatMap(([name, read, draw = read]) => {
                    const differs = read(both[0]) !== read(both[1]);
                    return [
                        h('span', { class: 'name' }, name),
                        ...both.map((record) => h('span', { class: differs ? 'compare-value differs' : 'compare-value' }, draw(record))),
                    ];
                }),
            );
        }

        /* Panels: the choice keeps its card on screen. It makes way for other panels and comes
           back after them. Closing the card gives the choice up. */

        const resting = () => !!(state.get('outlook') || state.get('interior') || state.get('tour') || state.get('sunhours') || state.get('parking'));
        let ours = false;
        let left = null;
        let insist = false;
        let moved = false;
        let queued = false;
        let ready = false;
        function check(now = false) {
            insist ||= now;
            if (queued) return;
            queued = true;
            queueMicrotask(settle);
        }
        // Another panel that took its place is open by the time settle() runs.
        function leave(panel) {
            if (ours) return;
            left = panel;
            check();
        }
        function settle() {
            if (left && !insist && !ui.openPanel && !resting()) state.set(left === comparison ? 'compare' : 'unit', '');
            const now = insist;
            left = null;
            insist = queued = false;
            renderCard();
            renderComparison();
            const wanted = resting() ? null : pair() ? comparison : chosen() ? card : null;
            ours = true;
            if (!wanted) for (const panel of [card, comparison]) panel.close();
            else if (now || !ui.openPanel || [card.id, comparison.id].includes(ui.openPanel)) wanted.open();
            ours = false;
            if (picker.isOpen) renderPicker();
            if (moved && ready) {
                moved = false;
                fly();
            }
        }
        app.on('panel', (id) => { if (!id && !ours) check(); });
        for (const key of ['unit', 'compare']) {
            state.watch(key, () => {
                moved = true;
                check(true);
            });
        }
        for (const key of ['outlook', 'interior', 'tour', 'sunhours', 'parking']) state.watch(key, () => check(), { now: false });
        state.watch('live', renderCard);
        state.watch('status', () => { if (picker.isOpen) renderPicker(); });
        sales.subscribe(() => {
            renderCard();
            renderComparison();
            if (picker.isOpen) renderPicker();
        });
        const dock = ui.dock.add({ id: 'units', group: 'sales', label: '選戶', order: 2, panel: picker });
        card.link(dock);
        comparison.link(dock);

        /* Camera */

        const bearing = (x, z) => ((atan2(x, -z) * 180) / PI + 360) % 360;
        // Stand outside and see all given homes with `spare` storeys above and below them.
        function pose(places, x, z, spare) {
            const list = places.map(({ unitId, floor }) => homes.get(keyOf(unitId, floor)));
            const target = new T.Vector3();
            for (const { unitId, floor } of places) target.addScaledVector(units.center(unitId, floor), 1 / places.length);
            const heights = list.map((home) => home.bottom + homes.lift(home));
            const tall = max(...heights) - min(...heights) + (1 + 2 * spare) * max(...list.map(({ height }) => height));
            let near = 0;
            let left = 0;
            let right = 0;
            for (const { outline } of list) {
                for (let i = 0; i < outline.length; i += 2) {
                    const [dx, dz] = [outline[i] - target.x, outline[i + 1] - target.z];
                    near = max(near, dx * x + dz * z);
                    left = min(left, dz * x - dx * z);
                    right = max(right, dz * x - dx * z);
                }
            }
            const { width, height } = stage.size;
            const wide = (2 * max(-left, right)) / (width > height ? 1.4 : 0.74);
            return { target, az: bearing(x, z), el: 6, dist: near * 0.9 + max(tall, places.length > 1 || width < height ? wide : 0) / 2 / half, fov: lens };
        }
        function fly() {
            if (state.get('tour') || state.get('sunhours')) return; // They lead the camera
            const both = pair();
            const place = chosen();
            if (both) {
                const [a, b] = both.map(({ unitId, floor }) => units.outward(unitId, floor));
                const way = a.clone().add(b);
                // Opposite sides of the core: look along the joint, from where the camera is nearer.
                if (way.length() < 0.6) {
                    way.set(-a.z, 0, a.x);
                    const now = (view.azimuth * PI) / 180;
                    if (way.x * Math.sin(now) - way.z * Math.cos(now) < 0) way.negate();
                }
                way.normalize();
                view.flyTo(pose(both, way.x, way.z, 1));
            } else if (place) {
                const { x, z } = units.outward(place.unitId, place.floor);
                view.flyTo(pose([place], x, z, 2.1));
            }
        }
        // A link that holds a camera shows that picture; without one the visitor is flown there.
        app.on('ready', () => {
            ready = true;
            if (moved && !state.get('cam')) fly();
            moved = false;
        });

        /* On the building */

        const free = () => !modes.current && !resting();
        app.on('tap', ({ hit }) => {
            if (free() && hit?.unitId && units.has(hit.unitId, hit.floor)) choose(keyOf(hit.unitId, hit.floor));
        });
        const tip = h('div', { class: 'dark overlay unit-tip', hidden: true });
        ui.host.append(tip);
        let over = null;
        function point(key) {
            if (key === over) return;
            over = key;
            tip.hidden = !key;
            app.canvas.style.cursor = key ? 'pointer' : '';
            if (key) {
                const record = recordOf(placeOf(app, key));
                tip.replaceChildren(record.status ? swatch(record.status) : '', homeName(app, record));
            }
            app.emit('sales:hover', key);
        }
        function follow({ event, hit }) {
            point(free() && hit?.unitId && units.has(hit.unitId, hit.floor) ? keyOf(hit.unitId, hit.floor) : null);
            if (!over) return;
            const beyond = event.clientX > stage.size.width * 0.8;
            tip.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(${beyond ? 'calc(-100% - 14px)' : '18px'}, 14px)`;
        }
        app.on('hover', follow);
        app.on('camera', () => { if (over) point(null); });
        app.on('mode', () => point(null));

        /* Keyboard: up and down change the floor, left and right the home */

        const present = (n) => units.list.map(({ id }) => id).filter((id) => units.has(id, n));
        const steer = (move) => () => {
            const place = chosen();
            if (!place || pair() || state.get('tour') || (modes.current && !state.get('outlook'))) return false;
            const next = move(place);
            if (next && units.has(next.unitId, next.floor)) state.set('unit', keyOf(next.unitId, next.floor));
        };
        const climb = (by) => ({ unitId, floor }) => {
            const at = storeys.findIndex(({ n }) => n === floor) + by;
            if (!storeys[at]) return null;
            const { n } = storeys[at];
            return { unitId: units.has(unitId, n) ? unitId : present(n)[0], floor: n };
        };
        const side = (by) => ({ unitId, floor }) => {
            const list = present(floor);
            return { unitId: list[(list.indexOf(unitId) + by + list.length) % list.length], floor };
        };
        app.shortcut('ArrowUp', steer(climb(1)));
        app.shortcut('ArrowDown', steer(climb(-1)));
        app.shortcut('ArrowLeft', steer(side(-1)));
        app.shortcut('ArrowRight', steer(side(1)));
        app.shortcut('Escape', () => (celebrating() ? endCelebration() : false));
    },
};
