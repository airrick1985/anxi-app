import * as T from 'three';

const spread = 2.6; // The soft light at the sides reaches this many half widths
const spacing = 6; // metres between arrows
const apart = 32; // pixels of the 1280 screen between them at least
const pixels = () => Math.min(12, Math.max(4, innerWidth * 0.003125)); // --u of tokens.css

// Lies on the ground, or turns toward the camera where the line runs upward. Widens far away
// so that it never gets thinner than `least` pixels, seen from any angle. The depth is taken a
// little in front of the surface, which keeps it from flickering against the paving.
const head = /* glsl */ `
    uniform float viewHeight, least, half_;
    vec3 across, eye;
    float reach;
    void lay(vec3 at, vec3 along, float wide) {
        eye = cameraPosition - at;
        float far = length(eye);
        eye /= far;
        vec3 facing = normalize(cross(along, eye) + vec3(1e-5));
        across = abs(along.y) > .7 ? facing : normalize(vec3(-along.z, 0., along.x));
        float metres = 2. * max(.1, -(viewMatrix * vec4(at, 1.)).z) / (projectionMatrix[1][1] * viewHeight);
        reach = wide * max(half_, .5 * least * metres / max(.3, abs(dot(across, facing))));
    }
    void put(vec3 at, float lead) {
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
        vec4 nearer = projectionMatrix * viewMatrix * vec4(at + eye * (lead + .0012 * distance(cameraPosition, at)), 1.);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
    }`;
const lineVertex = /* glsl */ `
    attribute vec3 along;
    attribute vec4 way; // metres from the start, side, opacity behind things, 1 in a lift
    varying vec4 vWay;
    ${head}
    void main() {
        lay(position, along, 1. - .5 * way.w);
        vWay = way;
        put(position + across * way.y * reach * ${spread.toFixed(1)}, .12);
    }`;
const lineFragment = /* glsl */ `
    uniform vec3 colour;
    uniform float shown, glow, flow, hidden, strength;
    varying vec4 vWay;
    void main() {
        if (vWay.x > shown) discard;
        float side = abs(vWay.y) * ${spread.toFixed(1)};
        float soft = fwidth(side);
        float line = 1. - smoothstep(1. - soft, 1. + soft, side);
        float halo = glow * (1. - vWay.w) * pow(max(0., 1. - abs(vWay.y)), 2.);
        float wave = .5 + .5 * cos((vWay.x - flow) * ${((2 * Math.PI) / 24).toFixed(5)});
        float front = exp(-(shown - vWay.x) * .16) * step(shown, 1e5);
        vec3 light = colour * (1. + .22 * wave) + vec3(.5, .45, .4) * front;
        float alpha = max(line, halo * (.55 + .45 * wave));
        if (hidden > .5) {
            if (vWay.z < .5 && fract(vWay.x / 3.) > .56) discard;
            alpha = line * vWay.z + halo * step(.5, vWay.z) * .6;
        }
        gl_FragColor = vec4(light, alpha * strength * (1. - .35 * vWay.w));
        #include <colorspace_fragment>
    }`;
const arrowVertex = /* glsl */ `
    attribute vec4 at; // and how much of the arrow shows
    attribute vec4 along;
    varying vec2 vUv;
    varying float vThrough, vShown;
    ${head}
    void main() {
        lay(at.xyz, along.xyz, 1.);
        vUv = position.xy;
        vThrough = along.w;
        vShown = at.w;
        put(at.xyz + (across * position.x + along.xyz * position.y) * reach, .2);
    }`;
const arrowFragment = /* glsl */ `
    uniform float hidden, strength;
    varying vec2 vUv;
    varying float vThrough, vShown;
    void main() {
        float d = abs(vUv.y + abs(vUv.x) * 1.05 - .42) - .27;
        d = max(d, abs(vUv.x) - .78);
        float soft = fwidth(d);
        float alpha = vShown * (1. - smoothstep(-soft, soft, d));
        if (alpha * strength < .01) discard;
        gl_FragColor = vec4(vec3(1.), alpha * strength * (hidden > .5 ? vThrough : 1.));
        #include <colorspace_fragment>
    }`;

