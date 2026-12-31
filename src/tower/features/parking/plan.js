import * as T from 'three';

// The drawing of one parking level: floor, lane, ramp, core, and the walls and columns of the
// model above them. Everything lies on a layer of its own, which is all that the camera sees
// meanwhile, so nothing of the building has to be hidden and put back.
export const layer = 5;
const cut = 1.5; // metres over the floor: cars stay below, columns and walls reach through
const step = 12; // metres between two arrows
const sheetGap = 0.15; // metres between two layers of the drawing, enough for the depth buffer from 600 m

const column = { circle: 20.9, radius: 0.45 };
const thin = [[14, 16.5], [30.4, 32]]; // radii of the walls around the lobby and along the ramps
const corner = new T.Vector3();
const corners = [new T.Vector3(), new T.Vector3(), new T.Vector3()];

const { PI, cos, hypot, max, min, round, sin } = Math;
const rad = PI / 180;

// Flat shapes in one mesh. Angles are compass bearings, so they run clockwise.
function createSheet(app, floor) {
    const positions = [];
    const colors = [];
    const at = (r, az) => [r * sin(az * rad), -r * cos(az * rad)];
    // `up` counts the layers of the drawing from the floor.
    function triangle(a, b, c, color, up) {
        const y = floor + up * sheetGap;
        // Seen from above.
        const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        for (const [x, z] of turn < 0 ? [a, b, c] : [a, c, b]) {
            positions.push(x, y, z);
            colors.push(color.r, color.g, color.b);
        }
    }
    function polygon(points, name, up) {
        const color = app.color(name);
        for (let i = 2; i < points.length; i++) triangle(points[0], points[i - 1], points[i], color, up);
    }
    function ring(inner, outer, from, to, name, up) {
        const parts = max(2, round((to - from) / 3));
        for (let i = 0; i < parts; i++) {
            const a = from + ((to - from) * i) / parts;
            const b = from + ((to - from) * (i + 1)) / parts;
            polygon([at(outer, a), at(outer, b), at(inner, b), at(inner, a)], name, up);
        }
    }
    // An arrow lying on a circle, or only its head.
    function arrow(r, az, name, up, { tail = true, size = 1 } = {}) {
        const { x: ox, z: oz } = { x: r * sin(az * rad), z: -r * cos(az * rad) };
        const [fx, fz] = [cos(az * rad), sin(az * rad)]; // clockwise along the circle
        const to = (along, aside) => [ox + (fx * along - fz * aside) * size, oz + (fz * along + fx * aside) * size];
        polygon([to(1.5, 0), to(0.35, 0.62), to(0.35, -0.62)], name, up);
        if (tail) polygon([to(0.4, 0.13), to(0.4, -0.13), to(-1.5, -0.13), to(-1.5, 0.13)], name, up);
    }
    function build() {
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
        return geometry;
    }
    return { at, polygon, ring, arrow, build };
}

// The widest band around the core without a space in it: the lane.
function laneOf(spots, inside, outside) {
    const taken = spots
        .map(({ x, z, d }) => [hypot(x, z) - d / 2, hypot(x, z) + d / 2])
        .concat([[0, inside], [outside, outside]])
        .sort((a, b) => a[0] - b[0]);
    let best = [inside, inside];
    let end = 0;
    for (const [from, to] of taken) {
        if (from - end > best[1] - best[0]) best = [end, from];
        end = max(end, to);
    }
    return [best[0] + 0.3, best[1] - 0.3];
}

