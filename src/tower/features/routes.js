import * as T from 'three';
import { button, choice, h, icon } from '../ui/dom.js';
import { darken, homeOf, relight, returnCamera, takeCamera } from './journey/borrow.js';
import { trace } from './journey/path.js';
import { createStrip } from './journey/strip.js';
import { createZones } from './journey/zone.js';
import './routes.css';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const reveal = 2.2; // seconds until the whole line is drawn

// Strips of light on the ways through the site, like the optical fibres of a physical model.
// The ways are in taozhu/routes.json.
export default {
    id: 'routes',
    async install(app) {
        const { meta, modes, state, ui, units, view } = app;
        // Before the first wait: the key must be known when the other features look for it.
        state.define('route', { initial: '' });
        let bar = null;
        const key = ui.dock.add({ id: 'routes', group: 'building', label: '動線', order: 3, onclick: () => bar?.toggle() });

        const data = await app.loadJson('routes.json');
        const strip = createStrip(app, { least: 1.2, behind: 0.62 });
        const areas = createZones(app, { color: '--scene-route' });
        const stat = h('span', {});
        const pick = choice(data.routes.map(({ id, label }) => [id, label]), (id) => state.set('route', id), { label: '動線' });
        const spaces = button('車位', () => state.set('parking', 'on'), { icon: 'M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5zM9.5 17V7h3a3 3 0 0 1 0 6h-3' });
        const route = () => data.routes.find(({ id }) => id === state.get('route'));
        bar = ui.bar({
            id: 'routes',
            label: '動線',
            content: [pick.el, h('span', { class: 'routes-note' }, stat, h('small', {}, '示意')), spaces],
            onopen() {
                if (!route()) state.set('route', data.routes[0].id);
            },
            onclose: () => state.set('route', ''),
        });
        bar.link(key);

        let labels = [];
        let stop = null;
        let shown = null;

        const time = (seconds) =>
            seconds < 55 ? `約 ${Math.max(10, Math.round(seconds / 10) * 10)} 秒` : `約 ${Math.round(seconds / 60)} 分鐘`;
        // From the lengths of the legs and the speeds in the file.
        const duration = ({ pace, until }, { legs }) =>
            legs.slice(0, until).reduce(
                (sum, { leg, length }) => sum + (leg.lift ? length / data.speeds.lift + data.liftWait : length / data.speeds[pace]),
                0,
            );
        function caption(current, path) {
            if (current.plain) return current.stat;
            const length = current.metres ? `${Math.round(path.length / 10) * 10} 公尺・` : '';
            return `${current.stat}　${length}${time(duration(current, path))}`;
        }
        const place = ({ points }, i) => new T.Vector3().fromArray(points, i * 3);
        // Where a label sits: at the start or end of a leg, or a part of the way along it.
        function spot(paths, { path, leg, end, at }) {
            const { legs } = paths[path];
            const { start, end: last } = legs[Math.min(leg, legs.length - 1)];
            return place(paths[path], leg < legs.length ? Math.round(start + (last - start) * (at ?? Number(end))) : last);
        }
        const note = (content, position, style = '') => ui.label(content, position, { class: `journey-label ${style}`, align: 'above' });

        function draw(current, home) {
            for (const label of labels) label.remove();
            // `until`: a car stops where it is parked or at the lift. How it goes on is not driving.
            const ends = (path) => (path === 0 && current.until) || Infinity;
            const paths = current.paths.map((legs, i) => Object.assign(trace(app, legs.slice(0, ends(i)), home), { side: i > 0 && !!current.until }));
            const name = `${units.floorLabel(home.floor)} ${units.unit(home.unitId).label}`;
            strip.set(paths);
            // The change to a lift is marked with its symbol, by itself or before the name of the place.
            labels = current.labels.map((label) => {
                const text = label.text.replace('{home}', name);
                return note(label.leg >= ends(label.path) ? [icon('lift'), text] : text, spot(paths, label));
            });
            for (const path of paths)
                for (const { leg, start } of path.legs)
                    if (leg.lift) labels.push(note(icon('lift'), place(path, Math.max(0, start - 1)), 'journey-lift'));
            stat.textContent = caption(current, paths[0]);
            if (current.areas) areas.set(current.areas);
            areas.light(!!current.areas);
            whole = current.lightHome && !current.until;
            darken(app, 'routes', whole ? [{ ...home, value: app.rgba('--scene-window') }] : []);
            points = labels.map(({ position }) => position);
            // The way up is seen in the tower as a whole, so the roof belongs to the picture.
            if (whole) points.push(...units.outline(home.unitId, home.floor, meta.bounds.height - units.floor(home.floor).y));
            for (const path of paths) for (let i = 0; i < path.dist.length; i += 6) points.push(place(path, i));
            for (const { polygon, y } of current.areas ?? []) for (const [x, z] of polygon) points.push(new T.Vector3(x, y, z));
            return paths;
        }
        // From the side that the data gives, as close as the whole way still fits.
        let points = [];
        let whole = false;
        const look = () => {
            // The labels and the compass need the margin where the way reaches the sides.
            const snug = whole && view.room.width > view.room.height ? 0.92 : 0.8;
            view.flyTo(view.frame(points, shown.view, { snug }), { keep: false });
        };
        function run(current, paths) {
            stop?.();
            const pace = data.speeds[current.pace];
            const longest = Math.max(...paths.map(({ length }) => length));
            let head = reducedMotion.matches ? longest : 0;
            strip.show(head || 0.01);
            strip.visible = true;
            stop = app.animate((dt) => {
                if (head <= longest) {
                    head += (dt * longest) / reveal;
                    strip.show(head <= longest ? head : 1e6);
                }
                strip.flow(dt * pace);
            });
        }
        function show(current) {
            shown = current;
            spaces.hidden = current.id !== 'drive';
            run(current, draw(current, homeOf(app)));
            if (state.get('tour')) return;
            bar.open();
            look();
        }
        // A mode, so that floors, structure and the others make way, and the other way round.
        modes.define('routes', { enter: () => takeCamera(app, 'routes'), exit: hide });
        function hide() {
            shown = null;
            state.set('route', '');
            stop();
            strip.visible = false;
            areas.light(false);
            for (const label of labels) label.remove();
            labels = [];
            relight(app, 'routes');
            returnCamera(app, 'routes');
            bar.close();
            app.draw();
        }

        app.on('ready', () => {
            state.watch('route', () => {
                const current = route();
                pick.set(current?.id);
                if (!current) return modes.exit('routes');
                modes.enter('routes');
                show(current);
            });
            // The way home ends at the home that is selected, on the floor where it is drawn.
            const again = () => shown && run(shown, draw(shown, homeOf(app)));
            state.watch(
                'unit',
                () => {
                    again();
                    // The unit card flies to the home. Here the whole way stays in the picture.
                    setTimeout(() => shown && !state.get('tour') && look());
                },
                { now: false },
            );
            let late;
            app.on('floor', () => {
                clearTimeout(late);
                if (shown) late = setTimeout(again, 200);
            });
        });
        const night = () => strip.glow(0.25 + 0.55 * app.light.current.evening);
        app.on('light', night);
        night();
    },
};
