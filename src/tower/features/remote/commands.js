import { formatFilter, parseFilter } from '../sales/filter.js';
import { expiry } from './protocol.js';

const repeat = 120; // milliseconds between the strokes of a held key
const { exp, max, min, round } = Math;

// Does on the screen what a remote asks for. Whatever is not in the lists below is dropped.
export function createCommands(app, catalog) {
    const { light, modes, state, ui, units, view } = app;
    const { host } = ui;

    /* States that a remote may set, and which values */

    const flag = (value) => (typeof value === 'boolean' ? value : undefined);
    const oneOf = (list) => (value) => (list.includes(value) ? value : undefined);
    const ids = (list) => list.map(({ id }) => id);
    const within = (low, high) => (value) => (Number.isFinite(value) ? min(high, max(low, value)) : undefined);
    const home = (key) => {
        const [, floor, unitId] = /^(\d+)(\w+)$/.exec(key) ?? [];
        return key === '' || (unitId && units.has(unitId, Number(floor))) ? key : undefined;
    };
    const spaces = new Set(catalog.levels.flatMap(({ id, spots }) => [id, ...spots.map(([code]) => `${id}-${code}`)]));
    const marks = ids([...catalog.statuses, ...catalog.types]);
    const rules = {
        unit: home,
        outlook: flag,
        against: (value) => (value === '' || units.list.some(({ id }) => units.has(id, Number(value))) ? value : undefined),
        interior: oneOf(['', 'plan', 'doll', 'walk']),
        layout: oneOf(ids(catalog.layouts)),
        finish: oneOf(ids(catalog.finishes)),
        amenity: oneOf(['', ...ids(catalog.amenities)]),
        route: oneOf(['', ...ids(catalog.routes)]),
        explode: within(0, 1),
        level: oneOf(['', ...units.floors.map(({ n }) => n)]),
        basement: flag,
        xray: flag,
        quake: flag,
        sunhours: flag,
        parking: (value) => (value === '' || value === 'on' || spaces.has(value) ? value : undefined),
        parkingOnly: (value) => (typeof value === 'string' && value.split('.').every((id) => !id || marks.includes(id)) ? value : undefined),
        weather: oneOf(['clear', 'cloudy', 'rain', 'fog']),
        wind: oneOf(['', 'winter', 'summer']),
        seasonPick: oneOf(['auto', 'spring', 'summer', 'autumn', 'winter']),
        growth: oneOf([0, 5, 10]),
        plants: flag,
        status: (value) => (typeof value === 'string' && formatFilter(parseFilter(value)) === value ? value : undefined),
        live: flag,
        date: (value) => (/^(19|20)\d\d-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined),
        time: within(0, 1439),
        view: oneOf(ids(catalog.views)),
        tour: flag,
        tourAt: (value) => (Number.isInteger(value) && catalog.steps[value] ? value : undefined),
        tourPaused: flag,
        voice: flag,
        ar: flag,
        lapse: flag,
    };
    // These leave the tour running, and the plan of the car park on the screen.
    const calm = ['tour', 'tourAt', 'tourPaused', 'voice'];
    const aside = [...calm, 'parking', 'parkingOnly', 'date', 'time', 'lapse', 'ar'];

    /* What takes more than setting the state */

    function leave() {
        state.set('interior', ''); // It may still be loading
        while (modes.current) modes.exit();
    }
    // The camera would stay with something that hides the home.
    function show(key) {
        if (key) for (const id of ['measure', 'free', 'routes', 'amenities', 'structure']) modes.exit(id);
        else for (const name of ['outlook', 'interior']) state.set(name, name === 'outlook' ? false : '');
        for (const name of ['compare', 'balcony', 'indoors']) state.set(name, '');
        state.set('unit', key);
    }
    // The slider of the remote sends a few times a second, the sun moves on evenly.
    let aim = null;
    let shown = 0;
    let stop = null;
    function glide(minute) {
        state.set('lapse', false);
        aim = minute;
        shown = light.minute;
        stop ??= app.animate((dt) => {
            // Somebody at the screen has taken the slider.
            if (light.minute !== shown) aim = null;
            const gap = (aim ?? shown) - shown;
            const near = Math.abs(gap) < 1;
            if (aim !== null) light.set({ minute: near ? aim : shown + gap * (1 - exp(-dt * 12)) });
            shown = light.minute;
            if (!near) return true;
            stop = null;
            return false;
        });
    }
    const special = {
        unit: show,
        // Both look out of a home, so there must be one.
        outlook: (on) => state.set('outlook', on && !!state.get('unit')),
        interior: (kind) => state.set('interior', state.get('unit') ? kind : ''),
        date: (date) => light.set({ date }),
        time: (minute) => { if (!state.get('sunhours')) glide(round(minute)); },
        lapse: (on) => state.set('lapse', on && !state.get('sunhours')),
        view(id) {
            leave();
            view.go(id);
        },
        tourAt(index) {
            state.set('tourAt', index);
            state.set('tour', true);
        },
        tourPaused: (on) => state.set('tourPaused', on && !!document.body.dataset.tour),
    };
    const put = (key, value) => (special[key] ? special[key](value) : state.set(key, value));

    /* Features, by the name of their key in the dock */

    const press = (id) => host.querySelector(`[data-feature="${id}"]`)?.click();
    const closePanel = () => host.querySelector('.panel:not([hidden]) .panel-head button')?.click();
    const mode = (id) => { if (!modes.isOn(id)) modes.enter(id); };
    const first = (key, list) => { if (!state.get(key)) state.set(key, list[0]?.id ?? ''); };
    const open = {
        view() {
            put('view', catalog.views[0].id);
            state.set('status', '');
        },
        outlook: () => put('outlook', true),
        amenities: () => first('amenity', catalog.amenities),
        status() {
            leave();
            if (!state.get('status')) state.set('status', 'status');
        },
        floors: () => { if (!state.get('explode') && state.get('level') === '' && !state.get('basement')) state.set('explode', 1); },
        structure: () => state.set('xray', true),
        sunhours: () => state.set('sunhours', true),
        interior: () => { if (!state.get('interior')) put('interior', 'walk'); },
        parking: () => { if (!state.get('parking')) state.set('parking', 'on'); },
        routes: () => first('route', catalog.routes),
        measure: () => mode('measure'),
        free: () => mode('free'),
        share: () => { if (ui.openPanel !== 'share') press('share'); },
        ar: () => state.set('ar', true),
        tour: () => state.set('tour', true),
    };
    const close = {
        share: () => { if (ui.openPanel === 'share') closePanel(); },
        ar: () => state.set('ar', false),
        measure: () => modes.exit('measure'),
        free: () => modes.exit('free'),
        tour: () => state.set('tour', false),
    };

    /* Keys held down */

    const orbit = {
        ArrowLeft: () => view.rotate(9, 0, 8),
        ArrowRight: () => view.rotate(-9, 0, 8),
        ArrowUp: () => view.rotate(0, 6, 8),
        ArrowDown: () => view.rotate(0, -6, 8),
        Equal: () => view.zoom(0.9),
        Minus: () => view.zoom(1 / 0.9),
    };
    const codes = [...Object.keys(orbit), 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
    const held = new Map(); // code → { until, timer }
    function stroke(code, again) {
        // Modes that take the camera over know the keys of the keyboard.
        if (modes.spec?.controls) window.dispatchEvent(new KeyboardEvent('keydown', { code, repeat: again }));
        else orbit[code]?.();
    }
    function hold(code, down) {
        if (!codes.includes(code)) return;
        const now = held.get(code);
        if (!down) return void (now && release(code));
        const until = performance.now() + expiry;
        if (now) {
            now.until = until;
            return;
        }
        const timer = setInterval(() => (performance.now() > held.get(code).until ? release(code) : stroke(code, true)), repeat);
        held.set(code, { until, timer });
        stroke(code, false);
    }
    function release(code) {
        clearInterval(held.get(code).timer);
        held.delete(code);
        window.dispatchEvent(new KeyboardEvent('keyup', { code }));
    }

    /* Choices that only exist as keys on the screen */

    const groups = {
        sights: '.outlook-sights',
        systems: '.bar [data-bar="structure"] .choice',
        rulers: '.bar [data-bar="measure"] .choice',
        marks: '.bar [data-bar="measure"]',
    };
    const keysOf = (name) => (Object.hasOwn(groups, name) ? [...host.querySelectorAll(`${groups[name]} > button`)] : []);
    // { sights: [['遠山', false], …], … } for those that are on the screen
    function picks() {
        const out = {};
        for (const name of Object.keys(groups)) {
            const keys = keysOf(name);
            if (keys.length) out[name] = keys.map((key) => [key.textContent || key.title, key.ariaPressed === 'true']);
        }
        return out;
    }

    /* All of them */

    function reset() {
        leave();
        closePanel();
        ui.views.close();
        app.startOver({ keep: ['voice'] });
        for (const [key, value] of Object.entries({ unit: '', compare: '', ar: false })) state.set(key, value);
    }
    function apply({ set, open: id, close: ended, hold: code, down, pick, reset: over }) {
        const changes = Object.entries(set ?? {}).filter(([key]) => Object.hasOwn(rules, key)).map(([key, value]) => [key, rules[key](value)]).filter(([, value]) => value !== undefined);
        // As with the keys of the dock, the building comes back first.
        const elsewhere = (id && !['parking', 'share', 'ar'].includes(id)) || changes.some(([key]) => !aside.includes(key)) || over;
        if (elsewhere) {
            state.set('parking', '');
            state.set('ar', false);
            close.share();
        }
        for (const [key, value] of changes) put(key, value);
        if (Object.hasOwn(open, id ?? '')) open[id]();
        if (Object.hasOwn(close, ended ?? '')) close[ended]();
        if (code) hold(code, down === true);
        if (pick) keysOf(pick[0])[pick[1]]?.click();
        if (over) reset();
    }
    // Anything but its own controls ends the tour first, which takes until the next task.
    function run(command, done) {
        const { set, open: id, close: ended, hold: code, down } = command;
        const keys = Object.keys(set ?? {});
        const all = (list) => keys.length > 0 && keys.every((key) => list.includes(key));
        const finish = () => {
            apply(command);
            done();
        };
        if (!state.get('tour')) return finish();
        const running = !!document.body.dataset.tour; // Otherwise it is ending already
        if (running && all(['time', 'date'])) state.set('tourPaused', true);
        else if (!running || !(ended === 'tour' || id === 'tour' || (code && !down) || all(calm))) {
            if (running) state.set('tour', false);
            setTimeout(finish, 0);
            return;
        }
        finish();
    }
    return {
        run, picks,
        stop() { for (const code of [...held.keys()]) release(code); },
    };
}
