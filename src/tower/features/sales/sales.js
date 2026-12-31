import { keyOf } from './look.js';

// app.sales: what is for sale, kept in step with one source (see source.js).
// A record is { unitId, floor, status, ping, layout, facing, price, sunHours? }. Records are
// replaced, never changed, so an old one stays as it was.
export function createSales({ units }, source) {
    const records = new Map();
    const listeners = new Set();
    const order = units.floors.flatMap(({ n, units: present = [] }) => present.map((unitId) => keyOf(unitId, n)));

    function take(rows) {
        const changes = [];
        for (const { unitId, floor, ...patch } of rows) {
            if (!units.has(unitId, floor)) continue;
            const key = keyOf(unitId, floor);
            const old = records.get(key) ?? null;
            if (old && Object.entries(patch).every(([name, value]) => Object.is(old[name], value))) continue;
            const record = { facing: units.facing(unitId, floor), ...old, ...patch, unitId, floor };
            records.set(key, record);
            changes.push({ key, record, old });
        }
        if (changes.length) for (const fn of listeners) fn(changes);
    }
    const list = () => order.map((key) => records.get(key)).filter(Boolean);
    const get = (unitId, floor) => records.get(keyOf(unitId, floor)) ?? null;
    // fn([{ key, record, old }]) after every change. Returns the function that ends it.
    function subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
    }
    // Shown at once. A source that stores data decides which fields it keeps.
    function set(unitId, floor, patch) {
        take([{ unitId, floor, ...patch }]);
        source.save?.(unitId, floor, patch);
    }
    const stop = source.start(take);
    return {
        list, get, subscribe, set, stop,
        // Figures stay in the data. They are shown only when the link asks for them.
        showPrice: new URLSearchParams(location.search).get('price') === '1',
    };
}
