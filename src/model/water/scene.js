import * as T from 'three';
import { finishExterior, setSunlight } from './exterior-materials.js';
export { default as url } from './scene.glb?url';
export const targets = { 4: [15.22, 0.155], 6: [-22.17, -3.97], 7: [21.5, -0.38], 8: [4, 8] };
export const minHeight = 0.32;
export const portraitFit = [0.415, 0.665];
export const presets = [
    [78, 0, 157, 27, 21],
    [51, 34, 173, 23, 0],
    [246, 16, 155, 26, 0],
    [82, -3, 71, 36, 2],
    [124.5, 0, 11.75, 5.08, 2.26],
    [69, 28, 86, 46, 0],
    [66, 12, 7, 1.25, 0],
    [126, 2, 16.9, 2.45, 0],
    [212.68, 88, 227, 2.5, 0],
];
export function createScene(sc, sun, hemi) {
    sc.fog = new T.Fog(0xf1eeea, 145, 360);
    // Use the same sky for every view and the reflective finishes.
    const atmosphere = {
        uniforms: {
            clouds: { value: null },
            dusk: { value: 0 },
            twilight: { value: 1 },
            sunlight: { value: new T.Vector3() },
            warmth: { value: 0 },
        },
        glsl: /* glsl */ `
        uniform sampler2D clouds;
        uniform float dusk, warmth, twilight;
        uniform vec3 sunlight;

        float wisps(vec2 uv, float blur) {
            return texture2D(clouds, uv, blur).b * .63
                 + texture2D(clouds, uv * 2.67 + .73, blur).b * .26
                 + texture2D(clouds, uv * 6.7, blur).b * .11;
        }
        vec3 skyRadiance(vec3 d, float blur) {
            // Blend three projections so the wisps stay soft at every viewing angle.
            vec3 p = d * vec3(1.16, 2.18, 1.16);
            vec3 noise = vec3(wisps(p.zy, blur), wisps(p.xz, blur), wisps(p.xy, blur));
            float cloud = smoothstep(.565, .835, dot(noise, d*d));
            float altitude = smoothstep(-.24, .71, d.y);
            vec3 day = mix(vec3(.715,.869,.976), vec3(.086,.334,.725), altitude);
            day = mix(day, vec3(.99,.995,1.), cloud * .40);

            vec2 bearing = sunlight.xz / max(.01, length(sunlight.xz));
            float glow = pow(max(0., dot(d.xz, bearing)), 3.);
            float band = exp(-d.y*d.y*21.);
            float toward = max(0., dot(d, sunlight));
            day = mix(day, vec3(1.,.52,.25), warmth * band * (.22+.58*glow));
            day += vec3(1.,.81,.51) * smoothstep(0.,.035,sunlight.y) *
                   (.42*pow(toward,65.)+1.2*smoothstep(.99996,.99999,toward));

            vec3 night = mix(vec3(.016,.038,.085),vec3(.002,.005,.016),altitude);
            float afterglow = smoothstep(-.41, -.035, sunlight.y);
            night += (.11+.89*twilight) * band * (vec3(.05,.104,.23)
                   + vec3(.85,.415,.205) * (.12+glow) * band * band * afterglow);
            night += cloud * vec3(.043,.059,.088) * (.17+.83*twilight);
            return mix(day, night, dusk);
        }`,
    };
    const sky = new T.Mesh(
        new T.SphereGeometry(525, 40, 24),
        new T.ShaderMaterial({
            depthWrite: false,
            side: T.BackSide,
            uniforms: atmosphere.uniforms,
            vertexShader: `
            varying vec3 ray;
            void main() {
                ray = position;
                gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.);
            }`,
            fragmentShader: `
            varying vec3 ray;
            ${atmosphere.glsl}
            void main() {
                gl_FragColor = vec4(skyRadiance(normalize(ray), 0.), 1.);
                #include <colorspace_fragment>
            }`,
        })
    );
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    sc.add(sky);

    // Neutral matte ground receives the building's moving shadow. Fade into the
    // same sky at the far plane, leaving the site and surveyed roads in focus.
    const ground = new T.Mesh(
        new T.PlaneGeometry(2800, 2800),
        new T.MeshStandardMaterial({ roughness: 1, fog: false })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    ground.material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, atmosphere.uniforms);
        shader.fragmentShader =
            atmosphere.glsl +
            '\n' +
            shader.fragmentShader.replace(
                '#include <opaque_fragment>',
                /* glsl */ `
            vec3 offset = -vViewPosition * mat3(viewMatrix);
            vec2 groundXZ = cameraPosition.xz + offset.xz;
            float grain = texture2D(clouds, groundXZ * .13).b - .5;
            outgoingLight *= 1. + grain * .052;
            float mist = smoothstep(65., 450., length(groundXZ));
            outgoingLight = mix(outgoingLight, skyRadiance(normalize(offset), 3.), mist);
            #include <opaque_fragment>`
            );
    };
    sc.add(ground);

    const bearing = (122.68 * Math.PI) / 180;
    const plan = (x, y, z) =>
        new T.Vector3(
            x * Math.sin(bearing) - y * Math.cos(bearing),
            z,
            -x * Math.cos(bearing) - y * Math.sin(bearing)
        );
    const gardenLights = [
        [15.91, -1.985, 4, 4.5],
        [15.91, 2.295, 4, 4.5],
        [-23.39, -5.71, 2.1, 7],
        [-20.5, -1.8, 1.7, 4],
        [23.6, -2.17, 1.36, 4.6],
    ].map(([x, y, z, power]) => {
        const lamp = new T.PointLight(0xffc586, 0, 8, 2);
        lamp.position.copy(plan(x, y, z));
        sc.add(lamp);
        return { lamp, power };
    });
    const mirrorPlanes = {
        creek: new T.Plane(new T.Vector3(0, 1, 0), 2.8),
        pond: new T.Plane(new T.Vector3(0, 1, 0), -0.825),
        front: new T.Plane(plan(1, 0, 0), -15.18),
    };

    function build(gl) {
        // Ground lies in XY before the -90° rotation. Cut out the surveyed
        // watercourse so it can sit below street level, including under the bridge.
        if (gl.scene.userData.creekBank) {
            const field = new T.Shape(
                [
                    [-1400, -1400],
                    [-1400, 1400],
                    [1400, 1400],
                    [1400, -1400],
                ].map(([x, y]) => new T.Vector2(x, y))
            );
            field.holes.push(
                new T.Path(
                    gl.scene.userData.creekBank.map(([x, y]) => {
                        const v = plan(x, y, 0);
                        return new T.Vector2(v.x, -v.z);
                    })
                )
            );
            ground.geometry.dispose();
            ground.geometry = new T.ShapeGeometry(field);
        }
        sc.add(gl.scene);
        const exterior = finishExterior(gl.scene, { atmosphere });
        atmosphere.uniforms.clouds.value = exterior.noise;
        sc.traverse((o) => {
            if (o.isLight || o === exterior.mirrors.pond.mesh || o === exterior.mirrors.creek?.mesh)
                o.layers.enable(1);
        });

        return exterior;
    }
    function lightScene(exterior, light) {
        const { dusk, warmth, east, up, north } = light;
        const levels = setSunlight({ sun, hemi, exterior }, light);
        const skyParams = sky.material.uniforms;
        skyParams.sunlight.value.set(east, up, -north);
        skyParams.warmth.value = warmth;
        skyParams.dusk.value = dusk;
        skyParams.twilight.value = levels.sky;
        for (const { lamp, power } of gardenLights) lamp.intensity = power * dusk;
        sc.fog.color
            .set(0xedf4fd)
            .lerp(new T.Color(0xffd9b3), warmth * 0.63)
            .lerp(new T.Color(0x222934), dusk);
        ground.material.color.set(0xbcbab4).lerp(new T.Color(0x555e6b), dusk);
    }
    return { sky, ground, plan, mirrorPlanes, build, lightScene };
}
