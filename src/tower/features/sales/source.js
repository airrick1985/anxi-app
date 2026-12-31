// Where the sales data comes from. The features only know app.sales, so a live backend
// replaces this file's localSource without touching them. A source is
//
//   {
//       start(onChange) → stop     call onChange([{ unitId, floor, ...fields }, …]) at once or
//                                  later, with all homes or only those that changed
//       save?(unitId, floor, patch)   store what a visitor changed on the model
//   }
//
// With Firestore, start() is onSnapshot(query, (snapshot) => onChange(snapshot.docChanges()…))
// and returns its unsubscribe function; save() is updateDoc(…).
//
// Fields: status 'available' | 'sold' | 'reserved', ping, layout, price (ten thousand dollars).

// The same number between 0 and 1 for the same home on every visit.
function chance(...parts) {
    let seed = 2166136261;
    for (const letter of parts.join('/')) seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489917);
    return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
}
const layouts = ['4 房 3 廳', '5 房 3 廳', '4 房 4 廳'];

// Invented figures for every home that the model has. Nothing here describes the real building.
export function localSource({ units }) {
    const homes = units.floors.flatMap(({ n, units: present = [] }) =>
        present.filter((unitId) => units.has(unitId, n)).map((unitId) => ({ unitId, floor: n })),
    );
    const top = Math.max(...homes.map(({ floor }) => floor));
    const ranked = homes
        .map((home) => ({ ...home, wish: home.floor / top + 0.85 * chance('wish', home.floor, home.unitId) }))
        .sort((a, b) => b.wish - a.wish);
    const sold = Math.round(homes.length * 0.45);
    const reserved = Math.round(homes.length * 0.1);
    const rows = ranked.map(({ unitId, floor }, rank) => {
        // The next in line are the ones on hold, with a few still open between them.
        const status = rank < sold ? 'sold' : rank < sold + reserved * 2 && (rank - sold) % 2 === 0 ? 'reserved' : 'available';
        const ping = Math.round((298 + 22 * (chance('ping', floor, unitId) - 0.5) + 6 * (floor / top)) * 10) / 10;
        return {
            unitId,
            floor,
            status,
            ping,
            layout: layouts[Math.floor(chance('layout', floor, unitId) * layouts.length)],
            price: Math.round((ping * (100 + floor)) / 100) * 100,
        };
    });
    return {
        start(onChange) {
            onChange(rows);
            return () => {};
        },
    };
}
