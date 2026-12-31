import * as T from 'three';
import { extendMaterial, finishes } from './materials.js';
import { noiseTexture } from './noise.js';
import { color, hours } from './theme.js';

// One function draws the sky, colours the haze and is mirrored in the glass, so that all
// three agree at any hour. The clouds are projected on a ceiling and have no seam.
const glsl = /* glsl */ `
uniform sampler2D skyNoise;
uniform vec3 skySun, skyFog, skyDayHigh, skyDayLow, skyDuskHigh, skyDuskLow, skyNightHigh, skyNightLow;
uniform vec3 skyPhase; // day, dusk, night
uniform vec3 skyRange; // metres at which the haze begins and is complete; how far dusk has turned to blue
uniform float skyCover, skyHaze;

// How much a level look in direction d faces the setting sun.
float skyWest(vec3 d) {
    float level = length(skySun.xz) * length(d.xz);
    float toward = level < 1e-4 ? 0. : max(0., dot(d.xz, skySun.xz) / level);
    return toward * toward * toward;
}
// The air over the city: the haze, and the lowest strip of the sky.
vec3 skyAir(vec3 d) {
    vec3 air = skyFog + vec3(.10, .015, -.10) * skyWest(d) * skyPhase.y;
    return mix(air, vec3(.62, .67, .72) * dot(skyPhase, vec3(1., .55, .05)), skyCover * .88);
}
vec3 skyClear(vec3 d) {
    float h = pow(smoothstep(-.06, .62, d.y), .62);
    vec3 day = mix(skyDayLow, skyDayHigh, h);
    vec3 dusk = mix(skyDuskLow, skyDuskHigh, smoothstep(-.02, .46, d.y));
    // Gold on the side of the sun, paler and cooler across from it
    dusk = mix(mix(dusk, skyDuskHigh, .16 * exp(-abs(d.y) * 7.) + .62 * skyRange.z * exp(-abs(d.y) * 2.)), dusk + vec3(.16, .02, -.07) * exp(-abs(d.y) * 6.), skyWest(d));
    vec3 night = mix(skyNightLow, skyNightHigh, h);
    vec3 clear = day * skyPhase.x + dusk * skyPhase.y + night * skyPhase.z;
    vec3 grey = mix(vec3(.62, .67, .72), vec3(.42, .47, .53), h) * dot(skyPhase, vec3(1., .55, .05));
    return mix(skyAir(d), mix(clear, grey, skyCover * .88), smoothstep(-.005, .055, d.y));
}
// What is left of a colour behind the air. ray: from the eye, in metres. deep stretches the way for
// what must show further, such as the hills. Counted from the site, so the building stays clear
// when it is seen from a distance.
float skyMist(vec3 ray, float deep) {
    float away = 1.4 * max(0., length(cameraPosition.xz) - 45.);
    vec2 range = mix(vec2(skyRange.x, skyRange.y * deep) + away, vec2(0., 420.), skyHaze);
    return clamp((length(ray) - range.x) / (range.y - range.x), 0., 1.);
}
vec3 skyVeil(vec3 rgb, vec3 ray, float deep) {
    return mix(rgb, skyAir(ray), skyMist(ray, deep));
}
vec3 skyRadiance(vec3 d, float blur) {
    vec3 sky = skyClear(d);
    if (d.y > .0) {
        vec2 uv = d.xz / (.23 + d.y) * .34 + vec2(.43, .33);
        float n = texture2D(skyNoise, uv, blur).b * .67
                + texture2D(skyNoise, uv * 3.13, blur).b * .23
                + texture2D(skyNoise, uv * 7.73, blur).b * .10;
        float veil = smoothstep(.62 - skyCover * .3, .87, n) * smoothstep(.015, .16, d.y);
        vec3 lit = vec3(1.) * skyPhase.x + vec3(1., .77, .56) * skyPhase.y + skyNightLow * 1.5 * skyPhase.z;
        sky = mix(sky, lit * (1. - skyCover * .4), veil * .5);
    }
    float sun = max(0., dot(d, skySun));
    float open = (1. - skyCover) * smoothstep(-.01, .036, skySun.y);
    return sky + open * vec3(1., .81, .51)
        * (.32 * pow(sun, 65.) + 1.2 * smoothstep(.99994, .99999, sun));
}
`;

// out = day, dusk and night colours mixed for the hour.
export function blend(out, [day, dusk, night], sun) {
    return out.setRGB(
        day.r * sun.day + dusk.r * sun.dusk + night.r * sun.night,
        day.g * sun.day + dusk.g * sun.dusk + night.g * sun.night,
        day.b * sun.day + dusk.b * sun.dusk + night.b * sun.night,
    );
}

// The three colours of a table entry, and a number of the hour.
export const tints = ({ day, dusk, night }) => [day, dusk, night].map(color);
// How far the dusk has turned from gold to blue: 0 while the sun is up, 1 when it is 4° down.
export const afterglow = ({ elevation }) => T.MathUtils.smoothstep(-elevation, -1.5, 4);
export const byHour = ({ day, dusk, night }, sun) => day * sun.day + dusk * sun.dusk + night * sun.night;

