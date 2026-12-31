import * as T from 'three';
import { createCityscape, plotTest } from './cityscape.js';
import { extendMaterial } from './materials.js';
import { color } from './theme.js';

// The city and hills around the site, or a plain disc while that data is missing.
const loaders = import.meta.glob('../taozhu/context.js');

// The building's own site fills its plot, down to a sunken garden, so the ground around it is
// left out there.
function cutPlot(material, outline) {
    extendMaterial(material, 'plot', (shader) => {
        shader.fragmentShader = `${plotTest(outline)}\n` + shader.fragmentShader.replace(
            '#include <clipping_planes_fragment>',
            /* glsl */ `#include <clipping_planes_fragment>
            if (inPlot((cameraPosition - vViewPosition * mat3(viewMatrix)).xz)) discard;`,
        );
    });
}

async function load(options) {
    const [loader] = Object.values(loaders);
    if (!loader) return null;
    try {
        const { loadContext } = await loader();
        return await loadContext(T, options);
    } catch (error) {
        // The building can be shown without its neighbours.
        console.error('Surroundings failed to load', error);
        return null;
    }
}

export async function createContext({ stage, sky, bus, units, meta, ready }) {
    const level = meta.ground ?? 0; // The street, seen from the finished first floor
    const ground = new T.Mesh(
        new T.CircleGeometry(4200, 96).rotateX(-Math.PI / 2),
        sky.haze(new T.MeshStandardMaterial({ color: color('--scene-ground'), roughness: 0.82 })),
    );
    ground.name = 'Ground';
    ground.position.y = level - 0.05;
    ground.receiveShadow = true;
    stage.scene.add(ground);

    const scape = createCityscape({ sky, units, meta });
    // 'plain' draws well-known buildings as ordinary blocks of the same height and footprint,
    // 'detailed' gives them their own shape. Set in meta.json; while developing also ?landmarks=detailed.
    const asked = import.meta.env.DEV && new URLSearchParams(location.search).get('landmarks');
    const landmarks = asked || meta.landmarks || 'plain';
    const city = await load({ materials: scape.materials, landmarks });
    const part = (name) => city?.group.getObjectByName(name);
    const surface = city ? ['Terrain', 'Ground cover', 'Ground shade', 'City trees'].map(part) : [];
    if (city) {
        city.group.position.y = level;
        // Nearest first: what the building and the blocks hide need not be painted.
        ['City', 'City trees', 'Terrain', 'Ground cover'].forEach((name, i) => (part(name).renderOrder = i + 1));
        part('Ground shade').renderOrder = -1; // First of what is see-through
        // The blocks still shade the site and the building.
        part('City').castShadow = true;
        part('City').customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
        scape.cast(part('City').geometry, level);
        // The survey of the balcony views knows parks by this colour.
        const { kind } = part('Ground cover').geometry.attributes;
        const { r, g, b } = color('--scene-park');
        const marks = new Uint8Array(kind.count * 4);
        for (let i = 0; i < kind.count; i++) if (kind.getX(i) === 0) marks.set([r * 255, g * 255, b * 255, 255], i * 4);
        part('Ground cover').geometry.setAttribute('color', new T.BufferAttribute(marks, 4, true));
        stage.scene.add(city.group);
        const { geometry, userData } = part('Ground shade');
        const follow = () => {
            scape.update(sky.moment.sun, sky.moment.cover);
            geometry.setDrawRange(0, scape.uniforms.cityBeam.value.w > 0 ? Infinity : userData.day); // lamps after dark only
        };
        bus.on('light', follow);
        bus.on('restore', scape.renew);
        follow();
        scape.drawShadows(stage.renderer);
        bus.on('frame', () => {
            if (city.group.visible) scape.drawShadows(stage.renderer);
        });
    }
    if (meta.siteOutline) cutPlot(ground.material, meta.siteOutline);
    let visible = true;
    const model = await ready;

    // The ground has no pit, so it makes way whenever a basement is shown.
    function update() {
        const dug = units.floors.some(({ n, kind }) => kind === 'basement' && model.floorState(n).visible);
        const shown = visible && !!city;
        if (city) city.group.visible = shown;
        for (const mesh of surface) mesh.visible = !dug;
        ground.visible = !shown && !dug;
        stage.credit = shown ? city.attribution : [];
        stage.refreshShadows();
    }
    bus.on('floor', ({ floor }) => {
        if (floor < 0) update();
    });
    update();
    // Anyone who walks or looks out of a window sees the city as it is.
    let stop = null;
    bus.on('orbit', (on) => {
        stop?.();
        stop = stage.animate((dt) => {
            const open = scape.uniforms.contextOpen;
            open.value = T.MathUtils.clamp(open.value + (on ? dt : -dt) * 2, 0, 1);
            return open.value !== Number(on);
        });
    });
    return {
        ground,
        group: city?.group ?? null,
        materials: city ? { city: scape.materials.city, terrain: scape.materials.terrain, cover: scape.materials.cover, trees: scape.materials.trees } : {},
        landmarkStyle: landmarks,
        // [{ id, kind, position: [x, y, z] of the foot, height }]
        landmarks: (city?.landmarks ?? []).map((mark) => ({
            ...mark,
            position: [mark.position[0], mark.position[1] + level, mark.position[2]],
        })),
        attribution: city?.attribution ?? [],
        heightAt: (x, z) => level + (city?.heightAt(x, z) ?? 0),
        setVisible(on) {
            visible = on;
            update();
        },
        get visible() { return visible && !!city; },
    };
}
