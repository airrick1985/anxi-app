import * as T from 'three';
import { circle, inset, rounded, Solids } from './geometry.js';
import { color } from './theme.js';

const pad = (n) => String(n).padStart(2, '0');

// A stand-in for tower.glb, built from meta.json with the same node names. The model team's
// file replaces it as soon as meta.json names one.
export function buildPlaceholder(meta) {
    const make = (name, token, roughness, metalness = 0) =>
        Object.assign(new T.MeshStandardMaterial({ color: color(token), roughness, metalness }), { name });
    const structure = make('Pale stone', '--scene-structure', 0.58);
    const planter = make('Planter stone', '--scene-planter', 0.76);
    const soffit = make('Soffit', '#6d7277', 0.6);
    const glass = make('facade_glass', '--scene-glass', 0.16);
    const metal = make('Window frame', '#4d5a66', 0.45);
    const paving = make('Paving', '--scene-ground', 0.82);
    const lawn = make('Lawn', '--scene-park', 0.95);
    glass.color.multiplyScalar(0.42); // Dark rooms behind the panes

    const root = new T.Group();
    root.name = 'Tower';
    function part(name, solids, twist = 0) {
        const group = new T.Group();
        group.name = name;
        for (const [material, shape] of solids) {
            if (!shape.index.length) continue;
            const mesh = new T.Mesh(shape.build(twist), material);
            mesh.name = `${name} ${material.name}`;
            group.add(mesh);
        }
        root.add(group);
        return group;
    }

    const slab = meta.slab ?? 0.35;
    const outlines = new Map(meta.units.map((u) => [u.id, u.polygon]));
    const link = [[-6.5, -7], [6.5, -7], [6.5, 7], [-6.5, 7]];
    for (const { n, y, h, twist, kind, units = [] } of meta.floors) {
        if (kind !== 'residential') continue;
        const plates = new Solids();
        const under = new Solids();
        const beds = new Solids();
        const panes = new Solids();
        const frames = new Solids();
        const top = y + h - slab;
        plates.prism(link, y - slab, y);
        panes.wall(inset(link, 0.7), y, top);
        for (const polygon of units.map((id) => outlines.get(id))) {
            const edge = rounded(polygon, 3.4);
            plates.wall(edge, y - slab, y + 0.02);
            plates.face(edge, y + 0.02, true);
            under.face(edge, y - slab, false);
            beds.curb(inset(edge, 0.12), 0.75, y, y + 0.62);
            const room = inset(rounded(polygon, 2.2, 3), 2.7);
            panes.wall(room, y, top);
            frames.posts(room, 1.7, 0.09, y, top);
        }
        part(`Floor_${pad(n)}`, [[structure, plates], [soffit, under], [planter, beds], [glass, panes], [metal, frames]], twist);
    }

    const roof = meta.floors.find((f) => f.kind === 'roof');
    const ends = [...outlines.values()];
    if (roof) {
        const plates = new Solids();
        const beds = new Solids();
        const pergola = new Solids();
        plates.prism(link, roof.y - slab, roof.y);
        for (const polygon of ends) {
            const edge = rounded(polygon, 3.4);
            plates.prism(edge, roof.y - slab, roof.y);
            beds.curb(inset(edge, 0.12), 0.75, roof.y, roof.y + 0.62);
            const canopy = inset(rounded(polygon, 3), 1.6);
            pergola.curb(canopy, 0.9, roof.y + roof.h - 1.5, roof.y + roof.h - 0.9);
            pergola.posts(inset(canopy, 0.45), 6, 0.22, roof.y, roof.y + roof.h - 1.5);
        }
        part('Roof', [[structure, plates], [planter, beds], [metal, pergola]], roof.twist);
    }

    const lobby = meta.floors.find((f) => f.kind === 'lobby');
    const hall = new Solids();
    const halls = new Solids();
    const hallFrames = new Solids();
    const base = new Solids();
    const columns = new Solids();
    for (const polygon of ends) {
        const room = inset(rounded(polygon, 2.2, 3), 4.2);
        halls.wall(room, 0.45, lobby.h - slab);
        hallFrames.posts(room, 2.6, 0.14, 0.45, lobby.h - slab);
        base.prism(inset(rounded(polygon, 3.4), -2.2), 0.02, 0.45);
        for (const at of [[17, -7], [17, 6]]) columns.wall(circle(0.95, 24, polygon[0][0] > 0 ? at : at.map((v) => -v)), 0, lobby.h - slab);
    }
    hall.prism([[-6, -6.4], [6, -6.4], [6, 6.4], [-6, 6.4]], 0.46, 0.6);
    base.prism([[-7, -9], [7, -9], [7, 9], [-7, 9]], 0.02, 0.45);
    part('Floor_01', [[structure, hall], [glass, halls], [metal, hallFrames]]);
    part('Podium', [[paving, base]]);
    part('Structure_Columns', [[structure, columns]]);

    const shaft = new Solids();
    const cap = new Solids();
    const ribs = new Solids();
    const height = meta.bounds.height;
    const lowest = Math.min(...meta.floors.map((f) => f.y));
    shaft.wall(circle(5.4), 0, height - 0.6);
    cap.prism(circle(5.7), height - 0.6, height);
    ribs.posts(circle(5.45, 24), 1.4, 0.16, 0, height - 0.6);
    part('Core', [[glass, shaft], [structure, cap], [metal, ribs]]);

    // The underground storeys are open boxes, hidden until a feature lifts the ground away.
    for (const { n, y, h, kind } of meta.floors) {
        if (kind !== 'basement') continue;
        const box = [[-38, -30], [38, -30], [38, 30], [-38, 30]];
        const shell = new Solids();
        shell.prism(box, y - slab, y);
        shell.curb(box, 0.6, y, y + h - slab);
        for (const x of [-24, -8, 8, 24])
            for (const z of [-15, 15]) shell.wall([[x - 0.5, z - 0.5], [x + 0.5, z - 0.5], [x + 0.5, z + 0.5], [x - 0.5, z + 0.5]], y, y + h - slab);
        if (y === lowest) shell.wall(circle(5.4), y, 0);
        part(`Basement_B${-n}`, [[structure, shell]]);
    }

    const ground = new Solids();
    const grass = new Solids();
    const site = rounded([[-52, -44], [52, -44], [52, 44], [-52, 44]], 8);
    ground.face(site, 0.012, true);
    ground.curb(site, 0.5, 0, 0.8);
    for (const [x, z, a, b] of [[-32, 28, 14, 9], [32, 29, 14, 8], [-34, -28, 12, 10], [33, -28, 13, 10], [0, -34, 12, 5]])
        grass.prism(circle(1, 40).map(([u, v]) => [x + u * a, z + v * b]), 0.012, 0.16);
    part('Site', [[paving, ground], [lawn, grass]]);
    return root;
}
