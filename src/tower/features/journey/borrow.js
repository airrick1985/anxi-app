// What outlook, routes and amenities borrow from the viewer while they are on: the camera, the
// lamps, and floors that are shown or moved. Everything goes back when the last of them ends.

// '18A' → { floor: 18, unitId: 'A' }, or null when there is no such home.
export function parseHome({ units }, text) {
    const found = /^(-?\d+)(.+)$/.exec(text ?? '');
    if (!found) return null;
    const [, floor, unitId] = found;
    return units.has(unitId, Number(floor)) ? { floor: Number(floor), unitId } : null;
}
// The selected home. Without one, the first unit on the highest floor that has any.
export function homeOf(app) {
    const chosen = parseHome(app, app.state.get('unit'));
    if (chosen) return { ...chosen, chosen: true };
    const { floors, list, has } = app.units;
    const top = floors.findLast(({ n }) => list.some(({ id }) => has(id, n)));
    return { floor: top.n, unitId: list.find(({ id }) => has(id, top.n)).id, chosen: false };
}

// The view of a place from its data file. `upright` is the distance on a screen that is taller than
// wide, where the sides would be cut off.
export function framed({ upright, ...pose }) {
    return upright && innerWidth < innerHeight ? { ...pose, dist: upright } : pose;
}

let owner = null;
let before = null;
let returning = null; // while the camera is on its way back
// Remembers the view the visitor had. A second feature that takes over keeps the first one's,
// also when the camera has just been sent back.
export function takeCamera(app, who) {
    // In the middle of a flight that is the place it is bound for.
    before ??= returning ?? app.view.heading();
    returning = null;
    owner = who;
    return before.pose;
}
// Ends it and gives the remembered view back: { pose, cam }, or null when another feature has
// taken over in the meantime.
export function dropCamera(who) {
    if (owner !== who) return null;
    const was = before;
    owner = before = null;
    return was;
}
// The guided tour moves the camera itself.
export function returnCamera(app, who, options) {
    const was = dropCamera(who);
    if (!was || app.state.get('tour')) return;
    if (app.state.get('cam') !== was.cam) app.state.set('cam', was.cam);
    returning = was;
    app.view.flyTo(was.pose, { keep: false, ...options }).then(() => { if (returning === was) returning = null; });
}

// The lamps in a feature's hands: { who, homes: [{ unitId, floor, set }] }. The sales lighting
// puts its own out while the balcony, a route or a shared room is shown and brings them back.
let mine = { who: null, homes: [] };
const same = (a) => (b) => a.unitId === b.unitId && a.floor === b.floor;
// Puts the lamps out, apart from `keep`: [{ unitId, floor, value }].
export function darken({ lamp }, who, keep = []) {
    lamp.fill((place) => keep.find(same(place))?.value ?? null, { fade: 300 });
    mine = { who, homes: keep.map(({ unitId, floor }) => ({ unitId, floor, set: String(lamp.get(unitId, floor)) })) };
}
// A lamp that someone has set to something else in the meantime is not mine any more.
export function relight({ lamp }, who) {
    if (mine.who !== who) return;
    for (const { unitId, floor, set } of mine.homes)
        if (String(lamp.get(unitId, floor)) === set) lamp.set(unitId, floor, null, { fade: 300 });
    mine = { who: null, homes: [] };
}

// Shows floors, hides nodes and allows floors to be moved: { show: [-1], hide: ['Site'],
// bare: no city, lift: { '-3': -6 } }. Returns the way back. The floors in `lift` are moved by the feature.
export function arrange({ context, model, view, refreshShadows }, { show = [], lift = {}, hide = [], bare = false }) {
    const undo = [];
    for (const n of Object.keys(lift).map(Number)) {
        const { lift: was } = model.floorState(n) ?? {};
        if (was !== undefined) undo.push(() => model.setLift(n, was));
    }
    for (const n of show) {
        if (model.floorState(n)?.visible !== false) continue;
        model.setVisible(n, true);
        undo.push(() => model.setVisible(n, false));
    }
    for (const name of hide) {
        const node = model.node(name);
        if (!node?.visible) continue;
        node.visible = false;
        undo.push(() => { node.visible = true; });
    }
    if (bare && context.visible) {
        context.setVisible(false);
        undo.push(() => context.setVisible(true));
    }
    if (show.some((n) => n < 0)) {
        const { low, minY } = view.limits;
        Object.assign(view.limits, { low: -40, minY: -40 });
        undo.push(() => Object.assign(view.limits, { low, minY }));
    }
    refreshShadows();
    return () => {
        for (const step of undo.reverse()) step();
        refreshShadows();
    };
}
