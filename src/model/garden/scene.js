import * as T from 'three';
import { finishExterior, setSunlight } from './exterior-materials.js';
export { default as url } from './scene.glb?url';
import { createSky } from './sky.js';
export const targets = { 4: [-0.03, -13.7], 5: [1, 0], 6: [7.95, 20.6], 7: [-7.6, -18.45] };
export const minHeight = -4.48;
export const portraitFit = [0.64, 0.73];
export const presets = [
    [117, 0, 170, 26, 22],
    [107, 34, 183, 21, 0],
    [304, 12, 178, 26, 0],
    [142.25, 0, 152, 26, 8],
    [142.25, 0, 13.6, 3.43, 1.58],
    [93, 31, 90, 48, 0],
    [75, 30, 10.9, -3.25, 0],
    [57, 1, 15.8, 1.62, 0],
];
export function createScene(sc, sun, hemi) {
    const backdrop = createSky();
    // The 27 coplanar faces share this perimeter (plan X, Y, elevation in metres).
    // Keep the modelled ends of all three branches and the jog at the playground.
    const roadEdge = [
        [-6.95135, 29.99035, -1.41426],
        [-4.21632, 32.52971, -1.82758],
        [2.83035, 39.0714, -2.89244],
        [6.8059, 42.76206, -3.4932],
        [11.2428, 46.87863, -4.16355],
        [11.58095, 46.57626, -4.18006],
        [11.95513, 46.24166, -4.19833],
        [13.82759, 44.56733, -4.28975],
        [16.832, 46.58628, -4.70054],
        [18.44703, 47.65331, -4.92033],
        [22.37405, 50.28829, -5.45704],
        [22.7992, 50.57356, -5.51515],
        [24.86287, 51.95825, -5.79719],
        [25.26319, 52.22686, -5.8519],
        [25.52324, 52.40135, -5.88744],
        [25.54152, 52.37222, -5.88762],
    ];
    const roadOutside = [
        [-6.94176, 29.94878, -1.41288],
        [-8.05657, 28.91411, -1.24443],
        [-42.88369, 8.12738, 3.37052],
        [-43.9071, 9.8457, 3.37541],
        [-44.9197, 11.57047, 3.37886],
        [-10.46309, 32.13605, -1.18699],
        [8.31867, 49.56767, -4.02495],
        [-41.05702, 93.72098, -1.61427],
        [-35.77827, 99.67085, -2.47087],
        [14.5668, 54.6507, -4.92887],
        [85.90849, 102.4249, -14.67385],
        [89.50591, 95.20618, -14.62489],
        [29.45828, 54.99509, -6.42263],
    ];
    const lotSides = [
        // Meet the rear parking slab inside its edge, above the underside.
        [32.0923, 41.9693, -5.63],
        [32.6818, 41.9753, -5.63],
        [36.3053, 44.1851, -5.63],
        [40.4058, 45.1795, -5.63],
        [45.8097, 37.1572, -5.63],
        [46.9546, 36.8282, -5.63],
        [33.9, 26.4],
        [31.7, 24.6],
        [31.5, 24],
        [49.3, 0],
        [38.5, -1.4],
        [26.6, -2.5],
        [0, 0],
    ];
    const bearing = (52.25 * Math.PI) / 180;
    function grade(x, y) {
        const front = -0.064 * x;
        const fall = Math.max(0, y - 4) * 0.098;
        return T.MathUtils.clamp(front - fall, -5.64, 0.18);
    }
    // Cut the lot and road out of the surroundings together. Sharing the road
    // perimeter keeps the sloping asphalt flush with the terrain on both sides.
    const positions = [];
    const indices = [];
    const asphalt = [];
    function surface(perimeter, hole = [], isAsphalt = false) {
        const offset = positions.length / 3;
        const xy = ([x, y]) => new T.Vector2(x, y);
        const triangles = T.ShapeUtils.triangulateShape(perimeter.map(xy), hole.length ? [hole.map(xy)] : []);
        for (const [x, y, z] of [...perimeter, ...hole]) {
            positions.push(x - 15.65, y - 20.7, z === undefined ? grade(x, y) + 0.65 : z + 1);
            asphalt.push(Number(isAsphalt));
        }
        for (const [a, b, c] of triangles) indices.push(offset + a, offset + b, offset + c);
    }
    surface(
        [
            [-296, -296],
            [-296, 296],
            [296, 296],
            [296, -296],
        ],
        [roadEdge[0], ...roadOutside, roadEdge.at(-1), ...lotSides]
    );
    // Extend the outer edge beyond free-camera range without changing grades near the lot.
    surface(
        [
            [-900, -900],
            [-900, 900],
            [900, 900],
            [900, -900],
        ],
        [
            [-296, -296],
            [-296, 296],
            [296, 296],
            [296, -296],
        ]
    );
    surface([...roadEdge, ...roadOutside.slice().reverse()], [], true);
    // The GLB slab is inset from the paving and the road drops below it at
    // the low corner. Lap the terrain under the paving, keeping the asphalt fixed.
    const underPaving = roadEdge
        .slice(1)
        .reverse()
        .map(([x, y]) => [x, y - 0.5, -5.615]);
    surface([...roadEdge, lotSides[0], ...underPaving]);
    const skirt = new T.BufferGeometry();
    skirt.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    skirt.setAttribute('isAsphalt', new T.Float32BufferAttribute(asphalt, 1));
    skirt.setIndex(indices);
    skirt.computeVertexNormals();
    const ground = new T.Mesh(skirt, new T.MeshStandardMaterial({ roughness: 0.98, side: T.DoubleSide }));
    ground.rotation.order = 'YXZ';
    ground.rotation.x = -Math.PI / 2;
    ground.rotation.y = Math.PI / 2 - bearing;
    ground.receiveShadow = true;
    ground.material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, backdrop.uniforms);
        shader.vertexShader =
            'attribute float isAsphalt; varying float rearRoad; varying vec2 planXY;\n' +
            shader.vertexShader.replace(
                '#include <begin_vertex>',
                '#include <begin_vertex>\nrearRoad=isAsphalt; planXY=position.xy+vec2(15.65,20.70);'
            );
        shader.fragmentShader =
            backdrop.shader +
            'varying float rearRoad; varying vec2 planXY;\n' +
            shader.fragmentShader
                .replace(
                    '#include <color_fragment>',
                    `#include <color_fragment>
     vec2 p = planXY;
     float s = abs(p.y+5.6+clamp(min(.095*p.x,4.94-.092*p.x),0.,2.5));
     float t = abs(p.y-.70*(p.x-52.)+5.6)*.82;
     float street = mix(s,t,smoothstep(51.,53.,p.x));
     float n = fract(sin(dot(floor(p*32.), vec2(41.32,19.89)))*4873.);
     vec3 base = vec3(.54,.553,.563)*(.987+.026*n);
     vec3 asphalt = vec3(.165,.176,.206)+.035*n;
     vec3 pavement = vec3(.57,.54,.49)*(.94+.08*n);
     vec3 road = mix(asphalt,pavement,smoothstep(3.92,4.06,street));
     road += vec3(.26)*(1.-smoothstep(.02,.10,abs(street-3.8)));
     vec3 surroundings = mix(road,base,smoothstep(5.6,5.9,street));
     diffuseColor.rgb *= mix(surroundings,asphalt,rearRoad);
     `
                )
                .replace(
                    '#include <opaque_fragment>',
                    `// Keep the site and nearby streets solid. Fade distant ground into
                 // the same sky colour on both sides of the 360-degree seam.
                 float reach = length(planXY-vec2(15.65,20.70));
                 float mist = smoothstep(40.,173.,reach)*smoothstep(27.,152.,length(vViewPosition));
                 vec3 ray = normalize(-vViewPosition)*mat3(viewMatrix);
                 outgoingLight = mix(outgoingLight,skyRadiance(ray,0.),mist);
                 #include <opaque_fragment>`
                );
    };
    sc.add(ground);
    const plan = (x, y, z) =>
        new T.Vector3(
            x * Math.sin(bearing) - y * Math.cos(bearing),
            z,
            -x * Math.cos(bearing) - y * Math.sin(bearing)
        );
    const sky = backdrop.mesh;
    sc.add(sky);
    const gardenLights = [
        [-3.13, -15.78, 2.85, 1.5],
        [3.03, -15.78, 2.85, 1.5],
        [-8.3, -17.1, 1.25, 10],
        [6.7, -17.0, 1.35, 12],
        [10.55, 18.5, -2.4, 16],
        [1.2, 18.4, -1.7, 20],
        [14.6, -17.8, 0.85, 18],
    ].map(([x, y, z, power]) => {
        const lamp = new T.PointLight(0xffc586, 0, 8, 2);
        lamp.position.copy(plan(x, y, z));
        sc.add(lamp);
        return { lamp, power };
    });
    const mirrorPlanes = {
        front: new T.Plane(plan(0, -1, 0), -13.7),
    };

    function build(gl) {
        sc.add(gl.scene);
        const exterior = finishExterior(gl.scene, { sky: backdrop });

        return exterior;
    }
    function lightScene(exterior, light) {
        const { dusk } = light;
        setSunlight({ sun, hemi, exterior }, light);
        backdrop.update(light);
        ground.material.color.set(0xe0e1df).lerp(new T.Color(0x657490), dusk);
        for (const { lamp, power } of gardenLights) lamp.intensity = power * dusk;
    }
    return { sky, ground, plan, mirrorPlanes, build, lightScene };
}