// A strip of light along a path from path.js, with arrows that move along it. Two passes: in
// sight, and dashed where something stands in front. A lift is a thin line without arrows: nobody
// walks or drives there. behind: least opacity of what is hidden. A path with `side` set is a
// branch of the way: fainter where it is hidden, and without arrows.
export function createStrip(app, { color = '--scene-route', arrows = true, half = 0.12, least = 1, behind = 0 } = {}) {
    const { canvas, scene } = app;
    const group = new T.Group();
    group.name = 'Journey strip';
    group.userData.noPick = true;
    group.visible = false;
    scene.add(group);

    const shared = {
        viewHeight: { value: 1080 },
        colour: { value: app.color(color) },
        shown: { value: 1e6 },
        glow: { value: 0.3 },
        flow: { value: 0 },
        strength: { value: 1 },
    };
    const line = { ...shared, least: { value: 4 }, half_: { value: half } };
    const arrow = { ...shared, least: { value: 14 }, half_: { value: 0.55 } };
    const build = (uniforms, vertexShader, fragmentShader, hidden) =>
        new T.ShaderMaterial({
            uniforms: { ...uniforms, hidden: { value: Number(hidden) } },
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            depthFunc: hidden ? T.GreaterDepth : T.LessEqualDepth,
            side: T.DoubleSide,
        });
    const meshes = [];
    let geometry = null;
    let marks = null;
    let path = null;
    let count = 0;
    let ways = []; // for every path: { own, length, lifts: [{ from, to }] }, the length without lifts
    let sparse = 0; // every 2^sparse-th arrow is shown, whole numbers and between

    const mesh = (shape, material, order) => {
        const item = new T.Mesh(shape, material);
        item.frustumCulled = false;
        item.renderOrder = order; // After the glass, which would otherwise be drawn over it
        item.userData.noPick = true;
        group.add(item);
        meshes.push(item);
        return item;
    };
    const lines = [true, false].map((hidden, i) => mesh(new T.BufferGeometry(), build(line, lineVertex, lineFragment, hidden), 8 + i));
    const flags = arrows
        ? [true, false].map((hidden, i) => mesh(new T.BufferGeometry(), build(arrow, arrowVertex, arrowFragment, hidden), 10 + i))
        : [];

    function measure() {
        const ratio = canvas.width / Math.max(1, app.stage.size.width);
        shared.viewHeight.value = canvas.height;
        line.least.value = pixels() * ratio * least;
        arrow.least.value = pixels() * ratio * 3.6;
    }
    app.on('resize', measure);
    app.on('pixels', measure);
    measure();

    // Several paths at once become one mesh. The arrows follow every one of them.
    function set(paths) {
        geometry?.dispose();
        marks?.dispose();
        path = paths;
        const total = paths.reduce((sum, { dist }) => sum + dist.length, 0);
        const position = new Float32Array(total * 6);
        const along = new Float32Array(total * 6);
        const way = new Float32Array(total * 8);
        ways = paths.map(({ length, legs = [], dist, side }) => {
            const lifts = legs.filter(({ leg }) => leg.lift).map(({ start, end }) => ({ from: dist[Math.max(0, start - 1)], to: dist[end] }));
            const level = lifts.reduce((sum, { from, to }) => sum - to + from, length);
            // Whole eights can be thinned out evenly, also round a closed way.
            const wish = level / spacing;
            return { own: side ? 0 : wish < 6 ? Math.max(1, 2 ** Math.round(Math.log2(wish))) : Math.round(wish / 8) * 8, length: level, lifts };
        });
        const index = [];
        let v = 0;
        paths.forEach(({ points, tangents, dist, through, side: branch }, p) => {
            const least = behind * (branch ? 0.4 : 1);
            for (let i = 0; i < dist.length; i++) {
                const lift = ways[p].lifts.some(({ from, to }) => dist[i] > from + 0.01 && dist[i] <= to + 0.01);
                for (const side of [-1, 1]) {
                    for (let k = 0; k < 3; k++) {
                        position[v * 3 + k] = points[i * 3 + k];
                        along[v * 3 + k] = tangents[i * 3 + k];
                    }
                    way.set([dist[i], side, Math.max(least, through[i]), Number(lift)], v * 4);
                    v++;
                }
                if (i) index.push(v - 4, v - 2, v - 3, v - 3, v - 2, v - 1);
            }
        });
        geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.BufferAttribute(position, 3));
        geometry.setAttribute('along', new T.BufferAttribute(along, 3));
        geometry.setAttribute('way', new T.BufferAttribute(way, 4));
        geometry.setIndex(index);
        for (const item of lines) item.geometry = geometry;
        if (arrows) {
            count = ways.reduce((sum, { own }) => sum + own, 0);
            marks = new T.InstancedBufferGeometry();
            marks.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
            marks.setIndex([0, 1, 2, 0, 2, 3]);
            marks.setAttribute('at', new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage));
            marks.setAttribute('along', new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage));
            marks.instanceCount = count;
            for (const item of flags) item.geometry = marks;
        }
        shared.flow.value = 0;
        thin();
        flow(0);
    }
    // Arrows that would crowd on a small screen or from far away leave every second one out, then
    // every fourth. The scale is that of the whole way as it lies in the picture.
    const [a, b] = [new T.Vector3(), new T.Vector3()];
    function thin() {
        const { camera, stage } = app;
        let metres = 0;
        let seen = 0;
        for (const { points, dist } of path) {
            for (let i = 8; i < dist.length; i += 8) {
                a.fromArray(points, (i - 8) * 3).project(camera);
                b.fromArray(points, i * 3).project(camera);
                if (a.z > 1 || b.z > 1) continue;
                metres += dist[i] - dist[i - 8];
                seen += Math.hypot((a.x - b.x) * stage.size.width, (a.y - b.y) * stage.size.height) / 2;
            }
        }
        const gap = (spacing * seen) / (metres || 1);
        sparse = gap ? Math.max(0, Math.log2(((apart / 4) * pixels()) / gap)) : 0;
    }
    app.on('frame', () => { if (group.visible && marks) thin(); });
    // Move the arrows on by some metres.
    function flow(metres) {
        shared.flow.value += metres;
        if (!marks) return;
        const at = marks.attributes.at.array;
        const along = marks.attributes.along.array;
        let mark = 0;
        for (let p = 0; p < path.length; p++) {
            const { points, tangents, dist, through } = path[p];
            const { own, length, lifts } = ways[p];
            const gap = length / own;
            for (let i = 0; i < own; i++, mark++) {
                let s = (i * gap + shared.flow.value) % length;
                // Lifts are passed over.
                for (const { from, to } of lifts) if (s > from) s += to - from;
                // 0 for every second arrow, 1 for every fourth …, the last ones for good
                const rank = i ? Math.log2(i & -i) : 9;
                let low = 0;
                let high = dist.length - 1;
                while (high - low > 1) {
                    const middle = (low + high) >> 1;
                    if (dist[middle] <= s) low = middle;
                    else high = middle;
                }
                const t = (s - dist[low]) / Math.max(1e-6, dist[high] - dist[low]);
                for (let k = 0; k < 3; k++) {
                    at[mark * 4 + k] = points[low * 3 + k] + (points[high * 3 + k] - points[low * 3 + k]) * t;
                    along[mark * 4 + k] = tangents[low * 3 + k];
                }
                at[mark * 4 + 3] = s > shared.shown.value ? 0 : Math.min(1, Math.max(0, rank + 1 - sparse));
                along[mark * 4 + 3] = Math.max(behind, through[low]);
            }
        }
        marks.attributes.at.needsUpdate = true;
        marks.attributes.along.needsUpdate = true;
    }
    return {
        group, set, flow,
        glow: (value) => { shared.glow.value = value; },
        // Draw the first metres only.
        show: (metres) => { shared.shown.value = metres; },
        fade: (value) => { shared.strength.value = value; },
        get visible() { return group.visible; },
        set visible(on) { group.visible = on; },
    };
}
