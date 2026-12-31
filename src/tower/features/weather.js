import * as T from 'three';
import { choice, h } from '../ui/dom.js';
import './weather.css';

const skies = {
    clear: { cover: 0, haze: 0 },
    cloudy: { cover: 0.72, haze: 0.1 },
    rain: { cover: 0.92, haze: 0.3 },
    fog: { cover: 0.95, haze: 0.89 },
};
// Prevailing winds of Taipei, bearing they come from in degrees.
const winds = {
    winter: { from: 55, label: '冬　東北季風', color: '--accent' },
    summer: { from: 215, label: '夏　西南季風', color: '--scene-route' },
};
const { PI, abs, cos, sin, hypot, max, min } = Math;

export default {
    id: 'weather',
    install(app) {
        const { state, ui, light } = app;
        const known = (set) => (text) => (text in set ? text : undefined);
        state.define('weather', { initial: 'clear', parse: known(skies) });
        state.define('wind', { initial: '', parse: known(winds) });

        const sky = choice([['clear', '晴'], ['cloudy', '多雲'], ['rain', '雨'], ['fog', '霧']], (id) => state.set('weather', id), { label: '天氣' });
        const breeze = choice([['', '關'], ['winter', '冬'], ['summer', '夏']], (id) => state.set('wind', id), { label: '季風' });
        const line = (name, { el }) => h('div', { class: 'weather-line' }, h('span', { class: 'name' }, name), el);
        const panel = ui.panel({ id: 'weather', title: '天氣', content: [line('天氣', sky), line('季風示意', breeze)] });
        ui.dock.add({ id: 'weather', group: 'scene', label: '天氣', order: 3, panel });

        const rain = createRain(app);
        const flow = createFlow(app);

        // In mist the tower fades with the city. Glass and water already carry the sky code for
        // their reflections, and a shader may hold it only once.
        for (const material of app.model.materials.values()) {
            if (!material.isMeshStandardMaterial) continue;
            app.sky.haze(material, 250, 6000);
            app.extendMaterial(material, 'one sky', (shader) => {
                shader.fragmentShader = app.sky.glsl + shader.fragmentShader.replaceAll(app.sky.glsl, '');
            });
        }

        let stop = null;
        let first = true;
        state.watch('weather', (id) => {
            sky.set(id);
            stop?.();
            stop = null;
            const { cover, haze } = light.weather;
            const to = skies[id] ?? skies.clear;
            const time = first ? 0 : parseFloat(app.token('--light')) || 0;
            first = false;
            if (!time) light.set(to);
            else {
                let t = 0;
                stop = app.animate((dt) => {
                    t = min(1, t + (dt * 1000) / time);
                    const s = t * t * (3 - 2 * t);
                    light.set({ cover: cover + (to.cover - cover) * s, haze: haze + (to.haze - haze) * s });
                    return t < 1;
                });
            }
            rain.show(id === 'rain');
        });
        state.watch('wind', (id) => {
            breeze.set(id);
            rain.lean(winds[id]);
            flow.show(id);
        });
    },
};

// Something that fades in, moves while it is shown, and costs nothing when it is not.
function moving(app, object, uniforms) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let stop = null;
    object.visible = false;
    return (on) => {
        if (on === (object.visible && uniforms.shown.goal === 1)) return;
        uniforms.shown.goal = on ? 1 : 0;
        if (on) object.visible = true;
        stop?.();
        stop = app.animate((dt) => {
            if (!still) uniforms.time.value += dt;
            const { goal, value } = uniforms.shown;
            uniforms.shown.value = max(0, min(1, value + (goal ? dt : -dt) * 2));
            if (!on && uniforms.shown.value === 0) {
                object.visible = false;
                return false;
            }
            return !still || uniforms.shown.value !== goal;
        });
    };
}

