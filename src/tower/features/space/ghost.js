import * as T from 'three';

// Plain colours without light, so that the drawing reads the same by day and by night.
// quake holds two shifts in metres: what stands on the bearings, and the ground under them.
const vertexHead = /* glsl */ `
    uniform vec3 quakeAbove, quakeBelow;
    uniform vec2 quakeSplit; // heights between which the bearings slide
    uniform float floorOf; // nothing is drawn lower than this
    varying vec3 vNormalW, vWorld;
    vec4 place(vec4 world) {
        world.y = max(world.y, floorOf);
        vWorld = world.xyz;
        world.xyz += mix(quakeBelow, quakeAbove, smoothstep(quakeSplit.x, quakeSplit.y, world.y));
        return world;
    }`;
const vertex = /* glsl */ `
    ${vertexHead}
    void main() {
        mat4 model = modelMatrix;
        #ifdef USE_INSTANCING
            model = model * instanceMatrix;
        #endif
        vNormalW = mat3(model) * normal;
        gl_Position = projectionMatrix * viewMatrix * place(model * vec4(position, 1.));
    }`;
const fragment = /* glsl */ `
    uniform vec3 color;
    uniform float alpha, shade, fadeFrom, fadeTo, dimBelow;
    varying vec3 vNormalW, vWorld;
    void main() {
        vec3 n = normalize(vNormalW);
        vec3 eye = normalize(cameraPosition - vWorld);
        // A soft key light from the upper left of the viewer gives the pieces their form.
        vec3 side = normalize(cross(vec3(0., 1., 0.), eye));
        float light = .5 + .5 * dot(n, normalize(eye - .7 * side + vec3(0., .9, 0.)));
        float fade = smoothstep(fadeTo, fadeFrom, vWorld.y);
        gl_FragColor = vec4(color * mix(1., light, shade), alpha * fade * (vWorld.y < dimBelow ? .34 : 1.));
        #include <colorspace_fragment>
    }`;

export function createQuake(split) {
    return {
        quakeAbove: { value: new T.Vector3() },
        quakeBelow: { value: new T.Vector3() },
        quakeSplit: { value: new T.Vector2(...split) },
    };
}

// shade: how much the form is modelled, 0 to 1. floor: lower parts are pressed flat to this
// height. fade: heights at which it is whole and gone. dim: fainter below this height.
export function plain(quake, { color, alpha = 1, shade = 0, floor = -1e4, fade = [-1e4, -2e4], dim = -1e4, ...options }) {
    return new T.ShaderMaterial({
        uniforms: {
            ...quake,
            color: { value: color },
            alpha: { value: alpha },
            shade: { value: shade },
            floorOf: { value: floor },
            fadeFrom: { value: fade[0] },
            fadeTo: { value: fade[1] },
            dimBelow: { value: dim },
        },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        ...options,
    });
}

// The finishes of the building as one thin tinted film. Equal storeys are drawn together, and a
// first pass that writes depth only keeps the film to a single layer however many walls lie
// behind each other. The meshes of the model keep their place for picking and only wear an
// invisible material meanwhile.
export function createGhost(app, quake, names, { color, order }) {
    const film = plain(quake, { color, alpha: 0.14, depthWrite: false, side: T.DoubleSide });
    const depth = plain(quake, { color, side: T.DoubleSide });
    depth.colorWrite = false;
    const nothing = new T.MeshBasicMaterial({ visible: false });
    const group = new T.Group();
    const covered = [];
    const twins = new Map();
    for (const name of names) {
        app.model.node(name)?.traverse((mesh) => {
            if (!mesh.isMesh) return;
            covered.push({ mesh, material: null });
            // Furniture, frames and railings would only blur the outline.
            if (/^trim$|balustrade|frame/i.test(mesh.material.name)) return;
            if (!twins.has(mesh.geometry)) twins.set(mesh.geometry, []);
            twins.get(mesh.geometry).push(mesh);
        });
    }
    for (const [geometry, meshes] of twins) {
        for (const [material, step] of [[depth, 0], [film, 1]]) {
            const twin = new T.InstancedMesh(geometry, material, meshes.length);
            meshes.forEach((mesh, i) => twin.setMatrixAt(i, mesh.matrixWorld));
            twin.frustumCulled = false;
            twin.renderOrder = order + step;
            group.add(twin);
        }
    }
    function wear(on) {
        for (const item of covered) {
            if (on && item.mesh.material !== nothing) item.material = item.mesh.material;
            if (item.material) item.mesh.material = on ? nothing : item.material;
        }
    }
    return { group, film, wear };
}

// Outlines of constant width on the screen: 2 px where they face the viewer, 1 px and faint on
// the far side. edges: [ax, ay, az, bx, by, bz, normal x, normal z] for each.
export function createOutlines(quake, edges, { color, order }) {
    const geometry = new T.InstancedBufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const data = new T.InstancedInterleavedBuffer(new Float32Array(edges.flat()), 8);
    geometry.setAttribute('from', new T.InterleavedBufferAttribute(data, 3, 0));
    geometry.setAttribute('to', new T.InterleavedBufferAttribute(data, 3, 3));
    geometry.setAttribute('outward', new T.InterleavedBufferAttribute(data, 2, 6));
    geometry.instanceCount = edges.length;
    const material = new T.ShaderMaterial({
        uniforms: { ...quake, color: { value: color }, alpha: { value: 1 }, floorOf: { value: -1e4 }, screen: { value: new T.Vector2(1, 1) }, unit: { value: 1 } },
        vertexShader: /* glsl */ `
            attribute vec3 from, to;
            attribute vec2 outward;
            uniform vec2 screen;
            uniform float unit;
            varying float vAlpha;
            ${vertexHead}
            void main() {
                vec4 a = place(vec4(from, 1.));
                vec4 b = place(vec4(to, 1.));
                float front = smoothstep(-.06, .06, dot(outward, normalize(cameraPosition.xz - mix(a.xz, b.xz, .5))));
                vAlpha = mix(.25, .9, front);
                a = projectionMatrix * viewMatrix * a;
                b = projectionMatrix * viewMatrix * b;
                vec2 way = normalize((b.xy / b.w - a.xy / a.w) * screen + vec2(1e-5, 0.));
                vec4 at = mix(a, b, position.x);
                float width = mix(1., 2., front) * unit;
                // Half a pixel longer at both ends closes the joints.
                vec2 off = vec2(-way.y, way.x) * position.y * width + way * (position.x * 2. - 1.) * .5;
                at.xy += off / screen * at.w;
                gl_Position = at;
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 color;
            uniform float alpha;
            varying float vAlpha;
            void main() {
                gl_FragColor = vec4(color, alpha * vAlpha);
                #include <colorspace_fragment>
            }`,
        transparent: true,
        depthWrite: false,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
}

// Darkens everything drawn so far, so that pale lines stand out against a bright sky.
export function createVeil({ color, order }) {
    const geometry = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const material = new T.ShaderMaterial({
        uniforms: { color: { value: color }, alpha: { value: 0 } },
        vertexShader: 'varying float vY; void main() { vY = position.y * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: /* glsl */ `
            uniform vec3 color;
            uniform float alpha;
            varying float vY;
            void main() {
                gl_FragColor = vec4(color, alpha * mix(1., .9, smoothstep(.2, 1., vY)));
                #include <colorspace_fragment>
            }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
}
