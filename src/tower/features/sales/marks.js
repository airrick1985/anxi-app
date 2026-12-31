import * as T from 'three';
import { scaleOf } from './homes.js';

const shapes = { circle: 0, square: 1, diamond: 2 };
const speed = 1 / 0.26; // appear and disappear in 260 ms

// The symbol of its state on every lit home, so that the tower can be read without colours:
// one set of points, a single draw call. Each symbol slides along the façade to the side that
// faces the camera and hides behind the building like everything else.
export function createMarks(app, homes) {
    const { scene, stage, camera, renderer } = app;
    const count = homes.list.length;
    const position = new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage);
    const tone = new T.BufferAttribute(new Float32Array(count * 3), 3);
    const look = new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage); // shape, size, ring
    const goal = new Float32Array(count);
    const at = new T.Vector3();
    const delay = new Float32Array(count);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', position);
    geometry.setAttribute('tone', tone);
    geometry.setAttribute('look', look);
    const uniforms = {
        size: { value: 14 },
        storey: { value: Math.min(...homes.list.map(({ height }) => height)) },
        lens: { value: 1000 },
        back: { value: new T.Vector3(...app.rgba('--scene-label').slice(0, 3)) },
    };
    const material = new T.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
            attribute vec3 tone;
            attribute vec3 look;
            uniform float size, storey, lens;
            varying vec3 vTone;
            varying vec3 vLook;
            void main() {
                vec4 seen = modelViewMatrix * vec4(position, 1.);
                gl_Position = projectionMatrix * seen;
                // Never taller than the storey that it stands on.
                float full = min(size, storey * lens / max(.1, -seen.z) * .6);
                gl_PointSize = full * (look.z > .5 ? 2.1 : 1.6) * look.y;
                if (look.y < .01) gl_Position = vec4(2., 2., 2., 1.);
                vTone = tone;
                vLook = vec3(look.x, gl_PointSize, look.z);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 back;
            varying vec3 vTone;
            varying vec3 vLook;
            void main() {
                vec2 p = (gl_PointCoord - .5) * 2.;
                float scale = vLook.z > .5 ? 2.1 : 1.6;
                p *= scale; // 1 is the edge of the symbol
                vec2 q = abs(p);
                float d = vLook.x < .5 ? length(p) - 1.
                    : vLook.x < 1.5 ? max(q.x, q.y) - .88
                    : (q.x + q.y - 1.22) * .7071;
                float edge = 2. * scale / vLook.y;
                float ring = vLook.z > .5 ? .74 : .3;
                float outer = 1. - smoothstep(ring - edge, ring, d);
                vec3 paint = mix(vTone, back, smoothstep(-edge * .5, edge * .5, d));
                paint = mix(paint, vec3(1.), vLook.z * smoothstep(.3 - edge * .5, .3 + edge * .5, d));
                gl_FragColor = vec4(paint, outer);
            }`,
    });
    const points = new T.Points(geometry, material);
    points.name = 'Sales marks';
    points.frustumCulled = false;
    points.renderOrder = 20;
    points.visible = false;
    points.userData.noPick = true;
    scene.add(points);

    app.on('frame', () => {
        if (!points.visible) return;
        for (let i = 0; i < count; i++) {
            const home = homes.list[i];
            homes.front(home, camera.position, 2.2, at);
            position.setXYZ(i, at.x, home.bottom + home.height * 0.56 + homes.lift(home), at.z);
        }
        position.needsUpdate = true;
        uniforms.size.value = 14 * scaleOf(stage) * renderer.getPixelRatio();
        uniforms.lens.value = (stage.size.height * renderer.getPixelRatio()) / 2 / Math.tan((camera.fov * Math.PI) / 360);
    });

    let stop = null;
    function step(dt) {
        let moving = false;
        let any = false;
        for (let i = 0; i < count; i++) {
            const size = look.getY(i);
            if (delay[i] > 0) {
                delay[i] -= dt;
                moving = true;
            } else if (size !== goal[i]) {
                const next = goal[i] > size ? Math.min(goal[i], size + dt * speed) : Math.max(goal[i], size - dt * speed);
                look.setY(i, next);
                moving = true;
            }
            if (look.getY(i) > 0 || goal[i] > 0) any = true;
        }
        look.needsUpdate = true;
        points.visible = any;
        if (!moving) stop = null;
        return moving;
    }
    // ask(home) → { color: [r, g, b], shape, ring } or null. wait(home) → seconds before it shows.
    function update(ask, wait) {
        homes.list.forEach((home, i) => {
            const mark = homes.visible(home) ? ask(home) : null;
            goal[i] = mark ? 1 : 0;
            delay[i] = wait?.(home) ?? 0;
            if (!mark) return;
            const shape = shapes[mark.shape];
            // A new shape grows from nothing.
            if (look.getX(i) !== shape) look.setY(i, 0);
            look.setX(i, shape);
            look.setZ(i, mark.ring ? 1 : 0);
            tone.setXYZ(i, ...mark.color);
        });
        tone.needsUpdate = true;
        stop ??= app.animate(step);
    }
    return { update };
}
