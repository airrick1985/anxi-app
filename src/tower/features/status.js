import { button, h } from '../ui/dom.js';
import { span, toggle } from './sales/controls.js';
import { createDemo } from './sales/demo.js';
import { directions, fits, fitsPlace, formatFilter, isNarrow, parseFilter } from './sales/filter.js';
import { installLighting } from './sales/lighting.js';
import { homeName, statuses, statusOf, swatch } from './sales/look.js';
import { createSales } from './sales/sales.js';
import { localSource } from './sales/source.js';
import './sales/sales.css';
import './status.css';

export default {
    id: 'status',
    install(app) {
        const { state, ui, units } = app;
        const sales = createSales(app, localSource(app));
        app.sales = sales;

        state.define('status', { initial: '', parse: (text) => formatFilter(parseFilter(text)) });
        state.define('live', { initial: false });
        installLighting(app);

        const homes = sales.list();
        const floors = [...new Set(homes.map(({ floor }) => floor))];
        const [bottom, top] = [Math.min(...floors), Math.max(...floors)];
        const areas = homes.map(({ ping }) => ping).filter(Number.isFinite);
        const [least, most] = [Math.floor(Math.min(...areas)), Math.ceil(Math.max(...areas))];
        const facings = new Set(homes.map(({ facing }) => facing));
        const change = (patch) => state.set('status', formatFilter({ ...parseFilter(state.get('status')), on: true, ...patch }));

        // Out of all: the first press shows one state alone, further ones add and remove.
        function press(list, id, all) {
            if (!list) return [id];
            const next = list.includes(id) ? list.filter((other) => other !== id) : [...list, id];
            return next.length && next.length < all ? next : null;
        }
        const pressStatus = (id) => change({ status: press(parseFilter(state.get('status')).status, id, statuses.length) });

        const total = h('b', { class: 'value status-total' });
        const power = toggle('燈控', (on) => state.set('status', on ? 'status' : ''));
        const chips = statuses.map(({ id, label }) => {
            const count = h('b', {});
            const el = h('button', { type: 'button', class: 'chip', onclick: () => pressStatus(id) }, swatch(id), h('span', {}, label), count);
            return { id, el, count };
        });
        const heights = h('b', { class: 'value status-range' });
        const height = span({ min: bottom, max: top, label: '樓層', oninput: ([low, high]) => change({ floors: low === bottom && high === top ? null : [low, high] }) });
        const sizes = h('b', { class: 'value status-range' });
        const size = span({ min: least, max: most, label: '坪數', oninput: ([low, high]) => change({ ping: low === least && high === most ? null : [low, high] }) });
        const ways = directions
            .filter(([, label]) => facings.has(label))
            .map(([id, label]) => ({
                id,
                el: h('button', { type: 'button', class: 'chip', onclick: () => change({ facing: press(parseFilter(state.get('status')).facing, id, facings.size) }) }, label),
            }));
        const live = toggle('即時連動', (on) => state.set('live', on));
        const reset = button('重設', () => state.set('status', 'status'), { icon: 'reset' });
        const panel = ui.panel({
            id: 'status',
            title: '銷售',
            content: [
                h('div', { class: 'line' }, total, power.el),
                h('div', { class: 'chips three', role: 'group', 'aria-label': '狀態' }, chips.map(({ el }) => el)),
                h('div', { class: 'status-row' }, h('div', { class: 'line' }, h('span', { class: 'name' }, '樓層'), heights), height.el),
                h('div', { class: 'status-row' }, h('div', { class: 'line' }, h('span', { class: 'name' }, '坪數'), sizes), size.el),
                h('div', { class: 'status-row' }, h('span', { class: 'name' }, '朝向'), h('div', { class: `chips ${ways.length % 3 ? 'four' : 'three'}`, role: 'group', 'aria-label': '朝向' }, ways.map(({ el }) => el))),
                h('div', { class: 'line status-end' }, live.el, reset),
            ],
        });
        ui.dock.add({
            id: 'status', group: 'sales', label: '銷售', order: 1, panel,
            onclick() {
                if (!panel.isOpen && !state.get('status')) state.set('status', 'status');
                panel.toggle();
            },
        });

        function render() {
            const filter = parseFilter(state.get('status'));
            const list = sales.list();
            const inPlace = list.filter((record) => fitsPlace(filter, record));
            const found = list.filter((record) => fits(filter, record));
            const counts = Object.fromEntries(statuses.map(({ id }) => [id, inPlace.filter(({ status }) => status === id).length]));
            const only = filter.status?.length === 1 ? filter.status[0] : 'available';
            total.textContent = filter.status && filter.status.length > 1
                ? `符合 ${found.length} 戶`
                : `${statusOf(only).label} ${counts[only]} 戶`;
            power.set(filter.on);
            for (const { id, el, count } of chips) {
                count.textContent = counts[id];
                el.setAttribute('aria-pressed', String(filter.on && (!filter.status || filter.status.includes(id))));
            }
            const [low, high] = filter.floors ?? [bottom, top];
            height.set([low, high]);
            heights.textContent = low === high ? units.floorLabel(low) : `${units.floorLabel(low)} – ${units.floorLabel(high)}`;
            const [small, large] = filter.ping ?? [least, most];
            size.set([small, large]);
            sizes.textContent = `${small} – ${large} 坪`;
            for (const { id, el } of ways) el.setAttribute('aria-pressed', String(!!filter.facing?.includes(id)));
            reset.disabled = !isNarrow(filter);
            if (!filter.on || state.get('outlook') || state.get('interior') || state.get('tour') || state.get('route') || state.get('amenity')) {
                ui.legend.clear('status');
                return;
            }
            ui.legend.set('status', statuses.map(({ id, label, shape }) => ({
                color: `var(--scene-${id})`,
                label,
                shape,
                count: counts[id],
                active: !filter.status || filter.status.includes(id),
                onclick: () => pressStatus(id),
            })));
        }
        for (const key of ['status', 'outlook', 'interior', 'tour', 'route', 'amenity']) state.watch(key, render);

        const demo = createDemo(app);
        state.watch('live', (on) => {
            live.set(on);
            demo.run(on);
            if (on && !state.get('status')) state.set('status', 'status');
        });
        sales.subscribe((changes) => {
            render();
            if (state.get('tour')) return;
            for (const { key, record, old } of changes) {
                // The card of the chosen home shows its own changes.
                if (!old || old.status === record.status || key === state.get('unit')) continue;
                ui.toast(`${homeName(app, record)}　${statusOf(record.status)?.label ?? ''}`);
            }
        });
    },
};
