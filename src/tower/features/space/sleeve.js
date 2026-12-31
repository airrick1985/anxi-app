import * as T from 'three';

// The core is one piece from the ground to the roof. While floors are pulled apart or lifted off
// it wears copies of its materials that stretch it along with the floors and cut it off at a
// height. The materials of the model stay untouched.
export function createSleeve(app) {
    const { extendMaterial, model, sky, units } = app;
    const node = model.node('Core');
    const floors = units.floors.filter(({ n }) => n > 0);
    const uniforms = {
        sleeveLevels: { value: new Float32Array(floors.map(({ y }) => y)) },
        sleeveLifts: { value: new Float32Array(floors.length) },
        sleeveCut: { value: 1e4 },
    };
    const reshape = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader =
            `uniform float sleeveLevels[${floors.length}];\nuniform float sleeveLifts[${floors.length}];\nuniform float sleeveCut;\n` +
            shader.vertexShader.replace(
                '#include <begin_vertex>',
                /* glsl */ `#include <begin_vertex>
                transformed.y = min(transformed.y, sleeveCut);
                float sleeveLift = 0.;
                for (int i = 1; i < ${floors.length}; i++)
                    sleeveLift += (sleeveLifts[i] - sleeveLifts[i - 1]) * clamp((transformed.y - sleeveLevels[i - 1]) / (sleeveLevels[i] - sleeveLevels[i - 1]), 0., 1.);
                transformed.y += sleeveLift;`,
            );
    };
    const shadow = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
    extendMaterial(shadow, 'space sleeve', reshape);
    const copies = new Map();
    const meshes = [];
    node?.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const { material } = mesh;
        if (!copies.has(material)) {
            const copy = material.clone();
            if (/glass/i.test(material.name)) sky.reflect(copy);
            extendMaterial(copy, 'space sleeve', reshape);
            copies.set(material, copy);
        }
        meshes.push({ mesh, own: material, copy: copies.get(material), shadow: mesh.customDepthMaterial });
    });
    // Compile ahead, so that the first floor lifts off without a pause.
    app.on('ready', () => {
        const rehearsal = new T.Group();
        for (const { mesh, copy } of meshes) {
            const twin = new T.Mesh(mesh.geometry, copy);
            twin.receiveShadow = mesh.receiveShadow;
            rehearsal.add(twin);
        }
        app.renderer.compileAsync(rehearsal, app.camera, app.scene);
    });

    let worn = false;
    function wear(on) {
        if (on === worn) return;
        worn = on;
        for (const { mesh, own, copy, shadow: before } of meshes) {
            mesh.material = on ? copy : own;
            mesh.customDepthMaterial = on ? shadow : before;
            // Stretched parts reach outside the bounds of the geometry.
            mesh.frustumCulled = !on;
        }
        app.refreshShadows();
    }
    // lifts: metres per floor from the ground up. cut: height in the unlifted building.
    function shape(liftOf, cut) {
        floors.forEach((floor, i) => { uniforms.sleeveLifts.value[i] = liftOf(floor.n); });
        uniforms.sleeveCut.value = cut;
        app.refreshShadows();
    }
    return { wear, shape };
}
