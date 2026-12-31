// What the tower is made of, over what the model file says. tone and roughness as in the art
// direction; mirror is the share of sky in glass, looked at squarely and along it; open is how much
// of the sky's light reaches a surface in shade, glow the light from within after dark.
export const finishes = {
    stone_white: { tone: '#f3efe6', roughness: 0.58, open: 1 },
    trim: { open: 0.45 },
    facade_glass: { tone: '#3d5566', roughness: 0.16, opacity: 0.62, mirror: [0.08, 0.65] },
    balustrade_glass: { tone: '#a9bfcc', roughness: 0.16, opacity: 0.2, mirror: [0.05, 0.65] },
    core_glass: { roughness: 0.16, mirror: [0.16, 0.65], glow: 0.14 },
    pv_glass: { mirror: [0.03, 0.3] },
};

const hooks = new WeakMap();

// Several features may add to the same material, so onBeforeCompile is shared by name.
// hook(shader) edits shader.uniforms, shader.vertexShader and shader.fragmentShader. Use one
// key per distinct piece of code: materials with equal keys and settings share a program.
export function extendMaterial(material, key, hook) {
    let list = hooks.get(material);
    if (!list) {
        list = new Map();
        hooks.set(material, list);
        material.onBeforeCompile = (shader) => {
            for (const extend of list.values()) extend(shader);
        };
        material.customProgramCacheKey = () => [...list.keys()].join('|');
    }
    list.set(key, hook);
    material.needsUpdate = true;
}

export function restoreMaterial(material, key) {
    if (hooks.get(material)?.delete(key)) material.needsUpdate = true;
}
