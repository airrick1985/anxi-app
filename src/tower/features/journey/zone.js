import * as T from 'three';
import { atBearing, loop } from './path.js';
import { createStrip } from './strip.js';

// A volume of light over a part of the plan: bright at the foot, fading upward.
const vertex = /* glsl */ `
    attribute vec2 rise; // 0 at the foot to 1 at the top, 1 on level faces
    varying vec2 vRise;
    void main() {
        vRise = rise;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        gl_Position.z -= .00002 * gl_Position.w;
    }`;
const fragment = /* glsl */ `
    uniform vec3 colour;
    uniform float strength, hidden;
    varying vec2 vRise;
    void main() {
        float wall = mix(.5, .05, sqrt(vRise.x));
        float level = mix(.4, .16, vRise.x);
        float alpha = mix(wall, level, vRise.y) * strength * mix(1., .38, hidden);
        gl_FragColor = vec4(colour, alpha);
        #include <colorspace_fragment>
    }`;

// One of { circle: [x, z, r] }, { sector: [r0, r1, from, to] } with compass bearings,
// { polygon: [[x, z], …], hole }.
function outline({ circle, sector, polygon, hole }) {
    const round = (radius, from, to) => {
        const count = Math.max(2, Math.ceil(Math.abs(to - from) / 5));
        return Array.from({ length: count + 1 }, (_, i) => atBearing(radius, from + ((to - from) * i) / count));
    };
    if (circle) {
        const [x, z, r] = circle;
        return { outer: round(r, 0, 360).slice(0, -1).map(([u, v]) => [x + u, z + v]), holes: [] };
    }
    if (sector) {
        const [r0, r1, from, to] = sector;
        if (Math.abs(to - from) >= 360) return { outer: round(r1, 0, 360).slice(0, -1), holes: [round(r0, 0, 360).slice(0, -1)] };
        return { outer: [...round(r1, from, to), ...round(r0, to, from)], holes: [] };
    }
    return { outer: polygon, holes: hole ? [outline(hole).outer] : [] };
}

export function createZones(app, { color }) {
    const uniforms = { colour: { value: app.color(color) }, strength: { value: 0 } };
    const group = new T.Group();
    group.name = 'Journey zone';
    group.visible = false;
    app.scene.add(group);
    const rim = createStrip(app, { color, arrows: false, half: 0.1, least: 0.7 });
    const meshes = [true, false].map((hidden, i) => {
        const mesh = new T.Mesh(
            new T.BufferGeometry(),
            new T.ShaderMaterial({
                uniforms: { ...uniforms, hidden: { value: Number(hidden) } },
                vertexShader: vertex,
                fragmentShader: fragment,
                transparent: true,
                depthWrite: false,
                depthFunc: hidden ? T.GreaterDepth : T.LessEqualDepth,
                side: T.DoubleSide,
            }),
        );
        mesh.frustumCulled = false;
        mesh.renderOrder = 6 + i;
        mesh.userData.noPick = true;
        group.add(mesh);
        return mesh;
    });

    // zones: outlines as above with `y`, the foot in metres over the ground floor or over
    // `floor`, and `h`, the height of the light.
    function set(zones) {
        const position = [];
        const rise = [];
        const index = [];
        const rims = [];
        const push = (x, y, z, up, level) => {
            position.push(x, y, z);
            rise.push(up, level);
            return position.length / 3 - 1;
        };
        for (const zone of zones) {
            const { y = 0, h = 3, floor } = zone;
            const lift = floor === undefined ? 0 : app.units.floor(floor).y + (app.model.floorState(floor)?.lift ?? 0);
            const foot = lift + y + 0.05;
            const { outer, holes } = outline(zone);
            for (const ring of [outer, ...holes]) {
                for (let i = 0; i < ring.length; i++) {
                    const [x0, z0] = ring[i];
                    const [x1, z1] = ring[(i + 1) % ring.length];
                    const a = push(x0, foot, z0, 0, 0);
                    push(x1, foot, z1, 0, 0);
                    push(x1, foot + h, z1, 1, 0);
                    push(x0, foot + h, z0, 1, 0);
                    index.push(a, a + 1, a + 2, a, a + 2, a + 3);
                }
                rims.push(loop(ring.map(([x, z]) => new T.Vector3(x, foot, z))));
            }
            const flat = [outer, ...holes].map((ring) => ring.map(([x, z]) => new T.Vector2(x, z)));
            const faces = T.ShapeUtils.triangulateShape(flat[0], flat.slice(1));
            for (const [height, up] of [[foot, 0], [foot + h, 1]]) {
                const first = position.length / 3;
                for (const p of flat.flat()) push(p.x, height, p.y, up, 1);
                for (const [a, b, c] of faces) index.push(first + a, first + b, first + c);
            }
        }
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
        geometry.setAttribute('rise', new T.Float32BufferAttribute(rise, 2));
        geometry.setIndex(index);
        meshes[0].geometry.dispose();
        for (const mesh of meshes) mesh.geometry = geometry;
        rim.set(rims);
        rim.glow(0.5);
    }
    let stop = null;
    // Fades the light in or out, then rests.
    function light(on) {
        stop?.();
        const from = uniforms.strength.value;
        const to = Number(on);
        let t = 0;
        if (on) group.visible = rim.visible = true;
        stop = app.animate((dt) => {
            t = Math.min(1, t + dt / 0.6);
            uniforms.strength.value = from + (to - from) * t * (2 - t);
            rim.fade(uniforms.strength.value);
            if (t < 1) return true;
            stop = null;
            if (!on) group.visible = rim.visible = false;
            return false;
        });
    }
    return { set, light };
}
