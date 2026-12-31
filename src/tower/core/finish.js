import * as T from 'three';
import { finishes } from './materials.js';
import { blend, byHour, tints } from './sky.js';
import { color, hours } from './theme.js';

// The tower's surfaces, over what the model file says: their colours, and the light that two lamps
// cannot give. White edges keep the brightness of the open sky on the side away from the sun, the
// undersides of the slabs never sink to black, and after dark their rims glow.
const edge = 128; // Width of the picture of the distance to the rim
const deep = 2; // metres that it covers

// How far inside its outline a place on a floor lies, 0–1 for `deep` metres.
function rimMap({ list }) {
    const pad = 1;
    const all = list.flatMap(({ polygon }) => polygon);
    const [xs, zs] = [0, 1].map((k) => all.map((p) => p[k]));
    const frame = new T.Vector4(Math.min(...xs) - pad, Math.min(...zs) - pad);
    frame.z = 1 / (Math.max(...xs) + pad - frame.x);
    frame.w = 1 / (Math.max(...zs) + pad - frame.y);
    const sides = list.flatMap(({ polygon }) => polygon.map((a, i) => {
        const b = polygon[(i + 1) % polygon.length];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        return [a[0], a[1], dx, dz, 1 / (dx * dx + dz * dz || 1)];
    }));
    const data = new Uint8Array(edge * edge);
    for (let i = 0; i < data.length; i++) {
        const x = frame.x + ((i % edge) + 0.5) / edge / frame.z;
        const z = frame.y + (Math.floor(i / edge) + 0.5) / edge / frame.w;
        let best = deep * deep;
        for (const [ax, az, dx, dz, k] of sides) {
            const t = T.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) * k, 0, 1);
            best = Math.min(best, (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2);
        }
        data[i] = (Math.sqrt(best) / deep) * 255;
    }
    const map = new T.DataTexture(data, edge, edge, T.RedFormat);
    map.minFilter = map.magFilter = T.LinearFilter;
    map.unpackAlignment = 1;
    map.needsUpdate = true;
    return { map, frame };
}

export function finishTower(model, { units, bus, moment }) {
    const { map, frame } = rimMap(units);
    const uniforms = {
        finishRim: { value: map }, finishFrame: { value: frame },
        finishSky: { value: new T.Color() }, finishUnder: { value: new T.Color() },
        finishWash: { value: new T.Color() }, finishSide: { value: new T.Vector3() }, finishNight: { value: 0 },
    };
    for (const [name, { tone, roughness, opacity, open = 0, glow = 0 }] of Object.entries(finishes)) {
        const material = model.materials.get(name);
        if (!material) continue;
        if (tone) material.color.set(tone);
        if (roughness !== undefined) material.roughness = roughness;
        if (opacity !== undefined) {
            // Homes that are lit up for sale stay as solid as the model has them.
            const solid = material.opacity.toFixed(3);
            material.opacity = opacity;
            units.patchMaterial(material, 'finish glass', { diffuse: `
                #ifdef USE_TOWER_LAMP
                    diffuseColor.a = mix(diffuseColor.a, max(diffuseColor.a, ${solid}), towerLamp.a);
                #endif` });
        }
        // A lit room outshines what is mirrored in its window.
        if (name === 'facade_glass')
            units.patchMaterial(material, 'finish room', { emissive: 'diffuseColor.a = mix(diffuseColor.a, .92, towerOpen);' });
        if (glow)
            units.patchMaterial(material, `finish glow ${glow}`, {
                uniforms, declare: 'uniform float finishNight;\n',
                emissive: `totalEmissiveRadiance += diffuseColor.rgb * finishNight * ${glow.toFixed(3)};`,
            });
        if (!open) continue;
        units.patchMaterial(material, `finish ${open}`, {
            uniforms,
            declare: 'uniform sampler2D finishRim; uniform vec4 finishFrame; uniform vec3 finishSky, finishUnder, finishWash, finishSide;\n',
            emissive: /* glsl */ `
                float finishFace = dot(normal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz);
                float finishDown = smoothstep(.5, .9, -finishFace);
                // Only light colours reflect enough of the sky to count.
                float finishPale = smoothstep(.2, .6, dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)));
                // The sky is brighter on the side of the sun, so that a building in shade still has two sides.
                float finishToward = 1. + dot(normal, mat3(viewMatrix) * finishSide);
                totalEmissiveRadiance += diffuseColor.rgb * finishSky * (${open.toFixed(2)} * finishPale * finishToward * (1. - finishDown));
                if (finishDown > 0.) {
                    vec3 finishLow = finishUnder;
                    if (towerFloor >= 0 && towerUnit >= 0) {
                        float finishIn = textureLod(finishRim, (towerPlan - finishFrame.xy) * finishFrame.zw, 0.).r * ${deep.toFixed(1)};
                        finishLow += finishWash * smoothstep(1.5, .1, finishIn);
                    }
                    totalEmissiveRadiance += finishLow * finishDown;
                }`,
        });
    }
    const air = tints(hours.ambient);
    const under = tints(hours.under);
    const wash = color('#ffbd7d'); // 3000 K, as the eye takes it after a while
    function follow() {
        const { sun } = moment;
        blend(uniforms.finishSky.value, air, sun).multiplyScalar(byHour(hours.fill, sun));
        uniforms.finishSide.value.set(sun.east, 0, -sun.north).normalize().multiplyScalar(0.16);
        blend(uniforms.finishUnder.value, under, sun);
        uniforms.finishNight.value = sun.evening;
        uniforms.finishWash.value.copy(wash).multiplyScalar(0.3 * T.MathUtils.smoothstep(sun.evening, 0.3, 0.9));
    }
    bus.on('light', follow);
    follow();
}
