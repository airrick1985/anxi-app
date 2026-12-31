import { button, choice, h } from '../ui/dom.js';
import { arrange, framed, returnCamera, takeCamera } from './journey/borrow.js';
import { createZones } from './journey/zone.js';
import './amenities.css';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// The shared rooms: one tap lights the place up and brings the camera there. The places are in
// taozhu/amenities.json.
export default {
    id: 'amenities',
    async install(app) {
        const { model, modes, state, ui, view } = app;
        state.define('amenity', { initial: '' });
        const data = await app.loadJson('amenities.json');
        const zones = createZones(app, { color: '--scene-garden' });
        const place = () => data.amenities.find(({ id }) => id === state.get('amenity'));

        const pick = choice(
            data.amenities.map(({ id, label }) => [id, label]),
            (id) => state.set('amenity', id),
            { label: '公設' },
        );
        pick.el.classList.add('amenity-grid');
        const fact = h('p', { class: 'amenity-fact', hidden: true });
        const spaces = button('看車位', () => state.set('parking', 'on'), { class: 'primary' });
        const panel = ui.panel({
            id: 'amenities',
            title: '公設',
            content: [pick.el, fact, spaces],
            onclose: () => { if (!state.get('tour')) state.set('amenity', ''); },
        });
        ui.dock.add({ id: 'amenities', group: 'sales', label: '公設', order: 4, panel });

        let shown = null;
        let undo = null;
        let note = null;
        let spread = null;
        let opened = false; // by a state, not by the visitor

        // The storeys glide apart, so that it is clear where they belong.
        function part({ lift, zones: areas, mark }) {
            const list = Object.entries(lift).map(([n, metres]) => [Number(n), metres]);
            const foot = mark[1];
            let t = 0;
            const step = (dt) => {
                t = reducedMotion.matches ? 1 : Math.min(1, t + dt / 0.9);
                const k = t * t * (3 - 2 * t);
                for (const [n, metres] of list) model.setLift(n, metres * k);
                zones.set(areas);
                if (note) note.position.y = foot;
                return t < 1;
            };
            return app.animate(step);
        }
        function clear() {
            spread?.();
            note?.remove();
            undo?.();
            spread = note = undo = null;
        }
        function show(current) {
            clear();
            shown = current;
            undo = arrange(app, current);
            zones.set(current.zones);
            zones.light(true);
            note = ui.label(current.label, current.mark);
            if (current.lift) spread = part(current);
            if (state.get('tour')) return;
            opened ||= !panel.isOpen;
            panel.open();
            view.flyTo(framed(current.view), { keep: false });
        }
        // A mode, because the building must be whole for it: floors and structure make way.
        modes.define('amenities', { enter: () => takeCamera(app, 'amenities'), exit: hide });
        function hide() {
            shown = null;
            state.set('amenity', '');
            clear();
            zones.light(false);
            if (opened || modes.current) panel.close();
            opened = false;
            returnCamera(app, 'amenities');
        }
        app.on('ready', () => {
            state.watch('amenity', () => {
                const current = place();
                pick.set(current?.id);
                fact.hidden = !current;
                spaces.hidden = current?.id !== 'parking';
                fact.textContent = current?.fact ?? '';
                if (!current) return modes.exit('amenities');
                modes.enter('amenities');
                show(current);
            });
        });
    },
};
