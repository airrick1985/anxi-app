import * as T from 'three';
import { blend, byHour, tints } from '../../core/sky.js';
import { hours } from '../../core/theme.js';
import { leafTexture } from './leaves.js';
import { layOut } from './garden.js';
import { buildShape } from './shapes.js';
import { createAtlas, turns } from './atlas.js';
import { createDetail, order } from './detail.js';

// Plants close to the camera are full shapes, one instanced draw a shape. All others are one draw
// of pictures of those shapes, a quad each. Season, growth, floors and night light are uniforms,
// so changing them moves no data.
const seasons = ['spring', 'summer', 'autumn', 'winter'];
// leaf, cell: pixels of a leaf spray and of a plant in the atlas. budget: triangles of the full
// shapes at most. sharp: height on the screen up to which the picture does.
const tiers = {
    high: { leaf: 512, cell: 256, budget: 44000, detail: 1.7, sharp: { tree: 300, shrub: 100 } },
    low: { leaf: 256, cell: 128, budget: 16000, detail: 0.9, sharp: { tree: 170, shrub: 90 } },
};

// What season and growth leave of a spray: layer, leaves, blossom, shade
const cover = /* glsl */ `
uniform vec4 plantSeason;
uniform vec3 plantGrowth;  // height, width, share of the sprays
uniform float plantKeep;   // leaves left on the plants that turn
float plantRank(float own, float variant) { return fract(own + variant * .377); }
float plantOpen(float rank, float leaf) { return leaf < .5 ? 1. : saturate((plantGrowth.z - rank) * 8. + 1.); }
vec4 plantCover(float rank, float turns, float bloom, float layer, float shade) {
    float keep = mix(1., plantKeep, turns) * (1. - .75 * turns * bloom);
    return vec4(layer, saturate((keep * 1.12 - fract(rank * 5.7)) * 9.), saturate((bloom * 1.12 - fract(rank * 3.3)) * 9.), shade);
}
`;
const spray = /* glsl */ `
uniform mediump sampler2DArray plantLeaves;
varying vec2 vPlantUv;
varying vec4 vPlantCard;
varying float vPlantLeaf;
float plantGrain() {
    return .75 + .4 * fract(sin(floor(vPlantUv.x * 9.) * 91.7 + floor(vPlantUv.y * 5.) * 47.1) * 437.5);
}
// red shade, green twigs, blue blossom, alpha leaves, all as they stand on this spray. Small
// copies of a cut-out lose their thin parts, so coverage rises with distance.
vec4 plantSpray() {
    vec4 t = texture(plantLeaves, vec3(vPlantUv, floor(vPlantCard.x + .5)));
    vec2 across = dFdx(vPlantUv) * PLANT_TEXELS, along = dFdy(vPlantUv) * PLANT_TEXELS;
    float level = max(0., .5 * log2(max(dot(across, across), dot(along, along)) + 1e-6));
    float bold = 1. + level * .1;
    t.a *= vPlantCard.y * bold;
    t.b *= vPlantCard.z * bold;
    t.g *= 1. + level * .55;
    return t;
}
`;
const everyPlant = /* glsl */ `
attribute vec4 plantAt;    // x, y, z, turn
attribute vec4 plantSize;  // height, width, room to the slab above, floor row
attribute vec4 plantLean;  // level shift of the top, seed, tone
attribute vec4 plantLook;  // turns in autumn, lit at night, freshness, own layer or -1
uniform vec2 plantFloors[PLANT_FLOORS]; // lift, shown
uniform vec4 plantWind;    // level direction, strength, time
float plantTall() { return min(plantSize.x * plantGrowth.x, plantSize.z); }
float plantWide() { return plantSize.y * plantGrowth.y; }
float plantVariant() { return floor(plantLean.z * PLANT_TURNS); }
// Level shift at a height from 0 to 1 by the lean of the plant and the wind.
vec2 plantShift(float at, float flutter) {
    vec2 shift = plantLean.xy * at * plantTall() / plantSize.x;
    if (plantWind.z > 0.) {
        float beat = plantWind.w * 1.7 + dot(plantAt.xz, plantWind.xy) * -.12 + plantLean.z * 1.5;
        float bend = (.6 + .4 * sin(beat)) * .05 * at * at + .012 * sin(beat * 3.1 + flutter * 6.3) * flutter;
        shift += plantWind.xy * plantWind.z * bend * plantTall();
    }
    return shift;
}
`;