// ways: legs { from: -2, to: -3, points: [{ arc: [radius, start, end] }] } of the drive route
export function createPlan(app, level, { floor, core = 10.9, ways }) {
    const { model, units } = app;
    const group = new T.Group();
    group.name = `Parking ${level.id}`;
    const node = model.node(`Basement_B${-level.n}`);
    const box = node ? new T.Box3().setFromObject(node) : null;
    const wall = box ? min(box.max.x, box.max.z) : 37.3;
    const [inner, outer] = laneOf(level.spots, core, wall - 1);
    const lane = (inner + outer) / 2;

    const sheet = createSheet(app, floor);
    sheet.polygon([[-900, -900], [900, -900], [900, 900], [-900, 900]], '--scene-lane', -1);
    sheet.ring(core, wall, 0, 360, '--scene-parking-floor', 0);
    sheet.ring(inner, outer, 0, 360, '--scene-lane', 1);
    const ramps = [];
    const written = []; // bearings on the lane where a name stands instead of an arrow
    const mouths = []; // [from, to] where a ramp takes the outer half of the lane
    for (const { from, to, points: [{ arc: [radius, start, end] }] } of ways) {
        // Down to the next level, or up to the one above where nobody parks under that ramp.
        const other = from === level.n ? to : to === level.n ? from : null;
        if (other === null) continue;
        const text = `往 ${units.floorLabel(other)}`;
        const taken = level.spots.some(({ x, z }) => {
            const az = (Math.atan2(x, -z) / rad + 360) % 360;
            return az > start && az < end && Math.abs(hypot(x, z) - radius) < 4;
        });
        if (taken) {
            written.push(end + 5);
            ramps.push({ text, spot: sheet.at(lane, end + 5) });
            continue;
        }
        sheet.ring(radius - 2.95, radius + 2.95, start, end, '--scene-lane', 1);
        mouths.push([start, end]);
        // Heads along the whole way, with room for its name in the middle.
        for (const part of [0.1, 0.24, 0.76, 0.9])
            sheet.arrow(radius, start + (end - start) * part, '--scene-stall-line', 2, { tail: false, size: from === level.n ? 1.5 : -1.5 });
        ramps.push({ text, spot: sheet.at(radius, (start + end) / 2) });
    }
    // Two ways, driven on the right: clockwise on the inside, the other way on the outside.
    const arrows = 2 * round((PI * lane) / step);
    for (let i = 0; i < arrows; i++) {
        const az = (360 * i) / arrows;
        const side = i % 2 ? 1 : -1;
        if (side > 0 && mouths.some(([from, to]) => az > from - 4 && az < to + 4)) continue;
        if (!written.some((name) => Math.abs(((az - name + 540) % 360) - 180) < 12)) sheet.arrow(lane + (side * (outer - inner)) / 4, az, '--white', 2, { size: -side });
    }
    sheet.ring(0, core, 0, 360, '--scene-parking-core', 1);

    // Walls, columns and shafts of the model in one plain colour. Their feet, the parked cars and
    // the model's own floor stay under the sheet.
    const solid = new T.MeshBasicMaterial({ color: app.color('--scene-stall-line'), toneMapped: false });
    const lift = model.floorState(level.n)?.lift ?? 0;
    node?.updateWorldMatrix(true, true);
    const posts = new Map();
    node?.traverse((mesh) => {
        if (!mesh.isMesh || /water/.test(mesh.material.name)) return;
        const copy = new T.Mesh(mesh.geometry, solid);
        copy.name = 'Parking walls';
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(mesh.matrixWorld);
        copy.matrix.elements[13] += floor - cut - units.floor(level.n).y - lift;
        group.add(copy);
        // Thin walls would be hairlines from above, so the line where they are cut gets a width.
        const { index } = mesh.geometry;
        const place = mesh.geometry.attributes.position;
        for (let i = 0; i < (index ?? place).count; i += 3) {
            corners.forEach((p, k) => p.fromBufferAttribute(place, index ? index.getX(i + k) : i + k).applyMatrix4(copy.matrix));
            const ends = [];
            corners.forEach((p, k) => {
                const q = corners[(k + 1) % 3];
                if (p.y > floor === q.y > floor) return;
                const t = (floor - p.y) / (q.y - p.y);
                ends.push([p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t]);
            });
            if (ends.length < 2) continue;
            const [[ax, az], [bx, bz]] = ends;
            const r = hypot(ax + bx, az + bz) / 2;
            const long = hypot(bx - ax, bz - az);
            if (long < 0.01 || !thin.some(([from, to]) => r > from && r < to)) continue;
            const [ox, oz] = [((bz - az) / long) * 0.2, ((ax - bx) / long) * 0.2];
            sheet.polygon([[ax + ox, az + oz], [bx + ox, bz + oz], [bx - ox, bz - oz], [ax - ox, az - oz]], '--scene-stall-line', 2);
        }
        // Round columns are open pipes in the model, so they get a lid: twelve on one circle.
        for (let i = 0; i < place.count; i++) {
            corner.fromBufferAttribute(place, i).applyMatrix4(copy.matrix);
            if (corner.y < floor + 0.5) continue;
            const post = round((T.MathUtils.radToDeg(Math.atan2(corner.x, -corner.z)) + 360) / 30) % 12;
            const [x, z] = sheet.at(column.circle, post * 30);
            if (hypot(corner.x - x, corner.z - z) < column.radius + 0.05) posts.set(post, [x, z]);
        }
    });
    for (const [x, z] of posts.values())
        sheet.polygon(Array.from({ length: 20 }, (_, i) => [x + column.radius * sin(i * 18 * rad), z + column.radius * cos(i * 18 * rad)]), '--scene-stall-line', 2);
    const flat = new T.Mesh(sheet.build(), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    flat.name = 'Parking floor';
    group.add(flat);
    group.traverse((object) => {
        object.layers.set(layer);
        object.userData.noPick = true;
    });
    group.visible = false;
    app.scene.add(group);
    return { group, ramps, wall };
}
