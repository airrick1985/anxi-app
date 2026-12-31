import * as T from 'three';

// Pictures of every kind of plant, taken from its full shape: three turns, each seen level, from
// 30 and from 60 degrees above. From a distance a plant is one of them on a quad. One texture
// holds what the skin needs (brightness, wood, blossom, coverage), the other the normals, so
// light and colour stay live. After a change of season or growth the pictures are taken again.
export const turns = [0.4, 2.5, 4.6];
const rises = [0, 30, 60].map((degrees) => (degrees * Math.PI) / 180);
const columns = 8;

const vertexShader = /* glsl */ `
attribute vec3 plantAnchor;
attribute vec2 plantUv;
attribute vec4 plantCard;
attribute vec4 atlasCell;  // cell, turn, rise, variant
attribute vec4 atlasKind;  // turns in autumn, own layer or -1, width, radius, all to one metre of height
attribute vec4 atlasBloom; // share in flower for the four seasons
attribute float atlasTop;
uniform vec2 plantGrid;
varying vec2 vPlantUv, vCell;
varying vec4 vPlantCard;
varying float vPlantLeaf;
varying vec3 vSide, vPoint;
PLANT_COVER
vec3 turned(vec3 p) {
    float c = cos(atlasCell.y), s = sin(atlasCell.y);
    return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
}
void main() {
    vec3 scale = vec3(atlasKind.z, 1., atlasKind.z);
    float rank = plantRank(plantCard.y, atlasCell.w);
    vec3 p = turned(mix(plantAnchor, position, plantOpen(rank, plantCard.w)) * scale);
    vSide = turned(normal / scale);
    vPlantUv = plantUv;
    vPlantCard = plantCover(rank, atlasKind.x, dot(atlasBloom, plantSeason), atlasKind.y < 0. ? plantCard.x : atlasKind.y, plantCard.z);
    vPlantLeaf = plantCard.w;
    float s = sin(atlasCell.z), c = cos(atlasCell.z);
    vPoint = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
    vCell = vec2(vPoint.x / (2. * atlasKind.w) + .5, (vPoint.y + atlasKind.w * s) / (atlasTop * c + 2. * atlasKind.w * s));
    vec2 cell = vec2(mod(atlasCell.x, plantGrid.x), floor(atlasCell.x / plantGrid.x));
    vec2 at = (cell + mix(vec2(PLANT_EDGE), vec2(1. - PLANT_EDGE), vCell)) / plantGrid;
    gl_Position = vec4(at * 2. - 1., -vPoint.z * .3, 1.);
}`;
const fragmentShader = /* glsl */ `
uniform float side; // 0 skin, 1 normals
varying vec2 vCell;
varying vec3 vSide, vPoint;
PLANT_SPRAY
void main() {
    if (any(greaterThan(abs(vCell - .5), vec2(.5)))) discard;
    vec4 skin;
    if (vPlantLeaf < .5) {
        skin = vec4(plantGrain() * vPlantCard.w / 1.5, 1., 0., 1.);
    } else {
        vec4 spray = plantSpray();
        float facet = abs(normalize(cross(dFdx(vPoint), dFdy(vPoint))).z);
        float whole = max(max(spray.a, spray.g), max(spray.b, .01));
        if (whole * smoothstep(.06, .26, facet) < .5) discard;
        float leaf = smoothstep(.3, .8, spray.a / whole), bloom = saturate(spray.b / whole);
        float bright = mix(mix(1., mix(.42, 1.34, spray.r), leaf), .72 + .36 * spray.r, bloom);
        skin = vec4(bright * mix(.27, 1., vPlantCard.w) / 1.5, (1. - leaf) * (1. - bloom), bloom, 1.);
    }
    gl_FragColor = side < .5 ? skin : vec4(normalize(vSide) * .5 + .5, 1.);
}`;

// kinds: [{ form, layer, turn, bloom, width }], width to one metre of height.
// shape(form): the geometry of buildShape.
export function createAtlas({ renderer }, { kinds, shape, cell, uniforms, cover, spray }) {
    const each = turns.length * rises.length;
    const rows = Math.ceil((kinds.length * each) / columns);
    const sheet = () => {
        const target = new T.WebGLRenderTarget(columns * cell, rows * cell, {
            generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, stencilBuffer: false,
        });
        target.texture.colorSpace = T.NoColorSpace;
        return target;
    };
    const sheets = [sheet(), sheet()];
    const edge = (4 / cell).toFixed(5);
    const fill = (text) => text.replaceAll('PLANT_EDGE', edge).replace('PLANT_COVER', cover).replace('PLANT_SPRAY', spray);
    const grid = new T.Vector2(columns, rows);
    const material = new T.ShaderMaterial({
        uniforms: { ...uniforms, plantGrid: { value: grid }, side: { value: 0 } },
        vertexShader: fill('#include <common>\n' + vertexShader),
        fragmentShader: fill('#include <common>\n' + fragmentShader),
        side: T.DoubleSide,
    });
    const scene = new T.Scene();
    const camera = new T.Camera();

    // Radius to the width of a plant and height of the crown, from the corners of the cards. The
    // sprays do not reach into the corners.
    const bounds = kinds.map(({ form }) => {
        const { array } = shape(form).attributes.position;
        let radius = 0;
        let top = 0;
        for (let i = 0; i < array.length; i += 3) {
            radius = Math.max(radius, Math.hypot(array[i], array[i + 2]));
            top = Math.max(top, array[i + 1]);
        }
        return [radius * 0.92, top * 0.97];
    });
    for (const form of new Set(kinds.map((kind) => kind.form))) {
        const geometry = new T.InstancedBufferGeometry();
        const { index, attributes } = shape(form);
        geometry.setIndex(index);
        for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
        const lists = { atlasCell: [], atlasKind: [], atlasBloom: [], atlasTop: [] };
        kinds.forEach((kind, k) => {
            if (kind.form !== form) return;
            turns.forEach((turn, t) => rises.forEach((rise, r) => {
                lists.atlasCell.push(k * each + t * rises.length + r, turn, rise, t);
                lists.atlasKind.push(kind.turn, kind.layer, kind.width, bounds[k][0] * kind.width);
                lists.atlasBloom.push(...kind.bloom);
                lists.atlasTop.push(bounds[k][1]);
            }));
        });
        for (const [name, list] of Object.entries(lists)) {
            geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(list), name === 'atlasTop' ? 1 : 4));
        }
        geometry.instanceCount = lists.atlasTop.length;
        const mesh = new T.Mesh(geometry, material);
        mesh.frustumCulled = false;
        scene.add(mesh);
    }

    const clear = new T.Color();
    function bake() {
        const before = renderer.getRenderTarget();
        const alpha = renderer.getClearAlpha();
        renderer.getClearColor(clear);
        renderer.setClearColor(0x000000, 0);
        sheets.forEach((target, i) => {
            material.uniforms.side.value = i;
            renderer.setRenderTarget(target);
            renderer.clear();
            renderer.render(scene, camera);
        });
        renderer.setClearColor(clear, alpha);
        renderer.setRenderTarget(before);
    }
    return {
        bake, bounds, edge,
        ready: () => renderer.compileAsync(scene, camera),
        uniforms: { plantAtlas: { value: sheets[0].texture }, plantAtlasSide: { value: sheets[1].texture }, plantGrid: { value: grid } },
    };
}