// Full shapes
const nearVertex = cover + /* glsl */ `
attribute vec3 plantAnchor;
attribute vec2 plantUv;
attribute vec4 plantCard;  // layer, rank, shade, 0 bark or 1 leaf
attribute vec4 plantBloom; // share in flower for the four seasons
varying vec2 vPlantUv;
varying vec4 vPlantCard;
varying float vPlantLeaf;
` + everyPlant + /* glsl */ `
vec3 plantScale() { return vec3(plantWide(), plantTall(), plantWide()); }
vec3 plantTurn(vec3 p) {
    float c = cos(plantAt.w), s = sin(plantAt.w);
    return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
}
vec3 plantPoint() {
    vec2 storey = plantFloors[int(plantSize.w + .5)];
    if (storey.y < .5) return vec3(0., -9e3, 0.);
    float rank = plantRank(plantCard.y, plantVariant());
    vec3 p = plantTurn(mix(plantAnchor, position, plantOpen(rank, plantCard.w)) * plantScale());
    p.xz += plantShift(position.y, plantCard.w * plantUv.y * (.4 + .6 * rank));
    vPlantUv = plantUv;
    vPlantCard = plantCover(rank, plantLook.x, dot(plantBloom, plantSeason), plantLook.w < 0. ? plantCard.x : plantLook.w, plantCard.z);
    vPlantLeaf = plantCard.w;
    return p + plantAt.xyz + vec3(0., storey.x, 0.);
}
`;

// Pictures. The quad stands on the root and faces the camera, or the sun when shadows are drawn.
const farVertex = /* glsl */ `
uniform vec3 plantGrowth;
attribute float plantKind, plantNear;
uniform vec2 plantKinds[PLANT_KINDS]; // radius to the width, top of the crown to the height
varying vec4 vFarAt;   // across, up in the lower and in the higher picture, share of the higher
varying vec4 vFarCell; // cells of the two pictures, level direction to the right
varying vec3 vFarLamp; // light, height in metres, 1 in the garden
` + everyPlant + /* glsl */ `
vec3 farEye;
float farRadius;
vec3 plantBoard() {
    vec2 storey = plantFloors[int(plantSize.w + .5)];
    #ifndef PLANT_SHADOW
        if (plantNear > .5) storey.y = 0.;
    #endif
    if (storey.y < .5) return vec3(0., -9e3, 0.);
    int kind = int(plantKind + .5);
    float tall = plantTall() * plantKinds[kind].y;
    farRadius = plantWide() * plantKinds[kind].x;
    vec3 root = plantAt.xyz + vec3(0., storey.x, 0.);
    #ifdef PLANT_SHADOW
        farEye = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    #else
        farEye = normalize(cameraPosition - root - vec3(0., tall * .5, 0.));
    #endif
    // Seen from below the quad stays upright.
    vec3 eye = normalize(vec3(farEye.x, max(farEye.y, 0.), farEye.z) + vec3(1e-4, 0., 0.));
    vec3 right = normalize(vec3(eye.z, 0., -eye.x));
    vec3 up = cross(eye, right);
    float rise = asin(min(eye.y, 1.));
    // Two neighbours of the pictures at 0, 30 and 60 degrees, both stretched to the height that
    // the plant has from here, with their roots on one point.
    float step = min(rise / .5236, 1.999);
    vec2 angles = (floor(step) + vec2(0., 1.)) * .5236;
    float top = tall * cos(rise) + farRadius * sin(rise);
    vec2 low = farRadius * sin(angles) * top / (tall * cos(angles) + farRadius * sin(angles));
    float down = max(low.x, low.y);
    float y = mix(-down, top, position.y);
    vec2 at = (y + low) / (top + low);
    vFarAt = vec4(position.x * .5 + .5, at, smoothstep(.43, .57, fract(step)));
    float cell = plantKind * 3. * PLANT_TURNS + plantVariant() * 3. + floor(step);
    vFarCell = vec4(cell, cell + 1., right.xz);
    vFarLamp = vec3(plantLook.y, max(0., y) / max(.3, cos(rise)), plantSize.w < .5 ? 1. : 0.);
    vec3 p = root + right * position.x * farRadius + up * y;
    p.xz += plantShift(saturate(y / top), 0.);
    return p;
}
`;
const farPicture = /* glsl */ `
uniform sampler2D plantAtlas, plantAtlasSide;
uniform vec2 plantGrid;
varying vec4 vFarAt;
varying vec4 vFarCell;
varying vec3 vFarLamp;
vec4 farCell(sampler2D sheet, vec2 at, float cell, float level) {
    if (at.y < 0. || at.y > 1.) return vec4(0.);
    cell = floor(cell + .5);
    vec2 corner = vec2(mod(cell, plantGrid.x), floor(cell / plantGrid.x));
    return textureLod(sheet, (corner + mix(vec2(PLANT_EDGE), vec2(1. - PLANT_EDGE), at)) / plantGrid, level);
}
float farLevel() {
    vec2 across = dFdx(vFarAt.xy) * PLANT_CELL, along = dFdy(vFarAt.xy) * PLANT_CELL;
    return clamp(.5 * log2(max(dot(across, across), dot(along, along)) + 1e-6), 0., 4.5);
}
vec4 farSample(sampler2D sheet, float level) {
    vec4 one = vFarAt.w < .999 ? farCell(sheet, vFarAt.xy, vFarCell.x, level) : vec4(0.);
    vec4 two = vFarAt.w > .001 ? farCell(sheet, vFarAt.xz, vFarCell.y, level) : vec4(0.);
    return mix(one, two, vFarAt.w);
}
`;
const skin = /* glsl */ `
uniform vec3 plantEvergreen, plantDeciduous, plantFlower, plantFresh;
uniform float plantLate, plantSummer, towerEvening;
uniform vec3 plantBalconyLight, plantGardenLight, plantSky;
varying vec4 vPlantSkin; // tone, turns, freshness, seed
vec3 plantColour(float leaf, float wood, float bloom, float bright) {
    float phase = saturate(vPlantSkin.w * 1.3 - .1);
    vec3 green = mix(plantEvergreen, plantFresh, .3 + vPlantSkin.z * .38 + .05 * vPlantSkin.x);
    // Not every tree turns on the same day.
    vec3 turning = mix(plantDeciduous, plantFresh, .55 * phase * plantLate);
    turning = mix(turning, plantEvergreen, .3 * plantSummer);
    vec3 own = mix(green, turning, vPlantSkin.y) * (1. + .06 * vPlantSkin.x);
    vec3 all = (own * leaf + vec3(.19, .155, .125) * wood + plantFlower * bloom) * bright;
    // The tone mapping drives bright greens toward neon.
    return mix(vec3(dot(all, vec3(.3, .6, .1))), all, .88);
}
// By day light comes into a crown from the whole sky and from leaf to leaf, far more than reaches one
// side of a wall. After dark garden spots at the foot of a tree and a faint wash from the balcony
// ceiling.
vec3 plantGlow(float lamp, float height, float garden, float up, float shade) {
    return plantSky * (.82 + .18 * up) + towerEvening * lamp * (garden > .5
        ? plantGardenLight * (.55 - .45 * up) * 3.4 / (1. + height * height * .1)
        : plantBalconyLight * (.34 + .3 * shade));
}
`;

