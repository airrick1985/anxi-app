import * as T from 'three';
import { scaleOf } from './homes.js';

// A line of constant width on screen around one home: a ring at the floor, one at the ceiling
// and two uprights that close it to a frame from every side. Drawn dark first, 2 pixels wider on
// both sides, and light on top, to stand out from white slabs and night sky alike.
const vertexShader = /* glsl */ `
    attribute vec3 to;
    attribute vec2 corner;
    uniform vec2 screen;
    uniform float width;
    void main() {
        vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        vec4 b = projectionMatrix * modelViewMatrix * vec4(to, 1.);
        // Keep the end behind the camera in front of it.
        if (a.w < .05 && b.w > a.w) a = mix(a, b, (.05 - a.w) / (b.w - a.w));
        if (b.w < .05 && a.w > b.w) b = mix(b, a, (.05 - b.w) / (a.w - b.w));
        vec2 way = (b.xy / b.w - a.xy / a.w) * screen;
        way /= max(length(way), 1e-4);
        vec4 at = mix(a, b, corner.x);
        at.xy += (vec2(-way.y, way.x) * corner.y + way * (corner.x * 2. - 1.) * .5) * width / screen * at.w;
        gl_Position = at;
    }`;
const fragmentShader = /* glsl */ `
    uniform vec3 tone;
    uniform float strength;
    void main() { gl_FragColor = vec4(tone, strength); }`;

// The outline without its small steps, pushed out by `gap` metres.
function around({ outline }, gap) {
    const points = [];
    for (let i = 0; i < outline.length; i += 2) points.push([outline[i], outline[i + 1]]);
    points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => {
        const out = [];
        for (const p of list) {
            while (out.length > 1 && cross(out.at(-2), out.at(-1), p) <= 0) out.pop();
            out.push(p);
        }
        out.pop();
        return out;
    };
    const hull = [...half(points), ...half(points.reverse())];
    return hull.map((here, i) => {
        const [before, after] = [hull.at(i - 1), hull[(i + 1) % hull.length]];
        const [n, m] = [[before, here], [here, after]].map(([p, q]) => {
            const long = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
            return [(q[1] - p[1]) / long, -(q[0] - p[0]) / long];
        });
        const push = gap / Math.max(0.5, 1 + n[0] * m[0] + n[1] * m[1]);
        return [here[0] + (n[0] + m[0]) * push, here[1] + (n[1] + m[1]) * push];
    });
}
function build(home, gap) {
    const ring = around(home, gap);
    const [low, high] = [home.bottom + 0.1, home.bottom + home.height - 0.1];
    const lines = ring.flatMap(([x, z], i) => {
        const [u, w] = ring[(i + 1) % ring.length];
        return [[x, low, z, u, low, w], [x, high, z, u, high, w]];
    });
    // The last two are the upright sides, which move with the camera.
    for (let i = 0; i < 2; i++) lines.push([ring[0][0], low, ring[0][1], ring[0][0], high, ring[0][1]]);
    const geometry = new T.BufferGeometry();
    const [from, to, corner, index] = [[], [], [], []];
    lines.forEach((line, i) => {
        for (const [end, edge] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
            from.push(...line.slice(0, 3));
            to.push(...line.slice(3));
            corner.push(end, edge);
        }
        const v = i * 4;
        index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
    });
    geometry.setAttribute('position', new T.Float32BufferAttribute(from, 3).setUsage(T.DynamicDrawUsage));
    geometry.setAttribute('to', new T.Float32BufferAttribute(to, 3).setUsage(T.DynamicDrawUsage));
    geometry.setAttribute('corner', new T.Float32BufferAttribute(corner, 2));
    geometry.setIndex(index);
    geometry.userData.ring = ring;
    return geometry;
}
// Put the two uprights where the ring ends to the left and to the right of the picture.
function turn(geometry, home, camera) {
    const { ring } = geometry.userData;
    const { position, to } = geometry.attributes;
    const dx = camera.position.x - home.x;
    const dz = camera.position.z - home.z;
    let least = Infinity;
    let most = -Infinity;
    let left = 0;
    let right = 0;
    for (let i = 0; i < ring.length; i++) {
        const x = ring[i][0] - camera.position.x;
        const z = ring[i][1] - camera.position.z;
        const side = (x * dz - z * dx) / Math.max(0.1, -(x * dx + z * dz));
        if (side < least) {
            least = side;
            left = i;
        }
        if (side > most) {
            most = side;
            right = i;
        }
    }
    const start = position.count - 8;
    for (let v = 0; v < 8; v++) {
        const at = ring[v < 4 ? left : right];
        position.setX(start + v, at[0]).setZ(start + v, at[1]);
        to.setX(start + v, at[0]).setZ(start + v, at[1]);
    }
    position.needsUpdate = to.needsUpdate = true;
}

// width in pixels of the 1280 screen. show(home | null)
export function createFrame(app, homes, { width = 3, strength = 1 } = {}) {
    const { camera, scene, stage } = app;
    const screen = { value: new T.Vector2() };
    const line = (name, broad) =>
        new T.ShaderMaterial({
            uniforms: { screen, width: { value: broad }, strength: { value: 0 }, tone: { value: new T.Vector3(...app.rgba(name).slice(0, 3)) } },
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            side: T.DoubleSide,
        });
    const layers = [['--scene-label', width + 4, 1], ['--scene-selected', width, 1]].map(([name, broad, dense], i) => {
        const mesh = new T.Mesh(new T.BufferGeometry(), line(name, broad));
        mesh.name = 'Sales frame';
        mesh.frustumCulled = false;
        mesh.renderOrder = 10 + i;
        mesh.visible = false;
        scene.add(mesh);
        return { mesh, broad, dense: dense * strength };
    });
    let home = null;
    let drawn = null;
    let part = 0;
    let stop = null;

    app.on('frame', () => {
        if (!drawn) return;
        turn(layers[0].mesh.geometry, drawn, camera);
        screen.value.set(stage.size.width, stage.size.height);
        const k = scaleOf(stage);
        const y = homes.lift(drawn);
        for (const { mesh, broad } of layers) {
            mesh.material.uniforms.width.value = broad * k;
            mesh.position.y = y;
        }
    });
    function apply() {
        const on = part > 0 && !!drawn && homes.visible(drawn);
        for (const { mesh, dense } of layers) {
            mesh.visible = on;
            mesh.material.uniforms.strength.value = dense * part;
        }
    }
    function step(dt) {
        const goal = home ? 1 : 0;
        part = goal > part ? Math.min(1, part + dt / 0.26) : Math.max(0, part - dt / 0.14);
        apply();
        if (part !== goal) return true;
        if (!home) drawn = null;
        stop = null;
        return false;
    }
    function show(next) {
        if (home === next) return;
        home = next;
        if (next && next !== drawn) {
            const old = layers[0].mesh.geometry;
            const geometry = build(next, 0.35);
            for (const { mesh } of layers) mesh.geometry = geometry;
            old.dispose();
            drawn = next;
            part = 0;
        }
        stop ??= app.animate(step);
    }
    app.on('floor', () => { if (drawn) apply(); });
    return { show };
}
