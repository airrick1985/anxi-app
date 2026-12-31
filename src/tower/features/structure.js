import * as T from 'three';
import { button, choice, h } from '../ui/dom.js';
import { createGhost, createOutlines, createQuake, createVeil, plain } from './space/ghost.js';
import { reducedMotion } from './space/motion.js';
import { sceneryOf } from './space/scenery.js';
import { createTags } from './space/tags.js';
import { windowOf } from './space/window.js';
import './structure.css';

const { cos, max, PI, sin } = Math;
const tau = 2 * PI;
const fov = 32;
// Figures from docs/local/taozhu-model/reference/FACTS.md, sections 1 and 5.
const mega = 31.55; // metres from the core to the mega columns
const systems = [
    { id: 'outrigger', node: 'Structure_Outrigger', title: '屋頂外伸桁架', fact: '連結核心筒與巨柱' },
    { id: 'core', node: 'Structure_Core', title: '鋼構核心筒', fact: '半徑 10.3 m・不旋轉' },
    { id: 'mega', node: 'Structure_MegaColumns', title: '巨柱 2 支', fact: '每層轉 4.5°・距核心 31.55 m' },
    { id: 'truss', node: 'Structure_Vierendeel', title: '空腹桁架', fact: '兩層一組・單數層無邊柱' },
    { id: 'force', title: '設計地震力 0.40 g', fact: '彈性設計' },
    { id: 'isolators', node: 'Structure_Isolators', title: '隔震器 48 組', fact: '最大直徑 2.845 m' },
    { id: 'piles', title: '基樁 68 支', fact: '直徑 2.5 m・深約 50 m' },
];
const period = 4.8; // seconds of the isolation demonstration
const order = { veil: -20, ground: -18, structure: -16, piles: -15, lines: -14, ghost: -12 };