// Streaks in a box that travels with the camera. Three sizes give depth from the lens to the
// far side of the tower.
function createRain(app) {
    const phone = matchMedia('(pointer: coarse)').matches && min(screen.width, screen.height) < 600;
    const count = phone ? 3000 : 7500;
    let object = null;
    const wind = new T.Vector2(1.2, 0.6);
    const uniforms = { ...app.sky.uniforms, time: { value: 0 }, shown: { value: 0, goal: 0 }, pixel: { value: 0 }, wind: { value: wind } };
    let show;

    function build() {
        const geometry = new T.InstancedBufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
        geometry.setIndex([0, 1, 2, 2, 1, 3]);
        const seeds = new Float32Array(count * 4);
        for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
        geometry.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4));
        geometry.instanceCount = count;
        const material = new T.ShaderMaterial({
            uniforms, transparent: true, depthWrite: false,
            vertexShader: /* glsl */ `
                attribute vec4 seed;
                uniform float time, pixel;
                uniform vec2 wind;
                varying float strength;
                varying float across;
                void main() {
                    float size = seed.w < .4 ? 1. : seed.w < .72 ? 3. : 8.;
                    float box = 24. * size;
                    vec3 fall = vec3(wind.x, -9. - 2.5 * seed.x, wind.y);
                    vec3 ahead = vec3(-viewMatrix[0][2], -viewMatrix[1][2], -viewMatrix[2][2]);
                    vec3 middle = cameraPosition + ahead * box * .42;
                    vec3 p = seed.xyz * box + fall * time * (.75 + .25 * size);
                    p = mod(p - middle, box) - box * .5 + middle;
                    vec3 way = normalize(fall);
                    vec3 side = normalize(cross(way, p - cameraPosition));
                    float far = max(.1, dot(p - cameraPosition, ahead));
                    float wide = max(.0035 * size, far * pixel * .55);
                    // Thinner than a pixel means fainter.
                    strength = min(1., .0035 * size / (far * pixel * .55) + .25) * smoothstep(.6, 3., far) * (1. - smoothstep(box * .6, box * .92, far));
                    across = position.x;
                    gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * wide - way * position.y * .55 * size, 1.);
                }`,
            fragmentShader: /* glsl */ `
                uniform vec3 skyFog, skyPhase;
                uniform float shown;
                varying float strength;
                varying float across;
                void main() {
                    vec3 tint = mix(skyFog, vec3(1.), .45 * skyPhase.x + .2 * skyPhase.y + .12);
                    gl_FragColor = vec4(tint, shown * strength * (1. - across * across) * (.5 - .22 * skyPhase.z));
                    #include <colorspace_fragment>
                }`,
        });
        object = new T.Mesh(geometry, material);
        object.name = 'Rain';
        object.frustumCulled = false;
        object.renderOrder = 8;
        object.userData.noPick = true;
        show = moving(app, object, uniforms);
        app.scene.add(object);
        app.on('frame', () => {
            if (object.visible) uniforms.pixel.value = (2 * Math.tan((app.camera.fov * PI) / 360)) / app.canvas.height;
        });
    }
    return {
        show(on) {
            if (on && !object) build();
            show?.(on);
        },
        // Falls aslant in the wind that is shown.
        lean(from) {
            const angle = ((from?.from ?? 60) * PI) / 180;
            wind.set(-sin(angle), cos(angle)).multiplyScalar(from ? 3 : 1.1);
        },
    };
}

