// The spaces as the model has them, with an invented state of sale for each.

export const statuses = [
    { id: 'available', label: '可售' },
    { id: 'reserved', label: '保留' },
    { id: 'sold', label: '已售' },
];
export const types = [
    { id: 'standard', label: '標準' },
    { id: 'large', label: '大型' },
    { id: 'ev', label: '充電' },
];
export const labelOf = (list, id) => list.find((one) => one.id === id)?.label ?? '—';

// The same number between 0 and 1 for the same space on every visit.
function chance(text) {
    let seed = 2166136261;
    for (const letter of text) seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489917);
    return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
}
const statusOf = (id) => {
    const luck = chance(`space ${id}`);
    return luck < 0.44 ? 'sold' : luck < 0.56 ? 'reserved' : 'available';
};

// → { levels: [{ n, id: 'B2', spots: [{ id, code: '026', …, status }] }] }, the highest first
export async function loadParking(app) {
    const data = await app.loadJson('parking.json');
    if (!data) throw new Error('No parking.json');
    const levels = [...data.levels]
        .sort((a, b) => b.n - a.n)
        .map(({ n }) => ({
            n,
            id: app.units.floorLabel(n),
            spots: data.spots.filter(({ level }) => level === n).map((spot) => ({ ...spot, code: spot.id.split('-').at(-1), status: statusOf(spot.id) })),
        }));
    return { levels: levels.filter(({ spots }) => spots.length) };
}