// X-ray: the finishes become a faint film and the bearing structure shows. The state `xray` says
// whether it is on, `quake` runs the demonstration of the base isolation.
export default {
    id: 'structure',
    install(app) {
        const { camera, model, modes, scene, state, ui, units, view } = app;
        const { bounds, ground = 0 } = app.meta;
        const scenery = sceneryOf(app);
        const homes = units.floors.filter((floor) => floor.units?.length);
        const cellars = units.floors.filter(({ n }) => n < 0);
        const bottom = cellars[0].y; // finished floor of the lowest basement
        const raft = bottom - 2.7;
        const pit = bounds.radius - 0.5; // radius of the retaining wall outside the isolation gap
        state.define('xray', { initial: false });
        state.define('quake', { initial: false, url: false });

        let stage = null; // everything drawn for the X-ray, made on first use
        let amount = 0;
        let goal = 0;
        let running = false;
        let picked = null;
        let shake = 0;
        let clock = 0;
        const across = new T.Vector3();

        /* Controls */
        const demo = button('隔震示意', () => state.set('quake', !state.get('quake')), { icon: 'play', pressed: 'false' });
        const remark = h('span', { class: 'xray-remark' }, '位移已放大');
        const focus = choice([['all', '全部'], ['core', '核心筒'], ['mega', '巨柱'], ['truss', '桁架'], ['isolators', '隔震']], (id) => pickSystem(id === 'all' ? null : id), { label: '結構系統' });
        const bar = ui.bar({
            id: 'structure',
            label: '透視',
            content: [focus.el, demo, remark, button('', () => state.set('xray', false), { icon: 'close', title: '結束透視' })],
        });
        const key = ui.dock.add({
            id: 'structure',
            group: 'building',
            label: '透視',
            order: 2,
            onclick() {
                if (state.get('xray') && !bar.isOpen) bar.open();
                else state.set('xray', !state.get('xray'));
            },
        });

        /* Drawing */
        function build() {
            const shell = app.color('--scene-shell');
            const bone = app.color('--scene-core');
            const quake = createQuake([bottom - 1.1, bottom - 0.78]);
            // The ground moves as one, whatever its height.
            const earth = { ...quake, quakeAbove: quake.quakeBelow };
            const group = new T.Group();
            group.name = 'X-ray';

            const veil = createVeil({ color: app.color('--scene-label'), order: order.veil });
            const ghost = createGhost(app, quake, [...model.parts.keys()].filter((name) => /^(Floor_|Basement_|Core$|Roof$|Podium$)/.test(name)), { color: shell, order: order.ghost });
            const bones = new Map(systems.map(({ id, node }) => {
                const own = id === 'piles' ? { fade: [raft - 6, raft - 24], dim: 0 } : { floor: raft, dim: id === 'isolators' ? bottom - 1.46 : -1e4 };
                const material = plain(node ? quake : earth, { color: bone, alpha: 0.85, shade: 0.62, ...own });
                return [id, { id, material, meshes: [] }];
            }));
            for (const { id, node } of systems)
                model.node(node)?.traverse((mesh) => {
                    if (mesh.isMesh) bones.get(id).meshes.push({ mesh, material: mesh.material, order: mesh.renderOrder });
                });

            // 68 piles of 2.5 m under the raft. Their places on the rings are schematic.
            const piles = new T.InstancedMesh(new T.CylinderGeometry(1.25, 1.25, 50, 16, 1, true).translate(0, raft - 25, 0), bones.get('piles').material, 68);
            const matrix = new T.Matrix4();
            let k = 0;
            for (const [count, radius] of [[24, 33.6], [20, 27.2], [12, 20.9], [12, 10.3]])
                for (let i = 0; i < count; i++) {
                    const a = ((i + 0.5) / count) * tau;
                    piles.setMatrixAt(k++, matrix.makeTranslation(cos(a) * radius, 0, sin(a) * radius));
                }
            piles.frustumCulled = false;
            piles.renderOrder = order.piles;

            const plate = createGround(earth, { color: shell, inner: pit, outer: bounds.radius * 3.4, y: ground });
            plate.renderOrder = order.ground;
            const wall = new T.Mesh(new T.CylinderGeometry(pit, pit, ground - raft, 96, 1, true).translate(0, (ground + raft) / 2, 0), plain(earth, { color: shell, alpha: 0.1, side: T.BackSide, depthWrite: false }));
            wall.renderOrder = order.ground;

            const edges = outlines();
            const lines = createOutlines(quake, edges.building, { color: app.color('--white'), order: order.lines });
            const banks = createOutlines(earth, edges.ground, { color: shell, order: order.lines });
            group.add(veil, plate, wall, piles, lines, banks, ghost.group);
            group.visible = false;
            scene.add(group);
            return { group, veil, ghost, bones, plate, wall, lines, banks, quake };
        }

        // The edge of every storey where it meets the air, and rings for the round parts.
        function outlines() {
            const building = [];
            const outside = [];
            const point = new T.Vector3();
            function loop(out, points, y, keep = () => true) {
                const area = points.reduce((sum, [x, z], i) => sum + x * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * z, 0);
                points.forEach(([ax, az], i) => {
                    const [bx, bz] = points[(i + 1) % points.length];
                    if (!keep(ax, az, bx, bz)) return;
                    const long = Math.hypot(bx - ax, bz - az) || 1;
                    const turn = Math.sign(area) / long;
                    out.push([ax, y, az, bx, y, bz, (bz - az) * turn, (ax - bx) * turn]);
                });
            }
            const ring = (radius, count = 72) => Array.from({ length: count }, (_, i) => [cos((i / count) * tau) * radius, sin((i / count) * tau) * radius]);
            const core = 11.6;
            for (const { n, y, kind } of units.floors) {
                if (kind !== 'residential' && kind !== 'roof') continue;
                for (const { polygon } of units.list) {
                    const points = polygon.map((p) => {
                        units.toWorld(p, n, 0, point);
                        return [point.x, point.z];
                    });
                    loop(building, points, y, (ax, az, bx, bz) => Math.hypot(ax, az) > core || Math.hypot(bx, bz) > core);
                }
            }
            loop(building, ring(11.2), bounds.height);
            for (const { y } of cellars) loop(building, ring(bounds.radius * 0.93), y);
            for (const y of [ground, raft]) loop(outside, ring(pit, 96), y);
            return { building, ground: outside };
        }

        /* Chips beside the building */
        const tags = createTags(app, { side: 'right', thin: false, onpick: (id) => pickSystem(id === picked ? null : id), style: 'xray-tags' });
        const spots = (list) => Float32Array.from(list.flat());
        const ring = (radius, y) => spots(Array.from({ length: 32 }, (_, i) => [cos((i / 32) * tau) * radius, y, sin((i / 32) * tau) * radius]));
        const both = (x, z, n, above) => spots([[x, z], [-x, -z], [x, -z], [-x, z]].map((p) => units.toWorld(p, n, above).toArray()));
        const storey = (share) => homes[Math.round((homes.length - 1) * share)].n;
        const roof = units.floors.at(-1);
        const anchors = {
            outrigger: () => both(27, 6.2, roof.n, 2.6),
            core: () => ring(10.3, bounds.height * 0.72),
            mega: () => both(mega, 0, storey(0.5), 1.8),
            truss: () => both(21, 8.3, storey(0.2), 1.6),
            force: () => ring(pit, ground),
            isolators: () => ring(33.6, bottom - 0.9),
            piles: () => ring(33.6, raft - 7),
        };
        function showTags() {
            const low = ['force', 'isolators', 'piles'];
            tags.set(!state.get('xray') ? [] : systems.filter(({ id }) => !state.get('quake') || low.includes(id)).map(({ id, title, fact }) => ({
                id,
                content: [h('b', {}, title), id === picked ? h('em', {}, fact) : ''],
                points: anchors[id](),
            })));
            tags.mark(picked);
        }
        function pickSystem(id) {
            picked = id;
            focus.set(id ?? 'all');
            showTags();
            paint();
        }

        /* Motion */
        function paint() {
            if (!stage) return;
            const { bones, ghost, lines, banks, plate, wall, veil } = stage;
            const ease = amount * amount * (3 - 2 * amount);
            veil.material.uniforms.alpha.value = 0.86 * ease;
            ghost.film.uniforms.alpha.value = 0.9 + (0.14 - 0.9) * ease;
            lines.material.uniforms.alpha.value = ease * (picked ? 0.35 : 0.6);
            banks.material.uniforms.alpha.value = ease * 0.8;
            plate.material.uniforms.alpha.value = ease;
            wall.material.uniforms.alpha.value = 0.1 * ease;
            for (const { id, material } of bones.values()) material.uniforms.alpha.value = !picked || picked === id || picked === 'force' ? 0.85 : 0.2;
            app.draw();
        }
        function resizeLines({ width, height }) {
            const scale = app.renderer.getPixelRatio();
            for (const { material } of [stage.lines, stage.banks]) {
                material.uniforms.screen.value.set(width * scale, height * scale);
                material.uniforms.unit.value = scale * Math.min(12, max(4, width * 0.003125)) / 4;
            }
        }
        function swap(on) {
            if (stage.group.visible === on) return;
            stage.group.visible = on;
            stage.ghost.wear(on);
            for (const { material, meshes } of stage.bones.values())
                for (const { mesh, material: own, order: before } of meshes) {
                    mesh.material = on ? material : own;
                    mesh.renderOrder = on ? order.structure : before;
                }
            scenery.want('xray', on ? { hide: ['Site'], show: scenery.inner, dig: cellars.map(({ n }) => n), bare: true } : null);
        }
        function tick(dt) {
            amount += Math.sign(goal - amount) * Math.min(Math.abs(goal - amount), dt / 0.6);
            const wanted = state.get('quake') ? 1 : 0;
            shake += Math.sign(wanted - shake) * Math.min(Math.abs(wanted - shake), dt / 0.6);
            if (shake) clock = (clock + dt) % period;
            const t = (clock / period) * tau;
            // The ground runs through several shakes a loop, the tower follows with one slow, small sway.
            stage.quake.quakeBelow.value.copy(across).multiplyScalar(shake * (1.25 * sin(4 * t) + 0.55 * sin(7 * t + 0.6)));
            stage.quake.quakeAbove.value.copy(across).multiplyScalar(shake * 0.09 * sin(t));
            paint();
            if (amount !== goal || shake || wanted) return true;
            running = false;
            clock = 0;
            if (!goal) swap(false);
            return false;
        }
        function run() {
            if (running) return;
            running = true;
            app.animate(tick);
        }

        function frame(close) {
            const low = raft - (close ? 14 : 16);
            const high = close ? bounds.height * 0.3 : bounds.height;
            // On an upright screen the building moves over for the names beside it.
            const { width, height } = app.stage.size;
            const upright = width < height;
            ui.reserve('structure', upright ? { right: tags.room() } : null);
            const screen = windowOf(app, fov);
            const dist = (upright ? 1.05 : 1.17) * screen.dist(bounds.radius * (close || upright ? 2 : 2.4), high - low);
            Object.assign(view.limits, { low: -60, minY: -90, high: bounds.height + 10 });
            view.flyTo({ target: [0, (high + low) / 2, 0], el: close ? 7 : 9, dist, fov }, { duration: ready ? 1300 : 0 });
        }

        let ready = false;
        modes.define('structure', {
            enter() {
                scenery.finish();
                if (ready || !state.get('cam')) scenery.remember();
                stage ??= build();
                resizeLines(app.stage.size);
                swap(true);
                goal = 1;
                if (!ready || reducedMotion.matches) amount = 1;
                key.setActive(true);
                bar.open();
                state.set('xray', true);
                pickSystem(null);
                if (ready || !state.get('cam')) frame(false);
                run();
            },
            exit() {
                state.set('quake', false);
                state.set('xray', false);
                key.setActive(false);
                bar.close();
                ui.reserve('structure', null);
                picked = null;
                showTags();
                goal = 0;
                // The next mode finds the building as it was.
                const next = modes.current;
                if (next || reducedMotion.matches) {
                    amount = shake = 0;
                    swap(false);
                } else run();
                scenery.goBack(next && !['floors', 'measure'].includes(next) ? { duration: 0 } : {});
            },
            tap(hit, event) {
                let best = null;
                for (const { id, node } of systems) {
                    const found = node && model.node(node) && app.pick(event.clientX, event.clientY, model.node(node));
                    if (found && (!best || found.distance < best.distance)) best = { id, distance: found.distance };
                }
                pickSystem(best && best.id !== picked ? best.id : null);
            },
        });
        scenery.onFinish(() => {
            if (modes.current === 'structure' || !stage || !amount) return;
            amount = shake = 0;
            swap(false);
        });

        function follow(on) {
            if (!ready) return;
            if (on) modes.enter('structure');
            else modes.exit('structure');
        }
        state.watch('xray', follow, { now: false });
        state.watch('quake', (on) => {
            demo.setAttribute('aria-pressed', String(on));
            remark.hidden = !on;
            if (!ready) return;
            if (!on) return showTags();
            state.set('xray', true);
            // To and fro across the picture, whichever way the building is turned.
            across.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
            pickSystem(null);
            frame(true);
            run();
        });
        app.on('pixels', () => { if (stage) resizeLines(app.stage.size); });
        app.on('resize', (size) => {
            if (stage) resizeLines(size);
            if (ready && modes.current === 'structure') frame(state.get('quake'));
        });
        app.on('ready', () => {
            if (state.get('xray')) modes.enter('structure');
            ready = true;
        });
    },
};

