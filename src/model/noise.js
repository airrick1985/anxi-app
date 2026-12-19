import * as THREE from 'three';

// Periodic multi-scale height field. R/G store signed slopes, B the height.
// A single 256² texture drives water, sky and fine surface variation.
export function noiseTexture() {
    const size = 256,
        values = new Float32Array(size * size);
    let seed = 873;
    const smooth = (t) => t * t * (3 - 2 * t);
    for (let freq = 4; freq <= 128; freq *= 2) {
        const grid = Float32Array.from({ length: freq * freq }, () => {
            seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
            return seed / 4294967296 - 0.5;
        });
        const get = (a, b) => grid[(b % freq) * freq + (a % freq)];
        for (let i = 0; i < values.length; i++) {
            const x = ((i % size) * freq) / size,
                y = (Math.floor(i / size) * freq) / size;
            const a = Math.floor(x),
                b = Math.floor(y),
                u = smooth(x - a),
                v = smooth(y - b);
            values[i] +=
                ((1 - v) * ((1 - u) * get(a, b) + u * get(a + 1, b)) +
                    v * ((1 - u) * get(a, b + 1) + u * get(a + 1, b + 1))) *
                Math.pow(4 / freq, 0.91);
        }
    }
    const bytes = new Uint8ClampedArray(values.length * 4);
    for (let i = 0; i < values.length; i++) {
        const row = i & ~255;
        bytes[i * 4] = 128 + 950 * (values[row + ((i + 1) & 255)] - values[row + ((i - 1) & 255)]);
        bytes[i * 4 + 1] = 128 + 950 * (values[(i + size) & 65535] - values[(i - size) & 65535]);
        bytes[i * 4 + 2] = 128 + 184 * values[i];
        bytes[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(new Uint8Array(bytes.buffer), size, size);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}
