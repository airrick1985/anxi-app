import * as T from 'three';
import finishes from '../../taozhu/interior/finishes.json';
import { frame } from './lightmap.js';
import { surfaces } from './kit.js';

// The two materials of the home. Colours, layout and the height of the cut are numbers in them, so
// that a change costs neither geometry nor another program.
const vector = (list, pack) => Array.from({ length: Math.ceil(list / pack) }, () => new T.Vector4());
export const schemes = finishes.schemes.map(({ id, name, colors }) => ({ id, name, swatches: [colors.floor, colors.joinery, colors.stone, colors.fabric] }));

export function createSurface(app, { maps, slots, tags }) {
    const { extendMaterial, light, sky } = app;
    const cuts = vector(slots, 4);
    const uniforms = {
        homePaint: { value: surfaces.map(() => new T.Vector4()) }, // colour, roughness
        homeShow: { value: new Float32Array(tags).fill(1) },
        homeCuts: { value: cuts },
        homePlan: { value: 0 }, // 1 is the drawing
        homeInk: { value: new T.Color('#384350') },
        homeOpen: { value: 0 }, // 1 without a ceiling
        homeFrame: { value: new T.Vector3(...frame) },
        homeTurn: { value: new T.Vector2(1, 0) },
        homeLight: { value: maps.light },
        homeNear: { value: maps.near },
        homeDay: { value: new T.Color() },
        homeCove: { value: new T.Color() },
        homeLamp: { value: new T.Color() },
        homeWindow: { value: new T.Color() },
        homeGlow: { value: 0 },
        homeNoise: sky.uniforms.skyNoise,
        homeSun: { value: 1 },
    };

    /* Shared by both materials and by the shadow */

    const vertexHead = /* glsl */ `
        attribute vec4 homeInfo; // surface, layout, kind, tone
        attribute vec2 homeBase; // start height, slot
        uniform float homeShow[${tags}];
        uniform vec4 homeCuts[${cuts.length}];
        uniform float homePlan;
        flat varying vec4 vHomeInfo;
        varying vec3 vHome;
        varying vec3 vHomeNormal;
        varying float vHomeCap;
        float homeCut(int slot) { return homeCuts[slot / 4][slot % 4]; }\n`;
    const vertexBody = /* glsl */ `
        #include <begin_vertex>
        vHomeInfo = homeInfo;
        vHomeNormal = normal;
        vHomeCap = 0.;
        int homeKind = int(homeInfo.z + .5);
        float homeTop = homeKind == 4 ? 1e3 : homeKind == 5 ? (homePlan > .5 ? 1e3 : 0.) : homeCut(int(homeBase.y + .5));
        if (homeBase.x >= homeTop - .001 || homeShow[int(homeInfo.y + .5)] < .004) transformed = vec3(0.);
        else if (transformed.y > homeTop) {
            transformed.y = homeTop;
        }
        vHomeCap = (homeKind == 1 || homeKind == 2) && transformed.y > .5 ? 1. : 0.;
        vHome = transformed;`;
    // A layout that comes or goes does so in a fine pattern of pixels.
    const fade = /* glsl */ `
        float homeHere = homeShow[int(vHomeInfo.y + .5)];
        if (homeHere < .996 && homeHere <= fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))))) discard;`;
    const fragmentHead = /* glsl */ `
        uniform float homeShow[${tags}];
        flat varying vec4 vHomeInfo;
        varying vec3 vHome;
        varying vec3 vHomeNormal;
        varying float vHomeCap;\n`;

    /* Solids */

    const solid = new T.MeshStandardMaterial({ name: 'home', color: '#fff' });
    extendMaterial(solid, 'home', (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = vertexHead + shader.vertexShader.replace('#include <begin_vertex>', vertexBody);
        let code = shader.fragmentShader;
        const after = (chunk, text) => { code = code.replace(`#include <${chunk}>`, `#include <${chunk}>\n${text}`); };
        after('color_fragment', /* glsl */ `
            ${fade}
            int homeSurface = int(vHomeInfo.x + .5);
            vec4 homePainted = homePaint[homeSurface];
            vec3 homeN = normalize(vHomeNormal);
            bool homeLevel = abs(homeN.y) > .7;
            vec2 homeOn = homeLevel ? vHome.xz : vec2(dot(vHome.xz, vec2(-homeN.z, homeN.x)), vHome.y);
            float homeTone = vHomeInfo.w / 127.5;
            float homeRough = homePainted.a;
            if (homeSurface == ${surfaces.indexOf('floor')}) {
                // Boards 180 mm wide, 2.4 m long, laid towards the glass.
                float row = floor(vHome.z / .18);
                float run = vHome.x / 2.4 + homeHash(vec2(row, 3.7));
                float board = homeHash(vec2(row, floor(run)));
                homeTone *= 1. + (board - .5) * .08;
                homeTone *= 1. + (texture2D(homeNoise, vec2(vHome.x * .35, vHome.z * 4.3) + board).b - .5) * .055;
                homeTone *= 1. - .3 * max(homeLine(vHome.z / .18, .0022 / .18), homeLine(run, .0022 / 2.4));
                homeRough += (board - .5) * .08;
            } else if (homeSurface == ${surfaces.indexOf('tile')}) {
                homeTone *= 1. + (texture2D(homeNoise, homeOn * .21).b - .5) * .05 + (homeHash(floor(homeOn / .9)) - .5) * .025;
                homeTone *= 1. - .16 * max(homeLine(homeOn.x / .9, .003 / .9), homeLine(homeOn.y / .9, .003 / .9));
            } else if (homeSurface == ${surfaces.indexOf('stone')}) {
                vec2 bed = vec2(homeOn.x * .16, homeOn.y * .9) + texture2D(homeNoise, homeOn * .13).rg * .07;
                homeTone *= 1. + (texture2D(homeNoise, bed).b - .5) * .09;
            } else if (homeSurface == ${surfaces.indexOf('joinery')}) {
                vec2 grain = homeLevel ? vHome.zx : homeOn;
                homeTone *= 1. + (texture2D(homeNoise, vec2(grain.x * 5.1, grain.y * .42)).b - .5) * .075;
            } else if (homeSurface == ${surfaces.indexOf('fabric')} || homeSurface == ${surfaces.indexOf('linen')}) {
                homeTone *= 1. + (texture2D(homeNoise, homeOn * 7.).b - .5) * .05;
            } else if (homeSurface == ${surfaces.indexOf('wall')} && !homeLevel) {
                // Skirting with a shadow line above
                homeTone *= 1. - .22 * homeStep(.009, abs(vHome.y - .085));
            }
            diffuseColor.rgb = homePainted.rgb * homeTone;`);
        after('roughnessmap_fragment', 'roughnessFactor = homeRough;');
        after('metalnessmap_fragment', `metalnessFactor = homeSurface == ${surfaces.indexOf('mirror')} ? 1. : homeSurface == ${surfaces.indexOf('metal')} ? .9 : homeSurface == ${surfaces.indexOf('frame')} ? .6 : 0.;`);
        after('emissivemap_fragment', `if (homeSurface == ${surfaces.indexOf('lamp')}) totalEmissiveRadiance += homePainted.rgb * homeGlow * (vHome.y > 2.7 ? 2.2 : 1.);`);
        // The rooms have light of their own instead of the sky of the scene. The shadow of the sun
        // is looked up closer to the wall than outside, where a hand's breadth does not show.
        code = code.replace('#include <lights_fragment_begin>', T.ShaderChunk.lights_fragment_begin
            .replace('directionalLightShadow.shadowBias,', 'directionalLightShadow.shadowBias * .12,')
            .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= homeSun;'));
        after('lights_fragment_maps', /* glsl */ `
            vec2 homeSpot = (vHome.xz + homeN.xz * .2 - homeFrame.xy) / homeFrame.z;
            vec4 homeL = texture2D(homeLight, homeSpot);
            vec4 homeS = texture2D(homeNear, (vHome.xz + homeN.xz * .03 - homeFrame.xy) / homeFrame.z);
            vec2 homeFrom = homeS.ba * 2. - 1.;
            float homeOff = homeS.g * 1.5;
            float homeUp = homeN.y;
            float homeAim = dot(homeN, normalize(vec3(homeFrom.x, .18, homeFrom.y) + 1e-4));
            homeL.rg = mix(homeL.rg, vec2(.72, .5), homeOpen * .55);
            // Daylight: from the side, the ceiling gets it from the floor.
            float homeSide = homeUp > .7 ? .92 : homeUp < -.7 ? .62 : .66 + .4 * homeAim * min(1., length(homeFrom) * 1.6);
            vec3 homeE = homeDay * (homeL.r * homeSide + homeL.g * .42 * (homeUp < -.7 ? 1.15 : .8));
            // Coves along the ceiling wash the upper part of the walls.
            float homeWash = homeUp < -.7 ? .5 + 1.15 * exp(-homeOff / .42) : homeUp > .7 ? .8 : mix(.72, 1.18, saturate(vHome.y / 2.7));
            homeE += homeCove * homeL.b * 1.25 * homeWash;
            float homePool = homeUp > .7 ? 1. : .55 + .45 * exp(-abs(vHome.y - .9) * 1.1);
            homeE += homeLamp * homeL.a * homePool;
            // Shade where things meet
            float homeTouch = 1.;
            if (homeUp > .7 && vHome.y < .05) homeTouch = (1. - .62 * homeS.r) * (1. - .16 * smoothstep(.15, 0., homeOff)) * (1. - .14 * exp(-homeOff / .5));
            else if (homeUp < -.7) homeTouch = vHome.y > 2.6 ? 1. - .22 * exp(-homeOff / .22) : .55;
            else homeTouch = 1. - .16 * smoothstep(.15, 0., vHome.y) - .12 * exp(-vHome.y / .5);
            homeE *= homeTouch;
            irradiance = vec3(0.);
            iblIrradiance = homeE;
            // What the smooth surfaces mirror: a plain room with bright windows on the side of the light.
            vec3 homeEye = normalize(vViewPosition) * mat3(viewMatrix);
            homeEye = vec3(homeEye.x * homeTurn.x - homeEye.z * homeTurn.y, homeEye.y, homeEye.x * homeTurn.y + homeEye.z * homeTurn.x);
            vec3 homeRay = reflect(-homeEye, homeN);
            float homeSee = smoothstep(-.1 - homeRough, .55 + homeRough, dot(normalize(homeRay.xz + 1e-4), homeFrom)) * smoothstep(.62 + homeRough * .5, .1, abs(homeRay.y));
            vec3 homeRoom = homeE * RECIPROCAL_PI * mix(.55, .95, smoothstep(-.6, .5, homeRay.y));
            radiance = mix(homeRoom, homeWindow * homeL.r, homeSee * (1. - homeRough * .45)) * homeTouch;
            if (homeSurface == ${surfaces.indexOf('mirror')}) radiance = homeE * RECIPROCAL_PI * mix(.62, 1.5, smoothstep(-.35, .3, homeRay.y));`);
        // The drawing: plain colours, cut walls dark, furniture muted.
        code = code.replace('#include <colorspace_fragment>', /* glsl */ `
            if (homePlan > 0.) {
                vec3 flatColor = diffuseColor.rgb;
                if (vHomeInfo.z < .5) flatColor = mix(vec3(dot(flatColor, vec3(.2126, .7152, .0722))), flatColor, .65);
                flatColor *= (homeLevel ? 1. : .78) * (vHome.y < .05 ? 1. - .34 * homeS.r : 1. + .05 * min(vHome.y, 1.));
                if (vHomeInfo.z > .5 && vHomeInfo.z < 2.5 || vHomeInfo.z > 4.5) flatColor = homeInk;
                gl_FragColor.rgb = mix(gl_FragColor.rgb, min(flatColor, 1.), homePlan);
            } 
            if (vHomeCap > .5 && homeUp > .7) gl_FragColor.rgb = homeInk;
            #include <colorspace_fragment>`);
        shader.fragmentShader = /* glsl */ `
            uniform vec4 homePaint[${surfaces.length}];
            uniform sampler2D homeLight, homeNear, homeNoise;
            uniform vec3 homeFrame, homeDay, homeCove, homeLamp, homeWindow, homeInk;
            uniform vec2 homeTurn;
            uniform float homePlan, homeGlow, homeSun, homeOpen;
            ${fragmentHead}
            float homeHash(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }
            float homeStep(float w, float d) { float a = max(fwidth(d), 1e-4); return (1. - smoothstep(w - a * .5, w + a * .5, d)) * min(1., 2. * w / a); }
            // A joint at every whole number of x, w wide. It fades when it gets finer than a pixel.
            float homeLine(float x, float w) {
                float a = max(fwidth(x), 1e-5);
                float d = abs(fract(x + .5) - .5);
                return (1. - smoothstep(w * .5, w * .5 + a, d)) * min(1., w / a + .12) * smoothstep(.5, .12, a);
            }
            ${code}`;
    });
    // The shadow follows the cut and the layout.
    const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
    extendMaterial(depth, 'home-depth', (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = vertexHead + shader.vertexShader
            .replace('#include <beginnormal_vertex>', '')
            .replace('#include <begin_vertex>', vertexBody.replace('vHomeNormal = normal;', 'vHomeNormal = vec3(0.);'));
    });

    /* Panes */

    const pane = new T.ShaderMaterial({
        name: 'home-glass',
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        forceSinglePass: true,
        uniforms: { ...uniforms, ...sky.uniforms },
        vertexShader: `${vertexHead}
            varying vec3 vWorld;
            void main() {
                ${vertexBody.replace('#include <begin_vertex>', 'vec3 transformed = position;')}
                vec4 world = modelMatrix * vec4(transformed, 1.);
                vWorld = world.xyz;
                vHomeNormal = mat3(modelMatrix) * normal;
                gl_Position = projectionMatrix * viewMatrix * world;
            }`,
        fragmentShader: `${sky.glsl}
            uniform vec3 homeCove;
            uniform float homePlan;
            varying vec3 vWorld;
            ${fragmentHead}
            void main() {
                ${fade}
                vec3 eye = normalize(cameraPosition - vWorld);
                vec3 n = normalize(vHomeNormal);
                // The normal looks into the room.
                bool within = dot(n, eye) > 0.;
                if (!within) n = -n;
                float rim = pow(1. - saturate(dot(n, eye)), 5.);
                float mirror = .04 + .5 * rim;
                vec3 bounce = reflect(-eye, n);
                vec3 seen = within ? homeCove * .16 : skyRadiance(bounce, 2.) * (.34 + .66 * smoothstep(-.25, .1, bounce.y));
                // A faint cool tint, and what the pane mirrors.
                vec3 tint = vec3(.63, .75, .78) * dot(skyPhase, vec3(1., .6, .12));
                float body = mix(.035, .3, homePlan);
                float alpha = 1. - (1. - mirror) * (1. - body);
                gl_FragColor = vec4(mix(tint, seen, mirror / max(alpha, .001) * (1. - homePlan)), alpha);
                #include <colorspace_fragment>
            }`,
    });

    /* Settings */

    const paints = new Map(finishes.schemes.map(({ id, colors }) => {
        const all = { ...finishes.shared, ...colors };
        return [id, surfaces.map((name) => {
            const { r, g, b } = new T.Color(all[name]);
            return new T.Vector4(r, g, b, finishes.surfaces[name][0]);
        })];
    }));
    const { homePaint } = uniforms;
    const start = surfaces.map(() => new T.Vector4());
    // Remembers the present colours as the start of a change.
    const hold = () => homePaint.value.forEach((paint, i) => start[i].copy(paint));
    const paint = (id, k = 1) => (paints.get(id) ?? paints.values().next().value).forEach((to, i) => homePaint.value[i].copy(start[i]).lerp(to, k));

    const white = new T.Color();
    const warm = new T.Color().setRGB(1, 0.72, 0.42); // 3000 K
    const amber = new T.Color().setRGB(1, 0.62, 0.32); // 2700 K
    // Takes the hour from the scene. open: without a ceiling the sky lights the rooms from above.
    // sky: the colour of the light from there.
    function relight(open, sky) {
        const { day, dusk, night, evening } = light.current;
        const sum = day * 2.0 + dusk * 1.6 + night * 0.09;
        uniforms.homeDay.value.copy(sky).lerp(white.set(1, 1, 1), 0.35 * day).multiplyScalar(sum * (1 - 0.2 * light.weather.cover));
        uniforms.homeWindow.value.copy(sky).multiplyScalar(day * 1.05 + dusk * 0.6 + night * 0.05);
        uniforms.homeCove.value.copy(warm).lerp(white.set(1, 0.93, 0.84), 0.45 * day + 0.42).multiplyScalar(day * 1.15 + dusk * 1.6 + night * 1.55);
        uniforms.homeLamp.value.copy(amber).lerp(white, 0.2).multiplyScalar(0.25 + 2.6 * evening);
        uniforms.homeGlow.value = 0.55 + 0.6 * evening;
        uniforms.homeSun.value = open ? 0.55 : 0.85;
        uniforms.homeOpen.value = open ? 1 : 0;
    }
    const setCut = (slot, height) => cuts[slot >> 2].setComponent(slot & 3, height);
    const cutOf = (slot) => cuts[slot >> 2].getComponent(slot & 3);
    function dispose() {
        solid.dispose();
        depth.dispose();
        pane.dispose();
    }
    return { solid, pane, depth, uniforms, paint, hold, relight, setCut, cutOf, dispose };
}