// The street level as a drawn plane: a grid of 10 m that fades out, with the pit left open.
function createGround(quake, { color, inner, outer, y }) {
    const material = new T.ShaderMaterial({
        uniforms: { ...quake, color: { value: color }, alpha: { value: 1 }, outer: { value: outer } },
        vertexShader: /* glsl */ `
            uniform vec3 quakeBelow;
            varying vec2 vAt;
            void main() {
                vAt = position.xz;
                gl_Position = projectionMatrix * viewMatrix * vec4(position + quakeBelow, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 color;
            uniform float alpha, outer;
            varying vec2 vAt;
            void main() {
                vec2 cell = vAt / 10.;
                vec2 soft = fwidth(cell);
                vec2 near = abs(fract(cell - .5) - .5) / soft;
                // Lines closer than a few pixels blend into an even tone.
                float grid = (1. - min(min(near.x, near.y), 1.)) * (1. - smoothstep(.12, .5, max(soft.x, soft.y)));
                float fade = 1. - smoothstep(.45, 1., length(vAt) / outer);
                gl_FragColor = vec4(color, alpha * fade * (.1 + .32 * grid));
                #include <colorspace_fragment>
            }`,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
    });
    return new T.Mesh(new T.RingGeometry(inner, outer, 96, 1).rotateX(-PI / 2).translate(0, y, 0), material);
}
