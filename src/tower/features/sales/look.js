import { h } from '../../ui/dom.js';

// How the three states of a sale are named, coloured and drawn, everywhere.
export const statuses = [
    { id: 'available', label: '可售', shape: 'circle' },
    { id: 'reserved', label: '保留', shape: 'diamond' },
    { id: 'sold', label: '已售', shape: 'square' },
];
const known = new Map(statuses.map((status) => [status.id, status]));
export const statusOf = (id) => known.get(id) ?? null;

export const swatch = (id) =>
    h('i', { class: `swatch ${statusOf(id)?.shape ?? 'none'}`, style: `--swatch: var(--scene-${id})` });

export const badge = (id) =>
    h('span', { class: `tag sales-badge ${id}` }, swatch(id), statusOf(id)?.label ?? '—');

// A home is written '18A' in links and states: floor, then unit.
export const keyOf = (unitId, floor) => floor + unitId;

export function placeOf(app, key) {
    const [, floor, unitId] = /^(-?\d+)(.+)$/.exec(key ?? '') ?? [];
    return unitId && app.units.has(unitId, Number(floor)) ? { unitId, floor: Number(floor) } : null;
}
export const unitName = (app, unitId) => app.units.unit(unitId).label ?? unitId;
export const homeName = (app, { unitId, floor }) => `${app.units.floorLabel(floor)} ${unitName(app, unitId)}`;

export const area = (record) => (record?.ping ? `${record.ping.toFixed(1)} 坪` : '—');
export const sunshine = (record) => (Number.isFinite(record?.sunHours) ? `${record.sunHours.toFixed(1)} 小時` : '未計算');
export const price = (record) => (record?.price ? `${(record.price / 10000).toFixed(2)} 億` : '—');
