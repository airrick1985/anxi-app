// The state `status` as text: '' off, 'status' on, or conditions such as
// 's:available.reserved,f:10-21,d:e.se,p:290-305' (state, floors, direction, area in ping).
const compass = { n: '北', ne: '東北', e: '東', se: '東南', s: '南', sw: '西南', w: '西', nw: '西北' };
export const directions = Object.entries(compass);
const letters = Object.fromEntries(directions.map(([id, label]) => [label, id]));

const range = (text) => {
    const [, low, high] = /^(-?[\d.]+)-(-?[\d.]+)$/.exec(text) ?? [];
    return high === undefined || !(Number(low) <= Number(high)) ? null : [Number(low), Number(high)];
};
const some = (text, allowed) => {
    const list = text.split('.').filter((item) => allowed.includes(item));
    return list.length ? list : null;
};
export function parseFilter(text) {
    const filter = { on: !!text && text !== '0', status: null, floors: null, facing: null, ping: null };
    for (const part of (text ?? '').split(',')) {
        const at = part.indexOf(':');
        const value = part.slice(at + 1);
        if (at < 0) continue;
        if (part.startsWith('s:')) filter.status = some(value, ['available', 'reserved', 'sold']);
        if (part.startsWith('f:')) filter.floors = range(value);
        if (part.startsWith('d:')) filter.facing = some(value, Object.keys(compass));
        if (part.startsWith('p:')) filter.ping = range(value);
    }
    return filter;
}
export function formatFilter({ on, status, floors, facing, ping }) {
    if (!on) return '';
    const parts = [
        status?.length && 's:' + status.join('.'),
        floors && 'f:' + floors.join('-'),
        facing?.length && 'd:' + facing.join('.'),
        ping && 'p:' + ping.join('-'),
    ].filter(Boolean);
    return parts.join(',') || 'status';
}
const within = (value, limits) => !limits || (value >= limits[0] && value <= limits[1]);
export const fitsPlace = (filter, record) =>
    within(record.floor, filter.floors) &&
    within(record.ping, filter.ping) &&
    (!filter.facing || filter.facing.includes(letters[record.facing]));
export const fits = (filter, record) =>
    fitsPlace(filter, record) && (!filter.status || filter.status.includes(record.status));
export const isNarrow = ({ status, floors, facing, ping }) => !!(status || floors || facing || ping);
