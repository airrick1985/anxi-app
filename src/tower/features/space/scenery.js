// What the floors, structure and measure features show of the scene around them. Each owner asks
// for what it needs, the requests are combined, and dropping one restores the rest exactly.
const stages = new WeakMap();
const nothing = { hide: [], show: [], dig: [], bare: false };

export function sceneryOf(app) {
    if (!stages.has(app)) stages.set(app, createScenery(app));
    return stages.get(app);
}

function createScenery({ context, model, refreshShadows, state, view }) {
    const wishes = new Map();
    const finishers = new Set();
    const shown = new Map();
    // The bearing parts lie inside the finishes, so they are drawn only when asked for.
    const inner = [...model.parts.keys()].filter((name) => name.startsWith('Structure_'));
    let bare = false;
    let hadCity = true;
    let home = null;

    // { hide: node names, show: names of Structure_* nodes, dig: basement floors, bare: no city }
    function want(owner, wish) {
        if (wish) wishes.set(owner, { ...nothing, ...wish });
        else wishes.delete(owner);
        const all = [...wishes.values()];
        for (const name of [...inner, ...shown.keys(), ...all.flatMap(({ hide }) => hide)]) {
            const visible = inner.includes(name) ? all.some(({ show }) => show.includes(name)) : !all.some(({ hide }) => hide.includes(name));
            const node = model.node(name);
            if (!node || shown.get(name) === visible) continue;
            shown.set(name, visible);
            node.visible = visible;
        }
        for (const n of basements) model.setVisible(n, all.some(({ dig }) => dig.includes(n)));
        const empty = all.some((one) => one.bare);
        if (empty !== bare) {
            bare = empty;
            if (bare) hadCity = context.visible;
            context.setVisible(bare ? false : hadCity);
        }
        refreshShadows();
    }
    const basements = [...model.parts.keys()].filter((name) => name.startsWith('Basement_')).map((name) => model.floorOf(name));
    want('structure', null);

    // The camera as it was before a mode moved it, and the way back.
    function remember() {
        home ??= { view: state.get('view'), cam: view.heading().cam };
    }
    // Forget the place, for a link that already names its own camera.
    function goBack(options = {}) {
        if (!home) return;
        const { view: id, cam } = home;
        home = null;
        view.resetLimits();
        if (!cam) view.go(id, options);
        else {
            state.set('cam', cam);
            const [x, y, z, az, el, dist, fov] = cam;
            view.flyTo({ target: [x, y, z], az, el, dist, fov }, options);
        }
    }

    return {
        want, remember, goBack,
        inner,
        // Animations that must be over before another mode takes the building.
        onFinish: (fn) => finishers.add(fn),
        finish: () => finishers.forEach((fn) => fn()),
    };
}
