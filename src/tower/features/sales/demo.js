import { keyOf } from './look.js';

const pace = 4200; // milliseconds between two changes

// Stands in for the sales office at the show: every few seconds one home moves on, from open
// to on hold to sold. When little is left open, a home comes back, so it can run all day.
export function createDemo(app) {
    const { camera, sales, state, units } = app;
    let timer = null;
    let last = null;

    const seen = ({ unitId, floor }) => {
        const way = units.outward(unitId, floor);
        const [x, , z] = camera.position.toArray();
        return (way.x * x + way.z * z) / (Math.hypot(x, z) || 1) > -0.1;
    };
    function step() {
        if (document.hidden) return;
        const list = sales.list();
        const open = list.filter(({ status }) => status === 'available').length;
        const held = list.filter(({ status }) => status === 'reserved').length;
        const busy = [state.get('unit'), ...(state.get('compare') ?? '').split(','), last];
        const [from, to] =
            open < list.length * 0.35 ? ['sold', 'available'] :
            held > list.length * 0.14 || (held && Math.random() < 0.5) ? ['reserved', 'sold'] :
            ['available', 'reserved'];
        const able = list.filter((record) => record.status === from && !busy.includes(keyOf(record.unitId, record.floor)));
        const near = able.filter(seen);
        const pool = near.length ? near : able;
        const next = pool[Math.floor(Math.random() * pool.length)];
        if (!next) return;
        last = keyOf(next.unitId, next.floor);
        sales.set(next.unitId, next.floor, { status: to });
    }
    return {
        run(on) {
            clearInterval(timer);
            timer = null;
            if (!on) return;
            timer = setInterval(step, pace);
        },
    };
}