// Schematic streamlines. On every level the plan of the tower is an ellipse turned with the
// floor, and the air follows the ideal flow round it (Joukowski map of the flow round a disc).
function createFlow(app) {
    const { units, meta } = app;
    const cache = new Map();
    const uniforms = { time: { value: 0 }, shown: { value: 0, goal: 0 }, pixel: { value: 0 }, ink: { value: new T.Color() }, night: app.light.uniforms.towerEvening };
    const group = new T.Group();
    group.name = 'Wind';
    let show = null;
    let label = null;
    let hand = 0;
    const [at, right, source] = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
    const material = new T.ShaderMaterial({
        uniforms, transparent: true, depthWrite: false, side: T.DoubleSide,
        vertexShader: /* glsl */ `
            attribute vec3 way;
            attribute vec4 run; // side, seconds along the line, offset, place 0–1
            uniform float pixel;
            varying vec4 at;
            void main() {
                vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
                vec3 side = normalize(cross(way, cameraPosition - p));
                float wide = max(.62, distance(p, cameraPosition) * pixel * 4.2);
                at = run;
                gl_Position = projectionMatrix * viewMatrix * vec4(p + side * run.x * wide, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 ink;
            uniform float time, shown, night;
            varying vec4 at;
            void main() {
                float f = fract((at.y - time) / 2.6 + at.z);
                float u = abs(at.x), soft = fwidth(at.x) * 1.2;
                float head = smoothstep(.84, .845, f) * (1. - smoothstep(-soft, soft, u - (1. - f) / .16));
                float tail = smoothstep(.2, .84, f) * (1. - step(.84, f)) * (1. - smoothstep(-soft, soft, u - .3));
                float thread = .16 * (1. - smoothstep(-soft, soft, u - .16));
                float ends = smoothstep(0., .14, at.w) * (1. - smoothstep(.8, 1., at.w));
                gl_FragColor = vec4(mix(ink, mix(ink, vec3(1.), .3), night), max(max(head, tail * .85), thread) * ends * shown * (1. - .3 * night));
                if (gl_FragColor.a < .004) discard;
                #include <colorspace_fragment>
            }`,
    });

    // Lines for one wind as ribbons in a single mesh.
    function trace(from) {
        const angle = (from * PI) / 180;
        const [dx, dz] = [-sin(angle), cos(angle)]; // where the air goes
        const position = [];
        const way = [];
        const run = [];
        const index = [];
        const top = meta.bounds.height;
        const levels = [0.09, 0.27, 0.45, 0.63, 0.81].map((part) => part * top);
        levels.forEach((y, row) => {
            const n = units.floorAt(y);
            const home = units.floor(n)?.units?.length;
            const [a, b] = home ? [38.5, 16] : [23, 22.9];
            const turn = ((units.floor(n)?.twist ?? 0) * PI) / 180;
            const [ex, ez] = [cos(turn), -sin(turn)];
            // World to the frame of the ellipse, long side on the real axis
            const into = (x, z) => [x * ex + z * ez, -x * ez + z * ex];
            const out = (r, i) => [r * ex - i * ez, r * ez + i * ex];
            const [ur, ui] = into(dx, dz);
            const R = (a + b) / 2;
            const k = (a * a - b * b) / 4;
            function speed(x, z, to) {
                const [r, i] = into(x, z);
                // zeta = (z ± sqrt(z² − 4k)) / 2, the root outside the disc
                const [sr, si] = root(r * r - i * i - 4 * k, 2 * r * i);
                let [p, q] = [(r + sr) / 2, (i + si) / 2];
                if (p * p + q * q < R * R * 0.999) [p, q] = [(r - sr) / 2, (i - si) / 2];
                const m = p * p + q * q || 1;
                const [wr, wi] = [(p * p - q * q) / (m * m), (-2 * p * q) / (m * m)]; // 1 / zeta²
                // (conj(u) − R² u / zeta²) / (1 − k / zeta²)
                const [nr, ni] = [ur - R * R * (ur * wr - ui * wi), -ui - R * R * (ur * wi + ui * wr)];
                const [mr, mi] = [1 - k * wr, -k * wi];
                const size = mr * mr + mi * mi || 1e-6;
                const [vx, vz] = out((nr * mr + ni * mi) / size, -(ni * mr - nr * mi) / size);
                to[0] = vx;
                to[1] = vz;
            }
            const v = [0, 0];
            const lines = 10;
            for (let l = 0; l < lines; l++) {
                const side = (l - (lines - 1) / 2) * 9.5 + (row % 2 ? 2.4 : -2.4);
                let x = -dx * 92 - dz * side;
                let z = -dz * 92 + dx * side;
                let seconds = 0;
                const steps = 66;
                const start = position.length / 3;
                const offset = (l * 0.618 + row * 0.37) % 1;
                for (let s = 0; s <= steps; s++) {
                    speed(x, z, v);
                    let fast = hypot(...v) || 1e-3;
                    speed(x + (v[0] / fast) * 1.4, z + (v[1] / fast) * 1.4, v);
                    fast = hypot(...v) || 1e-3;
                    const [ux, uz] = [v[0] / fast, v[1] / fast];
                    for (const e of [-1, 1]) {
                        position.push(x, y, z);
                        way.push(ux, 0, uz);
                        run.push(e, seconds, offset, s / steps);
                    }
                    if (s < steps) {
                        const at = start + s * 2;
                        index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
                    }
                    x += ux * 2.8;
                    z += uz * 2.8;
                    seconds += 2.8 / (15 * max(0.45, min(1.7, fast)));
                }
            }
        });
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
        geometry.setAttribute('way', new T.Float32BufferAttribute(way, 3));
        geometry.setAttribute('run', new T.Float32BufferAttribute(run, 4));
        geometry.setIndex(index);
        const mesh = new T.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = 7;
        mesh.userData.noPick = true;
        return mesh;
    }

    return {
        show(id) {
            const wind = winds[id];
            if (wind) {
                if (!show) {
                    show = moving(app, group, uniforms);
                    app.scene.add(group);
                    app.on('frame', () => {
                        if (!group.visible) return;
                        uniforms.pixel.value = (2 * Math.tan((app.camera.fov * PI) / 360)) / app.stage.size.height;
                        beside();
                    });
                }
                if (!cache.has(id)) {
                    cache.set(id, trace(wind.from));
                    group.add(cache.get(id));
                }
                for (const [key, mesh] of cache) mesh.visible = key === id;
                uniforms.ink.value.copy(app.color(wind.color));
            }
            label?.remove();
            label = null;
            if (wind) {
                const angle = (wind.from * PI) / 180;
                source.set(sin(angle), 0, -cos(angle));
                label = app.ui.label(h('span', {}, wind.label, h('small', { class: 'weather-note' }, '示意')), beside());
            }
            show?.(!!wind);
        },
    };
    // The label stands clear of the tower on the side the wind comes from, above it on a narrow
    // screen.
    function beside() {
        const { height } = meta.bounds;
        if (app.camera.aspect < 1) at.set(0, height + 14, 0);
        else {
            right.setFromMatrixColumn(app.camera.matrixWorld, 0).setY(0).normalize();
            const from = right.dot(source);
            if (abs(from) > 0.12 || !hand) hand = from < 0 ? -1 : 1;
            at.copy(right).multiplyScalar(hand * 62).setY(height * 0.66);
        }
        label?.position.copy(at);
        return at;
    }
}

// Principal square root of a complex number.
function root(r, i) {
    const m = hypot(r, i);
    const p = Math.sqrt(max(0, (m + r) / 2));
    return [p, (i < 0 ? -1 : 1) * Math.sqrt(max(0, (m - r) / 2))];
}
