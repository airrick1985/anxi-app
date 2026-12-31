import * as T from 'three';
import { steps, stepOf } from './look.js';

const bands = /facade_glass|balustrade/; // What carries the colour: the glass and the balcony edge
const { clamp } = T.MathUtils;

// The colours of the map, laid over the façade inside its own materials: frames, trees and
// whatever stands in front keep covering it, and it costs nothing to draw. The colour is written
// after tone mapping, so it is the one in the legend at any place of the picture. This is no
// light: the lamps of the sales status are switched off meanwhile.
export function createPaint(app) {
    const { animate, color, context, extendMaterial, model, units } = app;
    const width = units.list.length;
    const count = width * units.floors.length;
    const goal = new Float32Array(count * 4);
    const from = new Float32Array(count * 4);
    const shown = new Float32Array(count * 4);
    const texture = new T.DataTexture(new Uint8Array(count * 4), width, units.floors.length);
    texture.needsUpdate = true;
    const plain = (name) => new T.Vector3().fromArray(color(name).convertLinearToSRGB().toArray());
    const tones = steps.map((step) => plain(`--scene-hours-${step}`));
    const uniforms = {
        sunHours: { value: texture },
        sunMissing: { value: plain('--scene-missing') },
        sunContext: { value: plain('--scene-context') },
        sunMap: { value: 0 },
        sunPixel: { value: 1 },
    };
    const last = '#include <dithering_fragment>';
    function add(material, key, declare, code) {
        extendMaterial(material, key, (shader) => {
            Object.assign(shader.uniforms, uniforms);
            shader.fragmentShader = declare + shader.fragmentShader.replace(last, `${last}\n${code}`);
        });
    }
    const glazing = [...model.materials.values()].filter(({ name }) => bands.test(name));
    for (const material of glazing) {
        // Tells the shader which home it is in.
        units.patchMaterial(material, 'sun', {});
        add(material, 'sun map', 'uniform sampler2D sunHours; uniform vec3 sunMissing; uniform float sunMap, sunPixel;\n', /* glsl */ `
            if (sunMap > 0. && towerUnit >= 0) {
                vec4 sunTone = texelFetch(sunHours, ivec2(towerUnit, towerFloor), 0);
                // Six pixels from stripe to stripe, square to them.
                float stripe = step(.66, fract((gl_FragCoord.x + gl_FragCoord.y) / (8.485 * sunPixel)));
                sunTone.rgb = mix(mix(sunMissing, vec3(1.), stripe), sunTone.rgb, step(.5, sunTone.a));
                gl_FragColor = mix(gl_FragColor, vec4(sunTone.rgb, 1.), sunMap);
            }`);
    }
    for (const material of Object.values(context.materials))
        add(material, 'sun context', 'uniform vec3 sunContext; uniform float sunMap;\n', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, sunContext, .65 * sunMap);');
    const depth = glazing.map(({ depthWrite }) => depthWrite);

    // Also when a slow machine draws movement smaller, or the stripes would change their width.
    for (const event of ['resize', 'pixels']) app.on(event, () => { uniforms.sunPixel.value = app.renderer.getPixelRatio(); });
    uniforms.sunPixel.value = app.renderer.getPixelRatio();

    let stopTone = null;
    let stopFade = null;
    function write(t) {
        const { data } = texture.image;
        for (let i = 0; i < shown.length; i++) {
            shown[i] = from[i] + (goal[i] - from[i]) * t;
            data[i] = shown[i] * 255;
        }
        texture.needsUpdate = true;
    }
    // hoursOf({ unitId, floor }) → hours, or nothing where they are not known.
    function set(hoursOf, fade = 260) {
        goal.fill(0);
        units.floors.forEach(({ n, units: present = [] }, row) => {
            for (const unitId of present) {
                const hours = hoursOf({ unitId, floor: n });
                if (!Number.isFinite(hours)) continue;
                const at = (row * width + units.indexOfUnit.get(unitId)) * 4;
                tones[stepOf(hours)].toArray(goal, at);
                goal[at + 3] = 1;
            }
        });
        from.set(shown);
        stopTone?.();
        let t = fade && uniforms.sunMap.value ? 0 : 1;
        write(t);
        stopTone = animate((dt) => {
            t = Math.min(1, t + (dt * 1000) / fade);
            write(t);
            return t < 1;
        });
    }
    function show(on, fade = 600) {
        stopFade?.();
        // Glass normally leaves no depth. As solid colour it has to hide what is behind it.
        const apply = (value) => {
            uniforms.sunMap.value = value;
            glazing.forEach((material, i) => { material.depthWrite = value > 0 || depth[i]; });
        };
        stopFade = animate((dt) => {
            const { value } = uniforms.sunMap;
            apply(fade ? clamp(value + ((on ? dt : -dt) * 1000) / fade, 0, 1) : Number(on));
            return uniforms.sunMap.value !== Number(on);
        });
    }
    return { set, show };
}
