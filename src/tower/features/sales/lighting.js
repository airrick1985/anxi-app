import { fits, parseFilter } from './filter.js';
import { createFrame } from './frame.js';
import { createHomes, scaleOf } from './homes.js';
import { createMarks } from './marks.js';
import { homeName, placeOf, statuses, statusOf } from './look.js';

const { max, min } = Math;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const glows = { available: 1, reserved: 0.92, sold: 0.86 };
const smooth = (t) => t * t * (3 - 2 * t);

// Everything that status and units show on the tower. It follows the states `status`, `unit`
// and `compare` and the sales data; the features only change those.
// Events: 'sales:hover' (key or null), 'sales:pulse' ({ key, times }).
export function installLighting(app) {
    const { lamp, light, sales, stage, state, ui } = app;
    const homes = createHomes(app);
    const marks = createMarks(app, homes);
    const frames = [createFrame(app, homes), createFrame(app, homes)];
    const ghost = createFrame(app, homes, { width: 2, strength: 0.7 });
    const tones = Object.fromEntries(statuses.map(({ id }) => [id, app.rgba('--scene-' + id)]));
    const white = app.rgba('--scene-selected');
    const grey = app.rgba('--scene-dimmed');

    let filter = parseFilter('');
    let focus = [];
    let notes = [];
    let hover = null;
    let lit = false; // the whole tower is ours
    let alone = new Map(); // single lamps, while the status lighting is off
    let evening = Math.round((light.current?.evening ?? 0) * 4) / 4;
    let ready = false;
    let stopSweep = null;
    let timers = [];

    // Others need the lamps or the view: the balcony, the routes and the shared rooms.
    const hushed = () => !!(state.get('outlook') || state.get('interior') || state.get('route') || state.get('amenity'));

    function valueOf(home, boost = 1) {
        const record = sales.get(home.unitId, home.floor);
        const chosen = focus.includes(home.key);
        if (!filter.on) return chosen ? [white[0], white[1], white[2], 0.6, 0.9 * boost] : null;
        if (!record) return null;
        if (!chosen && !fits(filter, record))
            // After dark the windows of a home that is left out go dark as well.
            return [grey[0], grey[1], grey[2], 0.18 + 0.7 * evening, 0];
        const [r, g, b] = tones[record.status];
        // Next to a chosen home the others step back.
        if (focus.length && !chosen) return [r, g, b, 0.55 + 0.3 * evening, glows[record.status] * 0.5 * boost];
        return [r, g, b, 1, min(2, glows[record.status] * (chosen ? 1.45 : 1) * boost)];
    }
    function markOf(home) {
        const record = sales.get(home.unitId, home.floor);
        const chosen = focus.includes(home.key);
        if (hushed() || !record || !(filter.on ? chosen || fits(filter, record) : false)) return null;
        return { color: tones[record.status], shape: statusOf(record.status).shape, ring: chosen };
    }

    function quiet() {
        stopSweep?.();
        stopSweep = null;
        for (const timer of timers) clearTimeout(timer);
        timers = [];
    }
    function paint(fade = 300) {
        quiet();
        marks.update(markOf);
        if (filter.on && !hushed()) {
            alone.clear();
            lamp.fill(({ unitId, floor }) => valueOf(homes.get(floor + unitId)), { fade });
            lit = true;
            return;
        }
        if (lit) {
            lamp.clear({ fade });
            lit = false;
        }
        // Without status lighting only the chosen homes shine, and the other lamps are left as
        // they are: they may belong to another feature.
        const next = new Map(hushed() ? [] : focus.map((key) => [key, valueOf(homes.get(key))]));
        for (const [key, value] of alone) {
            const { unitId, floor } = homes.get(key);
            if (!next.has(key) && String(lamp.get(unitId, floor)) === value) lamp.set(unitId, floor, null, { fade });
        }
        alone = new Map();
        for (const [key, value] of next) {
            const { unitId, floor } = homes.get(key);
            lamp.set(unitId, floor, value, { fade });
            alone.set(key, String(lamp.get(unitId, floor)));
        }
    }
    // The tower lights up storey by storey.
    function sweep() {
        quiet();
        const floors = [...new Set(homes.list.map(({ floor }) => floor))];
        const row = new Map(floors.map((n, i) => [n, i / floors.length]));
        const values = new Map(homes.list.map((home) => [home.key, valueOf(home)]));
        const scratch = [0, 0, 0, 0, 0];
        const rise = 0.75;
        const each = 0.45;
        let time = 0;
        const ask = ({ unitId, floor }) => {
            const value = values.get(floor + unitId);
            if (!value) return null;
            const t = smooth(max(0, min(1, (time - row.get(floor) * rise) / each)));
            for (let i = 0; i < 3; i++) scratch[i] = value[i];
            scratch[3] = value[3] * t;
            // A short flare as the light arrives.
            scratch[4] = min(2, value[4] * (1 + 0.9 * (1 - t)));
            return scratch;
        };
        alone.clear();
        lit = true;
        marks.update(markOf, ({ floor }) => row.get(floor) * rise + 0.2);
        stopSweep = app.animate((dt) => {
            time += dt;
            lamp.fill(ask);
            if (time < rise + each) return true;
            stopSweep = null;
            return false;
        });
    }
    // One home flares up and settles again.
    function pulse(key, times = 1) {
        const home = homes.get(key);
        if (!home || !lit || hushed()) return;
        const beat = times > 1 ? 620 : 900;
        for (let i = 0; i < times; i++) {
            timers.push(
                setTimeout(() => lamp.set(home.unitId, home.floor, [...valueOf(home).slice(0, 3), 1, 2], { fade: 220 }), i * beat),
                setTimeout(() => lamp.set(home.unitId, home.floor, valueOf(home), { fade: beat - 260 }), i * beat + 240),
            );
        }
    }

    function outline() {
        const off = hushed();
        frames.forEach((frame, i) => frame.show(off ? null : homes.get(focus[i])));
        ghost.show(off || !hover || focus.includes(hover) ? null : homes.get(hover));
        app.draw();
    }
    function name() {
        for (const note of notes) note.remove();
        notes = focus.map((key) => {
            const home = homes.get(key);
            return Object.assign(ui.label(homeName(app, home), [home.x, home.bottom, home.z], { class: 'sales-note', align: 'start' }), { home, aside: false });
        });
        place();
    }
    // The name stands beside the symbol, within the storey. From a distance a storey is lower than
    // the name, which then moves out to the end of the home and leaves the neighbours in sight.
    function place() {
        const eye = app.camera.position;
        const off = hushed();
        let moved = false;
        for (const note of notes) {
            const { home, position, visible } = note;
            const { x, z } = position;
            const scale = (stage.size.height / 2) * app.camera.projectionMatrix.elements[5];
            const storey = (home.height * scale) / Math.hypot(eye.x - home.x, eye.y - home.bottom, eye.z - home.z);
            const tall = 32 * scaleOf(stage);
            note.aside = storey < tall * (note.aside ? 1.15 : 1);
            if (note.aside) homes.end(home, eye, position);
            else homes.front(home, eye, 2.2, position);
            position.y = home.bottom + home.height * 0.56 + homes.lift(home);
            // Not through the building, when the home is on its far side.
            const facing = (eye.x * home.x + eye.z * home.z) / (Math.hypot(eye.x, eye.z) * Math.hypot(home.x, home.z) || 1);
            note.visible = !off && homes.visible(home) && facing > -0.45;
            if (note.visible !== visible || Math.abs(position.x - x) + Math.abs(position.z - z) > 0.05) moved = true;
        }
        // Labels are put on screen before this runs, so a move shows in the next picture.
        if (moved) app.draw();
    }
    app.on('frame', place);

    // Several states often change together, as when a link is applied.
    let wanted = null;
    function soon(fade) {
        if (!ready) return;
        if (wanted === null) queueMicrotask(() => {
            const time = wanted;
            wanted = null;
            paint(time);
        });
        wanted = fade;
    }
    function refocus() {
        const keys = [...(state.get('compare') ?? '').split(','), state.get('unit') ?? ''];
        const next = [...new Set(keys)].filter((key) => placeOf(app, key)).slice(0, 2);
        if (next.join() === focus.join()) return;
        focus = next;
        name();
        outline();
        soon(260);
    }
    state.watch('unit', refocus);
    state.watch('compare', refocus);
    state.watch('status', (text) => {
        const before = filter.on;
        filter = parseFilter(text);
        if (!ready) return;
        if (filter.on && !before && !hushed() && !calm.matches) sweep();
        else soon(300);
    });
    for (const key of ['outlook', 'interior', 'route', 'amenity']) {
        let was = false;
        state.watch(key, (value) => {
            if (!!value === was) return;
            was = !!value;
            outline();
            // Clear at once, before the other feature lights its own. Come back after it is done.
            if (value && ready) paint(200);
            else soon(300);
        });
    }
    sales.subscribe((changes) => {
        const moved = changes.filter(({ record, old }) => old && old.status !== record.status);
        if (!moved.length) return;
        soon(600);
        queueMicrotask(() => { for (const { key } of moved) pulse(key); });
    });
    app.on('sales:pulse', ({ key, times }) => pulse(key, times));
    app.on('sales:hover', (key) => {
        hover = key;
        outline();
    });
    app.on('light', (sun) => {
        const step = Math.round(sun.evening * 4) / 4;
        if (step === evening) return;
        evening = step;
        if (lit) soon(200);
    });
    // The first picture shows the building as it is. Then the lights come on.
    app.on('ready', () => {
        ready = true;
        if (filter.on && !hushed() && !calm.matches) sweep();
        else paint(300);
    });
    // Moving floors take their symbols along. Only a floor that appears or goes changes them.
    const present = new Map(app.units.floors.map(({ n }) => [n, app.model.floorState(n)?.visible]));
    app.on('floor', ({ floor, visible }) => {
        if (present.get(floor) === visible) return;
        present.set(floor, visible);
        if (lit) marks.update(markOf);
    });
    return homes;
}