export function createSky(scene) {
    const uniforms = {
        skyNoise: { value: noiseTexture() },
        skySun: { value: new T.Vector3(0, 1, 0) },
        skyDayHigh: { value: color(hours.sky.day) },
        skyDayLow: { value: color(hours.horizon.day) },
        skyDuskHigh: { value: color(hours.sky.dusk) },
        skyDuskLow: { value: color(hours.horizon.dusk) },
        skyNightHigh: { value: color(hours.sky.night) },
        skyNightLow: { value: color(hours.horizon.night) },
        skyFog: { value: new T.Color() },
        skyPhase: { value: new T.Vector3(1, 0, 0) },
        skyRange: { value: new T.Vector3(220, 1850, 0) },
        skyCover: { value: 0 },
        skyHaze: { value: 0 },
    };
    const dome = new T.Mesh(
        new T.SphereGeometry(1, 40, 24),
        new T.ShaderMaterial({
            uniforms,
            side: T.BackSide,
            depthWrite: false,
            vertexShader: /* glsl */ `
                varying vec3 ray;
                void main() {
                    ray = position;
                    gl_Position = (projectionMatrix * viewMatrix * vec4(position, 0.)).xyww;
                }`,
            fragmentShader: /* glsl */ `
                varying vec3 ray;
                ${glsl}
                void main() {
                    gl_FragColor = vec4(skyRadiance(normalize(ray), 0.), 1.);
                    #include <colorspace_fragment>
                }`,
        }),
    );
    dome.name = 'Sky';
    dome.frustumCulled = false;
    dome.renderOrder = 5; // After the solids, only the pixels left open are drawn
    scene.add(dome);

    // Let distant surfaces dissolve into the air. The palette gives the sky as it should appear on
    // screen, so sky and haze both stay out of the tone mapping. There is one air for everything:
    // it begins and ends where the hour says.
    function haze(material) {
        material.fog = false;
        extendMaterial(material, 'haze', (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.fragmentShader =
                glsl +
                shader.fragmentShader.replace(
                    '#include <tonemapping_fragment>',
                    /* glsl */ `#include <tonemapping_fragment>
                    gl_FragColor.rgb = skyVeil(gl_FragColor.rgb, -vViewPosition * mat3(viewMatrix), 1.);`,
                );
        });
        return material;
    }
    // Mirror the sky in glazing, more of it the flatter one looks. Lit lamps show through.
    function reflect(material, amount = 1) {
        const [front, side] = finishes[material.name]?.mirror ?? [0.2, 1];
        extendMaterial(material, `reflect ${amount} ${front}`, (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.fragmentShader =
                glsl +
                shader.fragmentShader.replace(
                    '#include <opaque_fragment>',
                    /* glsl */ `
                    vec3 skyEye = normalize(vViewPosition);
                    vec3 skyBounce = reflect(-skyEye, normal) * mat3(viewMatrix);
                    float skyRim = pow(1. - saturate(dot(normal, skyEye)), 5.);
                    float skyMirror = ${amount.toFixed(2)} * mix(${front.toFixed(3)}, ${side.toFixed(3)}, skyRim);
                    // Below the horizon the glass sees the darker city, not the sky.
                    float skyOpen = .34 + .66 * smoothstep(-.25, .1, skyBounce.y);
                    #ifdef USE_TOWER_LAMP
                        skyMirror *= 1. - .75 * towerLamp.a;
                    #endif
                    outgoingLight = mix(outgoingLight, skyRadiance(skyBounce, 2.) * skyOpen, skyMirror);
                    #include <opaque_fragment>`,
                );
        });
        return material;
    }
    const airs = tints(hours.air);
    const dusks = [['skyDuskHigh', hours.sky], ['skyDuskLow', hours.horizon], [null, hours.air]]
        .map(([name, { dusk, after }]) => ({ into: name ? uniforms[name].value : airs[1], dusk: color(dusk), after: color(after) }));
    const moment = { sun: null, cover: 0 }; // as last drawn
    function update(sun, cover, mist) {
        uniforms.skySun.value.set(sun.east, sun.up, -sun.north);
        uniforms.skyPhase.value.set(sun.day, sun.dusk, sun.night);
        for (const { into, dusk, after } of dusks) into.lerpColors(dusk, after, afterglow(sun));
        blend(uniforms.skyFog.value, airs, sun);
        uniforms.skyRange.value.set(byHour(hours.hazeFrom, sun), byHour(hours.hazeTo, sun), afterglow(sun));
        moment.sun = sun;
        moment.cover = cover;
        uniforms.skyCover.value = cover;
        uniforms.skyHaze.value = mist;
    }
    return { dome, uniforms, glsl, haze, reflect, update, moment };
}
