import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { asset } from './files.js';
import { buildPlaceholder } from './placeholder.js';
import { color } from './theme.js';

export { asset, loadAllJson, loadJson } from './files.js';

async function loadRoot(meta, progress) {
    const address = meta.model && asset(meta.model);
    if (!address) return buildPlaceholder(meta);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    // A server that compresses the file names the smaller size, so the share comes from what has arrived.
    const { scene } = await loader.loadAsync(address, ({ loaded }) => progress(1 - Math.exp(-loaded / 2.6e6)));
    return scene;
}

export async function loadModel({ meta, stage, bus, units, lamp, light, sky, progress }) {
    const root = await loadRoot(meta, progress);
    root.updateMatrixWorld(true);
    const parts = new Map();
    const materials = new Map();
    const homes = new Map();
    const known = /^(Floor_\d\d|Podium|Core|Structure_\w+|Roof|Basement_B\d+|Site)$/;
    const partOf = (object) => {
        for (let o = object; o; o = o.parent) if (parts.has(o.name) && parts.get(o.name) === o) return o.name;
        return null;
    };
    root.traverse((object) => {
        // Pieces inside a part may carry its name with a suffix.
        if (known.test(object.name) && !partOf(object.parent)) {
            parts.set(object.name, object);
            homes.set(object.name, object.position.y);
        }
        if (!object.isMesh) return;
        for (const material of [object.material].flat()) {
            materials.set(material.name, material);
            // Glass seen from both sides would otherwise be drawn twice.
            material.forceSinglePass = true;
        }
    });
    // Out of sight until a feature opens the ground or looks through the façade.
    for (const [name, object] of parts) if (/^(Basement|Structure)_/.test(name)) object.visible = false;

    const roof = units.floors.find((f) => f.kind === 'roof')?.n;
    const nameOf = (n) => (n < 0 ? `Basement_B${-n}` : n === roof ? 'Roof' : `Floor_${String(n).padStart(2, '0')}`);
    const numbers = new Map(units.floors.map((f) => [nameOf(f.n), f.n]));

    // The windows that are lit after dark: 15 % at dusk, 35 % at night, always the same ones.
    const windows = {
        uniforms: { ...light.uniforms, towerWindow: { value: color('--scene-window') } },
        declare: `uniform vec3 towerWindow; uniform float towerEvening;
            float towerHash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }\n`,
        emissive: /* glsl */ `
            float towerRoom = towerHash(vec3(floor(towerPlan / 5.2), float(towerFloor)));
            float towerOpen = towerRoom > .85 ? min(1., towerEvening * 2.)
                : towerRoom > .65 ? max(0., towerEvening * 2. - 1.) : 0.;
            totalEmissiveRadiance += towerWindow * towerOpen * (.55 + .45 * towerHash(vec3(towerRoom)));`,
    };
    // Glass and water mirror the sky. Only the windows light up after dark, balustrades do not.
    const isGlass = (material) => /glass/i.test(material.name);
    const isWindow = (material) => /facade_glass/i.test(material.name);
    for (const material of materials.values()) if (isGlass(material) || /water/i.test(material.name)) sky.reflect(material);
    const lit = new Set();
    for (const [name, object] of parts) {
        const storey = name.startsWith('Floor_');
        object.traverse((mesh) => {
            if (!mesh.isMesh) return;
            mesh.castShadow = !(isGlass(mesh.material) && mesh.material.transparent);
            mesh.receiveShadow = true;
            if (!storey || lit.has(mesh.material)) return;
            lit.add(mesh.material);
            // The lamp of a home shines in its windows only. White slabs would carry its colour to the
            // storeys above and below.
            if (!isWindow(mesh.material)) return;
            units.patchMaterial(mesh.material, 'windows', windows);
            lamp.patchMaterial(mesh.material);
        });
    }
    stage.scene.add(root);

    const node = (name) => parts.get(name) ?? null;
    const floor = (n) => node(nameOf(n));
    const states = new Map(units.floors.map((f) => [f.n, { floor: f.n, lift: 0, visible: floor(f.n)?.visible ?? false }]));
    // Draw a floor `metres` above its place. Lamps, picking and lookups follow it. Whatever
    // else belongs to a floor, such as its plants, listens to the 'floor' event.
    function setLift(n, metres) {
        const state = states.get(n);
        if (!state || state.lift === metres) return;
        state.lift = metres;
        units.setLift(n, metres);
        const object = floor(n);
        if (object) {
            object.position.y = homes.get(object.name) + metres;
            object.updateMatrixWorld(true);
        }
        changed(state);
    }
    function setVisible(n, visible) {
        const state = states.get(n);
        if (!state || state.visible === visible) return;
        state.visible = visible;
        const object = floor(n);
        if (object) object.visible = visible;
        changed(state);
    }
    function changed(state) {
        bus.emit('floor', state);
        stage.refreshShadows();
    }
    return {
        root, parts, materials, node, floor, partOf, setLift, setVisible,
        // { floor, lift, visible }
        floorState: (n) => states.get(n),
        floorOf: (name) => numbers.get(name) ?? null,
    };
}
