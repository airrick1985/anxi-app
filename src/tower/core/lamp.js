import * as T from 'three';

const channels = 5; // red, green, blue, amount, glow
const off = [0, 0, 0, 0, 0];

// One lamp per unit and floor, kept in a tiny texture. All façade materials read it in their
// normal pass, so lighting the whole tower costs no extra meshes and no extra drawing.
export function createLamp(units, { draw, animate }) {
    const width = Math.max(1, units.list.length);
    const count = width * units.floors.length;
    const shown = new Float32Array(count * channels);
    const from = new Float32Array(count * channels);
    const target = new Float32Array(count * channels);
    // Left half: colour and amount. Right half: glow, in the alpha channel.
    const texture = new T.DataTexture(new Uint8Array(count * 8), width * 2, units.floors.length);
    texture.colorSpace = T.SRGBColorSpace;
    texture.needsUpdate = true;
    const uniforms = {
        towerLamps: { value: texture },
        towerLampLevel: { value: new T.Vector2(0.8, 0.55) }, // tint, glow
    };
    let stop = null;

    const index = (unitId, n) => (units.indexOfFloor.get(n) * width + units.indexOfUnit.get(unitId)) * channels;

    function write(t) {
        const { data } = texture.image;
        for (let i = 0; i < count; i++) {
            const at = i * channels;
            for (let k = 0; k < channels; k++) shown[at + k] = from[at + k] + (target[at + k] - from[at + k]) * t;
            const texel = (Math.floor(i / width) * width * 2 + (i % width)) * 4;
            for (let k = 0; k < 4; k++) data[texel + k] = shown[at + k] * 255;
            data[texel + width * 4 + 3] = shown[at + 4] * 127.5;
        }
        texture.needsUpdate = true;
    }
    function change(fade) {
        stop?.();
        stop = null;
        from.set(shown);
        // A lamp coming on or going out keeps one colour while it fades.
        for (let i = 0; i < from.length; i += channels) {
            if (!from[i + 3]) for (let k = 0; k < 3; k++) from[i + k] = target[i + k];
            else if (!target[i + 3]) for (let k = 0; k < 3; k++) target[i + k] = from[i + k];
        }
        if (!fade) {
            write(1);
            draw();
            return;
        }
        let t = 0;
        stop = animate((dt) => {
            t = Math.min(1, t + (dt * 1000) / fade);
            write(t * t * (3 - 2 * t));
            return t < 1;
        });
    }
    function put(unitId, n, value) {
        const at = index(unitId, n);
        target.set(value ?? off, at);
        if (value && value.length < channels) target[at + 4] = 1;
    }
    // value: [r, g, b, amount, glow = 1]. Colour 0–1 as in CSS, amount 0–1, glow 0–2 where 0
    // only paints the façade. null switches the lamp off. fade in milliseconds.
    function set(unitId, n, value, { fade = 0 } = {}) {
        if (!units.has(unitId, n)) return;
        put(unitId, n, value);
        change(fade);
    }
    // fn({ unitId, floor }) → value or null, asked once for every unit on every floor.
    function fill(fn, { fade = 0 } = {}) {
        target.fill(0);
        for (const { n, units: present = [] } of units.floors)
            for (const unitId of present) if (units.has(unitId, n)) put(unitId, n, fn({ unitId, floor: n }));
        change(fade);
    }
    const clear = (options) => fill(() => null, options);
    const get = (unitId, n) => [...target.subarray(index(unitId, n), index(unitId, n) + channels)];

    // tint and glow scale the effect on this material: full on glass, a hint on the rest.
    function patchMaterial(material, { tint = 1, glow = 1 } = {}) {
        units.patchMaterial(material, `lamp ${tint} ${glow}`, {
            uniforms,
            declare: '#define USE_TOWER_LAMP\nuniform sampler2D towerLamps; uniform vec2 towerLampLevel;\n',
            diffuse: /* glsl */ `
                vec4 towerLamp = vec4(0.);
                float towerGlow = 0.;
                if (towerUnit >= 0) {
                    towerLamp = texelFetch(towerLamps, ivec2(towerUnit, towerFloor), 0);
                    towerGlow = texelFetch(towerLamps, ivec2(towerUnit + ${width}, towerFloor), 0).a * 2.;
                }
                diffuseColor.rgb = mix(diffuseColor.rgb, towerLamp.rgb, towerLamp.a * towerLampLevel.x * ${tint.toFixed(3)});`,
            emissive: /* glsl */ `
                totalEmissiveRadiance *= 1. - towerLamp.a;
                totalEmissiveRadiance += towerLamp.rgb * towerLamp.a * towerGlow * towerLampLevel.y * ${glow.toFixed(3)};`,
        });
    }
    // Follows the hour: paint carries the colour by day, light by night.
    function setLevel(tint, glow) {
        uniforms.towerLampLevel.value.set(tint, glow);
    }
    return { set, fill, clear, get, patchMaterial, setLevel };
}