export function createFoliage(app, data, { tier = 'high' } = {}) {
    const { leaf, cell, budget, detail, sharp } = tiers[tier];
    const { kinds, plants, creepers } = layOut(data, app);
    const palette = Object.fromEntries(['evergreen', 'deciduous', 'flower'].map((kind) =>
        [kind, seasons.map((season) => app.color(`--scene-${season}-${kind}`))]));

    const rows = app.units.floors.length + 1;
    const uniforms = {
        plantLeaves: { value: leafTexture(leaf) },
        plantFloors: { value: Array.from({ length: rows }, () => new T.Vector2(0, 1)) },
        plantSeason: { value: new T.Vector4(0, 1, 0, 0) },
        plantGrowth: { value: new T.Vector3(1, 1, 1) },
        plantKeep: { value: 1 },
        plantLate: { value: 0 }, // share of autumn
        plantSummer: { value: 1 },
        plantWind: { value: new T.Vector4(0, 0, 0, 0) },
        plantSun: { value: new T.Vector3(0, 1, 0) },
        plantEvergreen: { value: new T.Color() },
        plantDeciduous: { value: new T.Color() },
        plantFlower: { value: new T.Color() },
        plantFresh: { value: app.color('--scene-summer-deciduous') },
        plantBalconyLight: { value: app.color('--scene-balcony') },
        plantGardenLight: { value: app.color('--scene-garden') },
        plantSky: { value: new T.Color() },
        towerEvening: app.light.uniforms.towerEvening,
    };
    const made = new Map();
    const shape = (form) => made.get(form) ?? made.set(form, buildShape(form, detail)).get(form);
    const atlas = createAtlas(app, { kinds, shape, cell, uniforms, cover, spray: spray.replaceAll('PLANT_TEXELS', leaf.toFixed(1)) });
    Object.assign(uniforms, atlas.uniforms, { plantKinds: { value: atlas.bounds.map((pair) => new T.Vector2(...pair)) } });
    const fill = (text) => text.replaceAll('PLANT_FLOORS', rows).replaceAll('PLANT_KINDS', kinds.length).replaceAll('PLANT_TURNS', turns.length.toFixed(1))
        .replaceAll('PLANT_TEXELS', leaf.toFixed(1)).replaceAll('PLANT_CELL', cell.toFixed(1)).replaceAll('PLANT_EDGE', atlas.edge);

    // Colour pass
    // Soft leaf edges come from the coverage of the antialiasing samples. The blending keeps the
    // alpha of the canvas at 1, or the page behind it would show through along every leaf.
    // Dozens of leaves lie behind each other in a crown. `cut` first writes the depth of their
    // cut-out shapes only, then `shade` paints the one in front, which is most of the work.
    // The pictures are split the other way, for steady outlines: `body` is what they cover fully,
    // `edge` the rim around it, blended over whatever stands behind. Four samples know only five
    // steps of cover, and dark leaves on a white wall would twinkle with every step.
    const covers = { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.ZeroFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor };
    const passes = {
        cut: { alphaTest: 0.5, alphaToCoverage: true, colorWrite: false },
        shade: { depthFunc: T.EqualDepth, depthWrite: false },
        body: {},
        // Strictly nearer, so that the card spends no work where its own body stands.
        edge: { depthFunc: T.LessDepth, depthWrite: false, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor },
    };
    function paint(key, { vertex, begin, fragment, colour, normal, glow }, pass) {
        const material = new T.MeshLambertMaterial({ side: T.DoubleSide, ...covers, ...passes[pass] });
        material.name = key;
        app.extendMaterial(material, pass ? `${key} ${pass}` : key, (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = 'invariant gl_Position;\n' + shader.vertexShader
                .replace('#include <common>', fill('#include <common>\nuniform vec3 plantSun;\nvarying vec4 vPlantSkin;\n' + vertex))
                .replace('#include <beginnormal_vertex>', begin.normal)
                .replace('#include <begin_vertex>', begin.point + '\nvPlantSkin = vec4(plantLean.w, plantLook.x, plantLook.z, plantLean.z);')
                .replace('#include <project_vertex>', '#include <project_vertex>\n' + (begin.project ?? ''))
                // The shadow of a plant is cast by its picture. It must not cut its own crown in two.
                .replace('#include <shadowmap_vertex>', `#ifdef USE_SHADOWMAP\nworldPosition.xyz += plantSun * ${begin.reach};\n#endif\n#include <shadowmap_vertex>`);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', fill('#include <common>\n' + skin + fragment + 'float plantThin = 0.;\nvec3 plantSide;\n'))
                .replace('#include <map_fragment>', colour)
                .replace('#include <normal_fragment_begin>', normal + '\nvec3 nonPerturbedNormal = normal;')
                .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * ${glow};`)
                // One look at the shadow map a pixel. Leaves hide the hard edge, and many of them
                // lie behind each other.
                .replace('#include <shadowmap_pars_fragment>', T.ShaderChunk.shadowmap_pars_fragment.replaceAll('SHADOWMAP_TYPE_PCF', 'SHADOWMAP_TYPE_NONE'))
                // Crowns scatter light: it wraps round them, and leaves against the sun shine.
                .replace('#include <lights_lambert_pars_fragment>', T.ShaderChunk.lights_lambert_pars_fragment
                    .replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', /* glsl */ `
                        float facing = dot(geometryNormal, directLight.direction);
                        float against = saturate(-dot(geometryViewDir, directLight.direction));
                        float dotNL = saturate((facing + .35) / 1.35) + plantThin * (.08 + .8 * against * against * against) * saturate(.6 - facing * .5);`));
        });
        if (pass === 'cut')
            app.extendMaterial(material, 'plants cut only', (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\ngl_FragColor = vec4(0., 0., 0., diffuseColor.a);\nreturn;');
            });
        else app.sky.haze(material, 250, 6000); // as the city
        if (pass === 'shade')
            app.extendMaterial(material, 'plants shade only', (shader) => {
                shader.fragmentShader = shader.fragmentShader.replaceAll('if (diffuseColor.a < .5) discard;', '');
            });
        return material;
    }
    const whole = {
        vertex: nearVertex + 'varying vec2 vNearLamp;\n',
        begin: {
            normal: 'vec3 objectNormal = plantTurn(normal / plantScale());',
            point: 'vec3 transformed = plantPoint();\nvNearLamp = vec2(plantSize.w < .5 ? plantLook.y : -plantLook.y, position.y * plantTall());',
            reach: '(plantWide() * .16)',
        },
        fragment: spray + 'varying vec2 vNearLamp;\n',
        colour: /* glsl */ `
            float leaf = 0., wood = 1., bloom = 0., bright = plantGrain() * vPlantCard.w;
            if (vPlantLeaf > .5) {
                vec4 spray = plantSpray();
                // Sprays seen edge on would show as lines.
                vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
                float whole = max(max(spray.a, spray.g), max(spray.b, .01));
                diffuseColor.a = whole * smoothstep(.06, .26, abs(dot(facet, normalize(vViewPosition))));
                if (diffuseColor.a < .5) discard;
                leaf = smoothstep(.3, .8, spray.a / whole);
                bloom = saturate(spray.b / whole);
                bright = mix(mix(1., mix(.42, 1.34, spray.r), leaf), .72 + .36 * spray.r, bloom) * mix(.27, 1., vPlantCard.w);
                wood = (1. - leaf) * (1. - bloom);
                leaf *= 1. - bloom;
                plantThin = leaf * .75;
            }
            diffuseColor.rgb = plantColour(leaf, wood, bloom, bright);`,
        normal: 'vec3 normal = normalize(vNormal);',
        glow: 'plantGlow(abs(vNearLamp.x), vNearLamp.y, step(0., vNearLamp.x), (normal * mat3(viewMatrix)).y, vPlantCard.w)',
    };
    const full = { cut: paint('plants', whole, 'cut'), shade: paint('plants', whole, 'shade') };
    const picture = (pass) => paint('plants far', {
        vertex: farVertex,
        begin: {
            normal: 'vec3 objectNormal = vec3(0., 1., 0.);',
            point: 'vec3 transformed = plantBoard();',
            // The front of a crown is nearer than the quad through its middle.
            project: /* glsl */ `
                vec4 front = projectionMatrix * (mvPosition + vec4((mat3(viewMatrix) * farEye) * farRadius * .7 * position.y, 0.));
                if (front.w > .1) gl_Position.z = front.z / front.w * gl_Position.w;`,
            reach: 'farRadius',
        },
        fragment: farPicture,
        colour: /* glsl */ `
            float level = farLevel();
            vec4 part = farSample(plantAtlas, level);
            diffuseColor.a = smoothstep(.28, .72, part.a * (1. + level * .16));
            if (${pass === 'body' ? 'diffuseColor.a < .97' : 'diffuseColor.a < .03 || diffuseColor.a >= .97'}) discard;
            part /= max(part.a, .02);
            float bright = part.r * 1.5, leaf = max(0., 1. - part.g - part.b);
            plantThin = leaf * .75;
            diffuseColor.rgb = plantColour(leaf, part.g, part.b, bright);
            vec4 side = farSample(plantAtlasSide, level);
            vec3 turned = side.xyz / max(side.a, .02) * 2. - 1.;
            plantSide = normalize(vec3(vFarCell.z * turned.x - vFarCell.w * turned.z, turned.y, vFarCell.w * turned.x + vFarCell.z * turned.z) + vec3(0., 1e-3, 0.));`,
        normal: 'vec3 normal = normalize(mat3(viewMatrix) * plantSide);',
        glow: 'plantGlow(vFarLamp.x, vFarLamp.y, vFarLamp.z, plantSide.y, saturate(bright))',
    }, pass);

    // Shadow pass, the same silhouettes
    function shadow(key, vertex, point, fragment, alpha) {
        const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide });
        app.extendMaterial(depth, key, (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', fill('#include <common>\n#define PLANT_SHADOW\n' + vertex))
                .replace('#include <begin_vertex>', `vec3 transformed = ${point};`);
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', fill('#include <common>\n' + fragment))
                .replace('#include <map_fragment>', alpha);
        });
        return depth;
    }

    const group = new T.Group();
    group.name = 'Plants';
    const mark = new T.InstancedBufferAttribute(new Float32Array(plants.count), 1).setUsage(T.DynamicDrawUsage);
    const nearer = createDetail(app, { plants, kinds, shape, materials: full, mark, sharp, budget, uniforms });
    group.add(...nearer.group.children);
    const instanced = (geometry, list) => {
        for (const name of ['plantAt', 'plantSize', 'plantLean', 'plantBloom', 'plantLook']) geometry.setAttribute(name, new T.InstancedBufferAttribute(list[name], 4));
        geometry.instanceCount = list.count;
        return geometry;
    };
    const pictures = instanced(new T.InstancedBufferGeometry(), plants);
    pictures.deleteAttribute('plantBloom');
    pictures.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    pictures.setIndex([0, 1, 2, 2, 1, 3]);
    pictures.setAttribute('plantKind', new T.InstancedBufferAttribute(plants.kind, 1));
    pictures.setAttribute('plantNear', mark);
    const distant = new T.Mesh(pictures, picture('body'));
    distant.name = 'Plants far';
    distant.renderOrder = 1; // behind the full shapes
    const rims = new T.Mesh(pictures, picture('edge'));
    rims.name = 'Plants far edge';
    rims.renderOrder = 6; // over the sky, the last of the solids
    rims.frustumCulled = false;
    rims.receiveShadow = true;
    rims.userData.noPick = true;
    group.add(rims);
    distant.customDepthMaterial = shadow('plants far', farVertex, 'plantBoard()', farPicture, 'diffuseColor.a = farSample(plantAtlas, farLevel()).a;');
    const climbing = new T.Mesh(instanced(buildShape('climber', Math.min(1, detail)), creepers), full.shade);
    climbing.name = 'Plants climber';
    const climbingCut = new T.Mesh(climbing.geometry, full.cut);
    climbingCut.name = 'Plants climber cut';
    order(climbingCut, climbing);
    climbingCut.frustumCulled = false;
    climbingCut.userData.noPick = true;
    group.add(climbingCut);
    climbing.customDepthMaterial = shadow('plants', nearVertex, 'plantPoint()', spray, /* glsl */ `
        if (vPlantLeaf > .5) {
            vec4 spray = plantSpray();
            diffuseColor.a = max(max(spray.a, spray.g), spray.b);
        }`);
    for (const mesh of [distant, climbing]) {
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.userData.noPick = true;
        group.add(mesh);
    }

    const air = tints(hours.ambient);
    function sun() {
        const { position, target } = app.light.sun;
        uniforms.plantSun.value.subVectors(position, target.position).normalize();
        blend(uniforms.plantSky.value, air, app.light.current).multiplyScalar(byHour(hours.leaves, app.light.current));
    }
    app.on('light', sun);
    sun();

    // Before a picture: new views of the plants when season or growth have changed, and the
    // choice of those that are drawn in full.
    let baked = false;
    app.on('restore', () => { baked = false; });
    app.on('frame', () => {
        if (!group.visible || !group.parent) return;
        if (!baked) atlas.bake();
        baked = true;
        nearer.update();
    });

    // weights: how much of each season, together 1.
    function setSeason(weights) {
        uniforms.plantSeason.value.fromArray(weights);
        const mix = (out, list) => {
            out.setRGB(0, 0, 0);
            list.forEach((color, i) => {
                out.r += color.r * weights[i];
                out.g += color.g * weights[i];
                out.b += color.b * weights[i];
            });
        };
        mix(uniforms.plantEvergreen.value, palette.evergreen);
        mix(uniforms.plantDeciduous.value, palette.deciduous);
        mix(uniforms.plantFlower.value, palette.flower);
        uniforms.plantKeep.value = weights[0] + weights[1] + weights[2] * 0.88 + weights[3] * 0.25;
        uniforms.plantLate.value = weights[2];
        uniforms.plantSummer.value = weights[1];
        baked = false;
    }
    function setGrowth({ height, width, full }) {
        uniforms.plantGrowth.value.set(height, width, full);
        baked = false;
        nearer.touch();
    }
    // n: floor number, 0 for the garden.
    function setFloor(n, lift, shown) {
        const row = n > 0 ? app.units.indexOfFloor.get(n) + 1 : 0;
        uniforms.plantFloors.value[row]?.set(lift, shown ? 1 : 0);
        nearer.touch();
    }
    const ready = () => Promise.all([atlas.ready(), app.renderer.compileAsync(group, app.camera, app.scene)]);
    return { group, uniforms, ready, setSeason, setGrowth, setFloor, wind: uniforms.plantWind.value };
}
