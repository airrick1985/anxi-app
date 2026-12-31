import * as T from 'three';
import { wayOf } from './stand.js';

const { degToRad } = T.MathUtils;
const width = 96; // pixels for a quarter of the horizon
const height = 96;
const sights = [
    // Share of the picture, a quarter wide, that makes the sight worth a word
    { id: 'hills', label: '山景', channel: 0, least: 0.006 },
    { id: 'park', label: '公園', channel: 1, least: 0.02 },
    { id: 'skyline', label: '天際線', channel: 2, least: 0.012 },
];

// What a home looks out on. Draws the surroundings once, very small, with hills in red, parks in
// green and tall buildings in blue, and reads off in which direction each fills most of the view.
// Alpha is the distance, up to 250 m.
export function createSurvey(app) {
    const { renderer, context, meta } = app;
    if (!context.group) return () => ({ sights: [], open: null });
    const street = meta.ground ?? 0;
    const material = new T.ShaderMaterial({
        uniforms: { park: { value: app.color('--scene-park') }, kind: { value: 0 } },
        vertexColors: true,
        vertexShader: /* glsl */ `
            varying vec3 at;
            varying vec3 tone;
            void main() {
                at = (modelMatrix * vec4(position, 1.)).xyz;
                tone = color.rgb;
                gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 park;
            uniform float kind;
            varying vec3 at;
            varying vec3 tone;
            void main() {
                float up = at.y - (${street.toFixed(2)});
                vec3 seen = vec3(0.);
                if (kind < .5) seen.b = step(100., up) * step(260., distance(at, cameraPosition));
                else if (kind < 1.5) seen.r = step(28., up);
                else seen.g = 1. - step(.03, distance(tone, park));
                gl_FragColor = vec4(seen, min(1., distance(at, cameraPosition) / 250.));
            }`,
    });
    const scene = new T.Scene();
    const kinds = { City: 0, 'City landmark': 0, Terrain: 1, 'Ground cover': 2 };
    for (const mesh of context.group.children) {
        if (!(mesh.name in kinds)) continue;
        const own = material.clone();
        own.uniforms.kind.value = kinds[mesh.name];
        // The cover lies on the terrain without a gap worth mentioning.
        if (kinds[mesh.name] === 1) Object.assign(own, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
        const copy = new T.Mesh(mesh.geometry, own);
        copy.position.y = street;
        copy.renderOrder = kinds[mesh.name];
        scene.add(copy);
    }
    const target = new T.WebGLRenderTarget(width, height);
    const camera = new T.PerspectiveCamera(90, 1, 2, 6000);
    const pixels = new Uint8Array(width * height * 4);
    const background = new T.Color();
    const known = new Map();
    const way = new T.Vector3();

    // { sights: [{ id, label, bearing }], open }, only what is in front of the façade. `open` is the
    // bearing to look at first: straight out, or past the neighbour that stands right there.
    return ({ floor, unitId }) => {
        const key = floor + unitId;
        if (known.has(key)) return known.get(key);
        const out = app.units.bearing(unitId, floor);
        camera.position.copy(app.units.outward(unitId, floor)).multiplyScalar(37);
        camera.position.y = app.units.floor(floor).y + 1.55;
        const clear = renderer.getClearAlpha();
        renderer.getClearColor(background);
        renderer.setClearColor(0, 1);
        const found = sights.map(() => new Float32Array(360)); // from −180 to +180 degrees of the axis
        const air = new Float32Array(360);
        for (const [i, turn] of [-135, -45, 45, 135].entries()) {
            camera.lookAt(wayOf(out + turn, way).add(camera.position));
            renderer.setRenderTarget(target);
            renderer.clear();
            renderer.render(scene, camera);
            renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
            for (let x = 0; x < width; x++) {
                const a = (Math.atan(((x + 0.5) / width) * 2 - 1) * 180) / Math.PI;
                const slot = Math.min(89, Math.max(0, Math.floor(a + 45))) + i * 90;
                // From a little below the horizon up to the top of an ordinary picture
                let free = 0;
                for (let y = 34; y < 66; y++) free += pixels[(y * width + x) * 4 + 3] / 255;
                air[slot] = Math.max(air[slot], free / 32);
                sights.forEach(({ channel }, k) => {
                    let sum = 0;
                    for (let y = 0; y < height; y++) sum += pixels[(y * width + x) * 4 + channel] > 127;
                    found[k][slot] = Math.max(found[k][slot], sum / height);
                });
            }
        }
        renderer.setRenderTarget(null);
        renderer.setClearColor(background, clear);
        const list = sights.flatMap(({ id, label, least }, k) => {
            const row = found[k];
            // One column of pixels covers up to 1.2 degrees.
            for (let i = 1; i < 359; i++) if (!row[i]) row[i] = Math.min(row[i - 1], row[i + 1]);
            let best = 0;
            let where = 0;
            for (let at = 110; at < 250; at++) {
                let sum = 0;
                for (let i = -20; i <= 20; i++) sum += row[at + i] * (1 - Math.abs(i) / 26);
                // The more the direction leaves the axis of the home, the more it takes.
                sum *= 1 - (Math.abs(at - 180) / 90) * 0.35;
                if (sum > best) [best, where] = [sum, at];
            }
            best /= 25;
            return best > least ? [{ id, label, bearing: (out + where + 180) % 360 }] : [];
        });
        for (let i = 1; i < 359; i++) if (!air[i]) air[i] = Math.min(air[i - 1], air[i + 1]);
        const openness = (at) => {
            let sum = 0;
            for (let i = -24; i <= 24; i++) sum += air[at + i];
            return sum / 49;
        };
        let turn = 180;
        const worth = (at) => openness(at) - Math.abs(at - 180) / 330;
        if (openness(turn) < 0.4) for (let at = 95; at < 265; at++) if (worth(at) > worth(turn)) turn = at;
        const result = { sights: list, open: (out + turn + 180) % 360 };
        known.set(key, result);
        return result;
    };
}
