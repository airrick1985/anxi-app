import finishes from '../../taozhu/interior/finishes.json';
import layouts from '../../taozhu/interior/layouts.json';
import { loadParking, statuses, types } from '../parking/data.js';
import { directions } from '../sales/filter.js';

const named = (list) => list.map(({ id, name, label }) => ({ id, label: label ?? name }));

// The lists behind the keys of the remote, so that it needs no data files of its own.
export async function createCatalog(app) {
    const { units, view } = app;
    const load = (name) => app.loadJson(name).catch(() => null);
    const [amenities, routes, tour, parking] = await Promise.all([load('amenities.json'), load('routes.json'), load('tour.json'), loadParking(app).catch(() => null)]);
    const facings = new Set(app.sales?.list().map(({ facing }) => facing));
    return {
        // The highest first
        floors: units.floors.filter(({ n, kind }) => n > 0 && kind !== 'roof').reverse()
            .map(({ n }) => ({ n, homes: units.list.filter(({ id }) => units.has(id, n)).map(({ id }) => id) })),
        units: named(units.list),
        views: named(view.presets),
        amenities: named(amenities?.amenities ?? []),
        routes: named(routes?.routes ?? []),
        layouts: named(layouts.variants),
        finishes: named(finishes.schemes),
        steps: (tour?.steps ?? []).map(({ id, name }) => ({ id, label: name })),
        levels: (parking?.levels ?? []).map(({ id, spots }) => ({ id, spots: spots.map(({ code, status, type }) => [code, status, type]) })),
        statuses, types,
        facings: named(directions.filter(([, label]) => facings.has(label)).map(([id, label]) => ({ id, label }))),
    };
}
