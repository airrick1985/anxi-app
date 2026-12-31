import * as T from 'three';

// How long the sun shines directly on the glass of every home on a given day.
//
// Every 5 minutes from sunrise to sunset the building, the city and the hills are drawn as seen
// from the sun, depth only. Test points lie along the glass line of each home, one per metre,
// 0.1 m in front of the glass and 1.2 m above the floor. A point has sun when the sun is in front
// of its glass and nothing lies nearer to the sun in that picture. Every step fills one row of a
// small table on the graphics card, which is read back once at the end.
//
// Everything built counts: slabs, balconies, walls, railings, the neighbours, the terrain. Glass
// balustrades let the sun through. Plants are left out, and so are clouds: these are the hours
// that are possible, not those of an average year.
const every = 5; // minutes
const above = 1.2; // metres over the finished floor
const before = 0.1; // metres in front of the glass
const apart = 1; // metres between two points
const reach = 6500; // metres toward the sun, past the last hill of the terrain
const share = 0.1; // of the glass, about the width of one room, in the sun for an hour to count
const clear = /balustrade|water/;
const solid = /^(City|City landmark|Terrain)$/; // of the surroundings

const { atan2, ceil, hypot, max, min } = Math;

export function createStudy(app, { size = 1024 } = {}) {
    const { context, light, model, renderer, units } = app;
    let kit = null;

    // Meshes of the building where they stand when no storey is pulled out.
    function solids() {
        const list = [];
        for (const [name, node] of model.parts) {
            if (/^(Basement|Structure)_/.test(name)) continue;
            const lift = model.floorState(model.floorOf(name))?.lift ?? 0;
            node.traverse((mesh) => {
                if (!mesh.isMesh) return;
                mesh.updateWorldMatrix(true, false);
                const place = mesh.matrixWorld.clone();
                place.elements[13] -= lift;
                list.push({ name, mesh, place });
            });
        }
        return list;
    }
    // The glass line of a home is where its panes cross the level of the test points.
    function survey(parts) {
        const spots = [];
        const [a, b, c, normal, edge] = Array.from({ length: 5 }, () => new T.Vector3());
        const corners = [a, b, c];
        const walked = new Map();
        for (const { name, mesh, place } of parts) {
            const n = model.floorOf(name);
            const floor = units.floor(n);
            if (!floor?.units?.length || !/facade_glass/.test(mesh.material.name)) continue;
            const level = floor.y + above;
            const { index, attributes: { position } } = mesh.geometry;
            for (let i = 0; i < (index ?? position).count; i += 3) {
                corners.forEach((p, k) => p.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(place));
                normal.subVectors(b, a).cross(edge.subVectors(c, a)).setY(0);
                if (normal.length() < 1e-6) continue;
                normal.normalize();
                const ends = [];
                corners.forEach((p, k) => {
                    const q = corners[(k + 1) % 3];
                    if (p.y > level === q.y > level) return;
                    const t = (level - p.y) / (q.y - p.y);
                    ends.push([p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t]);
                });
                if (ends.length < 2) continue;
                const [[x0, z0], [x1, z1]] = ends;
                const unitId = units.unitAt((x0 + x1) / 2, (z0 + z1) / 2, n);
                if (!unitId) continue;
                const key = n + unitId;
                const long = hypot(x1 - x0, z1 - z0);
                let at = walked.get(key) ?? apart / 2; // metres to the next point
                for (; at < long; at += apart) {
                    const t = at / long;
                    spots.push({ key, x: x0 + (x1 - x0) * t + normal.x * before, y: level, z: z0 + (z1 - z0) * t + normal.z * before, turn: atan2(normal.z, normal.x) });
                }
                walked.set(key, at - long);
            }
        }
        return spots;
    }
    // All that throws a shadow. Storeys that share a mesh are drawn in one go.
    function stand(parts, material) {
        const scene = new T.Scene();
        const alike = new Map();
        for (const { mesh, place } of parts) {
            if (clear.test(mesh.material.name)) continue;
            if (!alike.has(mesh.geometry)) alike.set(mesh.geometry, []);
            alike.get(mesh.geometry).push(place);
        }
        const city = context.group?.children.filter(({ isMesh, name }) => isMesh && solid.test(name)) ?? [];
        for (const mesh of city) {
            mesh.updateWorldMatrix(true, false);
            alike.set(mesh.geometry, [mesh.matrixWorld]);
        }
        for (const [geometry, places] of alike) {
            const mesh = new T.InstancedMesh(geometry, material, places.length);
            places.forEach((place, i) => mesh.setMatrixAt(i, place));
            mesh.frustumCulled = false;
            scene.add(mesh);
        }
        return scene;
    }
    function build() {
        const parts = solids();
        const spots = survey(parts);
        const material = new T.MeshBasicMaterial({ side: T.DoubleSide, colorWrite: false });
        const scene = stand(parts, material);
        // Four points in one pixel of the table.
        const wide = ceil(spots.length / 4);
        const list = new Float32Array(wide * 16).fill(-1e4);
        spots.forEach(({ x, y, z, turn }, i) => list.set([x, y, z, turn], i * 4));
        const places = new T.DataTexture(list, 4, wide, T.RGBAFormat, T.FloatType);
        places.needsUpdate = true;
        const plain = { minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false };
        const shade = new T.WebGLRenderTarget(size, size, { ...plain, depthTexture: new T.DepthTexture(size, size, T.UnsignedIntType) });
        const table = new T.WebGLRenderTarget(wide, 1440 / every, { ...plain, depthBuffer: false });
        const uniforms = {
            places: { value: places }, shade: { value: shade.depthTexture },
            sun: { value: new T.Vector3() }, seen: { value: new T.Matrix4() },
        };
        const sheet = new T.Mesh(
            new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)),
            new T.ShaderMaterial({
                uniforms, depthTest: false, depthWrite: false,
                vertexShader: 'void main() { gl_Position = vec4(position, 1.); }',
                fragmentShader: /* glsl */ `
                    precision highp float;
                    precision highp sampler2D;
                    uniform sampler2D places, shade;
                    uniform vec3 sun;
                    uniform mat4 seen;
                    float lit(int i) {
                        vec4 spot = texelFetch(places, ivec2(i, int(gl_FragCoord.x)), 0);
                        if (spot.y < -999. || dot(vec2(cos(spot.w), sin(spot.w)), sun.xz) <= 0.) return 0.;
                        vec3 at = (seen * vec4(spot.xyz, 1.)).xyz * .5 + .5;
                        // Five centimetres are the picture's own coarseness.
                        return at.z > textureLod(shade, at.xy, 0.).r + ${(0.05 / (reach + 200)).toExponential(3)} ? 0. : 1.;
                    }
                    void main() { gl_FragColor = vec4(lit(0), lit(1), lit(2), lit(3)); }`,
            }),
        );
        sheet.frustumCulled = false;
        const homes = new Map();
        spots.forEach(({ key }, i) => (homes.get(key) ?? homes.set(key, []).get(key)).push(i));
        const heights = spots.map(({ y }) => y);
        return {
            spots, homes, scene, uniforms, shade, table, wide,
            page: new T.Scene().add(sheet),
            camera: new T.OrthographicCamera(),
            // The test points fill an upright cylinder.
            radius: max(...spots.map(({ x, z }) => hypot(x, z))) + 0.2,
            low: min(...heights) - 0.2,
            high: max(...heights) + 0.2,
            dispose() {
                // The meshes lend their geometry from the scene, so only their matrices go.
                for (const mesh of scene.children) mesh.dispose();
                for (const thing of [material, places, shade.depthTexture, shade, table, sheet.geometry, sheet.material]) thing.dispose();
            },
        };
    }

    // The sun in the middle of every step, while it is over the horizon.
    function steps(date) {
        const list = [];
        for (let minute = every / 2; minute < 1440; minute += every) {
            const { direction, elevation } = light.sunAt(date, minute);
            if (elevation > 0) list.push(direction);
        }
        return list;
    }
    function look(direction, row) {
        const { camera, high, low, page, radius, scene, shade, table, uniforms, wide } = kit;
        const half = ((high - low) / 2) * hypot(direction.x, direction.z) + radius * direction.y;
        Object.assign(camera, { left: -radius, right: radius, top: half, bottom: -half, near: 0, far: reach + 200 });
        camera.updateProjectionMatrix();
        const middle = (low + high) / 2;
        camera.position.copy(direction).multiplyScalar(reach);
        camera.position.y += middle;
        camera.lookAt(0, middle, 0);
        camera.updateMatrixWorld();
        uniforms.seen.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        uniforms.sun.value.copy(direction);
        renderer.setRenderTarget(shade);
        renderer.clear(false, true, false);
        renderer.render(scene, camera);
        table.viewport.set(0, row, wide, 1);
        renderer.setRenderTarget(table);
        renderer.render(page, camera);
    }
    function draw(list, from, to) {
        const { autoClear } = renderer;
        const target = renderer.getRenderTarget();
        renderer.autoClear = false;
        for (let i = from; i < to; i++) look(list[i], i);
        renderer.setRenderTarget(target);
        renderer.autoClear = autoClear;
    }

    let cancel = null;
    function stop() {
        cancel?.();
        cancel = null;
    }
    // → { date, homes: Map '18A' → { hours, mean }, day }, or null when it was stopped.
    // hours: time with sun on at least a tenth of the glass. mean: average over all the glass.
    // day: hours from sunrise to sunset.
    async function run(date) {
        stop();
        let live = true;
        cancel = () => { live = false; };
        const started = performance.now();
        kit ??= build();
        const { homes, table, wide } = kit;
        const list = steps(date);
        let at = 0;
        let portion = 8;
        await new Promise((resolve) => {
            app.animate((dt) => {
                if (live && at < list.length) {
                    // Fewer at a time where the graphics card needs long for them.
                    if (at) portion = max(2, min(24, portion * (dt > 0.03 ? 0.6 : 1.4)));
                    const to = min(list.length, at + Math.round(portion));
                    draw(list, at, to);
                    at = to;
                    return true;
                }
                resolve();
                return false;
            });
        });
        if (!live) return null;
        const lit = new Uint8Array(wide * 4 * list.length);
        await renderer.readRenderTargetPixelsAsync(table, 0, 0, wide, list.length, lit);
        if (!live) return null;
        cancel = null;
        const result = new Map();
        for (const [key, places] of homes) {
            let hours = 0;
            let mean = 0;
            for (let row = 0; row < list.length; row++) {
                let count = 0;
                for (const i of places) if (lit[row * wide * 4 + i]) count++;
                if (count >= share * places.length) hours += every / 60;
                mean += (count / places.length) * (every / 60);
            }
            result.set(key, { hours, mean });
        }
        return { date, homes: result, day: (list.length * every) / 60, lit, ms: performance.now() - started };
    }
    return {
        run, stop, steps,
        get kit() { return (kit ??= build()); },
        // Gives the memory on the graphics card back.
        release() {
            stop();
            kit?.dispose();
            kit = null;
        },
    };
}
