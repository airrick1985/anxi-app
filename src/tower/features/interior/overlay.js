import * as T from 'three';
import { button, choice, h } from '../../ui/dom.js';
import { home, variants } from './plan.js';
import { schemes } from './surface.js';
import '../interior.css';

const svg = (tag, attributes = {}, ...children) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    el.append(...children);
    return el;
};
const ways = { x: [1, 0], z: [0, 1], '-x': [-1, 0], '-z': [0, -1] };
const line = (points, close) => points.map(([x, z], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${z.toFixed(2)}`).join('') + (close ? 'Z' : '');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Everything of the interior that is not three-dimensional: keys, names, measures, the small plan.
export function createOverlay(app, { leave, visit, walkTo, press, nudge }) {
    const { state, ui, units, stage } = app;
    const { size } = stage;
    const { host } = ui;
    let closing = false;
    let view = null;

    /* Keys */

    const label = h('b', {});
    const storeys = (unitId) => units.floors.filter(({ n }) => units.has(unitId, n)).map(({ n }) => n);
    let place = null;
    const climb = (by) => () => {
        const list = storeys(place.unitId);
        const next = list[list.indexOf(place.floor) + by];
        if (next !== undefined) state.set('indoors', `${next}${place.unitId}`);
    };
    const up = button('', climb(1), { icon: 'up', title: '上一層' });
    const down = button('', climb(-1), { icon: 'down', title: '下一層' });
    const views = choice([['plan', '平面'], ['doll', '鳥瞰'], ['walk', '漫遊']], (id) => state.set('interior', id), { label: '檢視' });
    const top = h('div', { class: 'overlay interior-top', hidden: true },
        button('返回', leave, { icon: 'left', class: 'dark interior-back' }),
        h('div', { class: 'dark interior-home', role: 'group', 'aria-label': '樓層' }, down, label, up),
        h('div', { class: 'dark interior-views' }, views.el));

    const plans = choice(variants.map(({ id, name }) => [id, name]), (id) => state.set('layout', id), { label: '格局' });
    const paints = choice(schemes.map(({ id, name }) => [id, name]), (id) => state.set('finish', id), { label: '建材' });
    schemes.forEach(({ swatches }, i) => paints.keys[i].prepend(h('i', { class: 'interior-swatch', style: `--a:${swatches[0]};--b:${swatches[1]};--c:${swatches[3]}` })));
    const out = button('陽台視野', () => app.emit('interior:balcony'), { icon: 'outlook' });
    const bar = ui.bar({
        id: 'interior',
        label: '室內',
        content: [
            h('span', { class: 'interior-name' }, '格局'), plans.el,
            h('span', { class: 'interior-name' }, '建材'), paints.el, out,
        ],
        onclose: () => { if (!closing) leave(); },
    });

    /* Sizes */

    const values = ['室內', '陽台', '公設', '合計'].map((name) => ({ name, el: h('dd', {}) }));
    const sizes = h('dl', { class: 'dark overlay interior-sizes', hidden: true }, values.map(({ name, el }) => h('div', {}, h('dt', {}, name), el)));

    /* The small plan */

    const rooms = svg('g', { class: 'rooms' });
    const cone = svg('path', { class: 'cone', d: 'M0 0L6.6-4.2A7.8 7.8 0 0 1 6.6 4.2Z' });
    const dot = svg('circle', { r: '.85' });
    const you = svg('g', { class: 'you' }, cone, dot);
    const map = svg('svg', { viewBox: '5.4 -13.4 31.4 26.8' },
        svg('path', { class: 'balcony', d: home.terrace.map(({ outline }) => line(outline, true)).join('') }),
        svg('path', { class: 'floor', d: line(home.indoor, true) }),
        rooms, you);
    const small = h('button', { type: 'button', class: 'dark overlay interior-map', 'aria-label': '位置圖', hidden: true }, map);
    small.onclick = (event) => {
        if (!event.detail) return; // Not from the keyboard: there is no place then
        const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(map.getScreenCTM().inverse());
        walkTo(at.x, at.y);
    };

    /* Walking by touch */

    const pad = (code, name, title) => {
        const el = button('', null, { icon: name, title, class: 'key' });
        el.dataset.code = code;
        el.onpointerdown = (event) => {
            event.preventDefault();
            el.setPointerCapture(event.pointerId);
            press(event.pointerId, code);
        };
        el.onlostpointercapture = (event) => press(event.pointerId, null);
        el.onclick = (event) => { if (event.detail === 0) nudge(code); };
        return el;
    };
    const pads = h('div', { class: 'dark overlay interior-pads', role: 'group', 'aria-label': '移動', hidden: true },
        pad('KeyW', 'up', '前進'), pad('KeyA', 'left', '向左'), pad('KeyS', 'down', '後退'), pad('KeyD', 'right', '向右'));

    /* Names and measures on the plan */

    const measures = svg('svg', { class: 'interior-measures' });
    const notes = h('div', { class: 'overlay interior-notes', hidden: true }, measures);
    app.canvas.parentElement.after(notes);
    host.append(top, sizes, small, pads);
    let names = [];
    const lines = home.dimensions.map(({ from, to, side }) => {
        const path = svg('path');
        measures.append(path);
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const text = h('span', { class: 'interior-length' }, `${length.toFixed(2)} m`);
        notes.append(text);
        return { from, to, way: ways[side], path, text };
    });
    const world = new T.Vector3();
    const project = (x, y, z, camera, matrix) => {
        world.set(x, y, z).applyMatrix4(matrix).project(camera);
        return [((world.x + 1) * size.width) / 2, ((1 - world.y) * size.height) / 2];
    };
    let drawn = '';
    let boxes = false; // sizes of the names have been read
    function draw(camera, matrix, share) {
        // Nothing to do while the picture stands still
        const key = `${camera.matrixWorldInverse.elements.map((v) => v.toFixed(3))}|${camera.projectionMatrix.elements.map((v) => v.toFixed(4))}|${share}|${boxes}`;
        if (key === drawn) return;
        drawn = key;
        const taken = [];
        const free = ([x, y, w, t]) => {
            if (taken.some(([a, b, c, d]) => Math.abs(a - x) < (c + w) / 2 && Math.abs(b - y) < (d + t) / 2)) return false;
            taken.push([x, y, w, t]);
            return true;
        };
        for (const name of names) {
            const [x, y] = project(name.x, share > 0.5 ? 0 : 0.05, name.z, camera, matrix);
            if (!name.w) { const box = name.el.getBoundingClientRect(); name.w = box.width; name.t = box.height; name.line = name.el.firstChild.getBoundingClientRect().height || box.height / 2; }
            // The size goes first when it gets tight, then the names of small rooms.
            const full = free([x, y, name.w + 6, name.t + 2]);
            const some = full || free([x, y, name.w + 2, name.line]);
            name.el.classList.toggle('brief', !full);
            name.el.style.visibility = some ? '' : 'hidden';
            name.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
        }
        const shown = share > 0.98;
        measures.style.opacity = shown ? 1 : 0;
        const unit = Math.max(1, size.width / 1280);
        for (const { from, to, way, path, text } of lines) {
            text.hidden = !shown;
            if (!shown) continue;
            const a = project(from[0], 1.2, from[1], camera, matrix);
            const b = project(to[0], 1.2, to[1], camera, matrix);
            const c = project(from[0] + way[0], 1.2, from[1] + way[1], camera, matrix);
            const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
            const [ox, oy] = [((c[0] - a[0]) / l) * 16 * unit, ((c[1] - a[1]) / l) * 16 * unit];
            const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
            const [tx, ty] = [(ox / 16) * 3, (oy / 16) * 3];
            const p = [a[0] + ox, a[1] + oy, b[0] + ox, b[1] + oy];
            const flat = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
            const [mx, my] = [(p[0] + p[2]) / 2 + ox * (flat ? 0.75 : 1.9), (p[1] + p[3]) / 2 + oy * (flat ? 0.75 : 1.9)];
            if (!text.offsetWidth) continue;
            const fits = long > 44 * unit && free([mx, my, text.offsetWidth, text.offsetHeight]);
            text.style.visibility = fits ? '' : 'hidden';
            path.setAttribute('d', fits ? `M${p[0]} ${p[1]}L${p[2]} ${p[3]}M${p[0] - tx} ${p[1] - ty}l${2 * tx} ${2 * ty}M${p[2] - tx} ${p[3] - ty}l${2 * tx} ${2 * ty}` : '');
            text.style.transform = `translate(${mx.toFixed(1)}px, ${my.toFixed(1)}px) translate(-50%, -50%)`;
        }
    }

    /* A dissolve over the last picture */

    let veil = null;
    function dissolve() {
        if (calm.matches || document.hidden) return;
        const { canvas, renderer, scene, camera } = app;
        renderer.render(scene, camera);
        const share = Math.min(1, 1600 / canvas.width);
        const picture = Object.assign(document.createElement('canvas'), { width: canvas.width * share, height: canvas.height * share, className: 'interior-veil' });
        picture.getContext('2d').drawImage(canvas, 0, 0, picture.width, picture.height);
        veil?.remove();
        veil = picture;
        canvas.after(picture);
        const end = picture.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 340, easing: 'ease-out', fill: 'forwards' });
        end.onfinish = () => {
            picture.remove();
            if (veil === picture) veil = null;
        };
    }

    /* From outside */

    function fresh() {
        drawn = '';
        for (const name of names) name.w = 0;
    }
    return {
        dissolve,
        open() {
            // The tour has a strip of its own.
            if (state.get('tour')) return;
            top.hidden = false;
            bar.open();
        },
        close() {
            closing = true;
            bar.close();
            closing = false;
            top.hidden = sizes.hidden = small.hidden = pads.hidden = notes.hidden = true;
            view = null;
            delete document.body.dataset.interior;
        },
        setView(id) {
            view = id;
            views.set(id);
            const walking = id === 'walk';
            const quiet = !!state.get('tour');
            small.hidden = pads.hidden = !walking || quiet;
            sizes.hidden = notes.hidden = walking || quiet;
            document.body.dataset.interior = id;
            fresh();
        },
        setHome(next, area) {
            place = next;
            label.textContent = `${units.floorLabel(next.floor)} ${units.unit(next.unitId).label}`;
            const list = storeys(next.unitId);
            up.disabled = next.floor === list.at(-1);
            down.disabled = next.floor === list[0];
            this.setSizes(area);
        },
        setSizes({ rooms: inner, balcony, shared, total }) {
            [inner, balcony, shared, total].forEach((value, i) => {
                values[i].el.textContent = value === null ? '—' : `${value.toFixed(1)} 坪`;
                values[i].el.parentElement.hidden = value === null;
            });
        },
        setLayout(plan, area) {
            plans.set(plan.id);
            if (place) this.setSizes(area);
            for (const { el } of names) el.remove();
            names = [...plan.rooms].sort((a, b) => b.size - a.size).map((room) => {
                const el = h('button', { type: 'button', class: 'interior-room', onclick: () => visit(room) }, h('span', {}, room.name), h('small', {}, `${room.ping.toFixed(1)} 坪`));
                notes.append(el);
                return { el, x: room.label[0], z: room.label[1], w: 0, t: 0 };
            });
            fresh();
        },
        setFinish: (id) => paints.set(id),
        setWalk(plan) {
            rooms.replaceChildren(...plan.walls.flatMap(({ ax, az, dx, dz, length, openings }) => {
                const parts = [];
                let from = 0;
                for (const hole of [...openings, { from: length, to: length }]) {
                    if (hole.from - from > 0.05) parts.push(svg('path', { d: `M${ax + dx * from} ${az + dz * from}L${ax + dx * hole.from} ${az + dz * hole.from}` }));
                    from = hole.to;
                }
                return parts;
            }), ...plan.solids.filter(({ flat, h: tall }) => !flat && tall > 0.3).map(({ x, z, w, d, turn }) =>
                svg('rect', { x: -w / 2, y: -d / 2, width: w, height: d, transform: `translate(${x} ${z}) rotate(${-turn})` })));
        },
        // me: { x, z, yaw }, bearing of the home
        follow(me, bearing) {
            if (me) you.setAttribute('transform', `translate(${me.x.toFixed(2)} ${me.z.toFixed(2)}) rotate(${(me.yaw - bearing).toFixed(1)})`);
        },
        notes: draw,
        rest: fresh,
        // Pixels at the edges that the keys take. On a wide screen the drawing stands beside them,
        // the model reaches up between them.
        free(kind) {
            const gap = 10;
            const keys = top.getBoundingClientRect();
            const card = sizes.getBoundingClientRect();
            const wide = size.width > size.height * 1.05;
            const shown = keys.width > 0; // Not in the tour, nor with the keys put away
            const foot = shown ? size.height - bar.el.getBoundingClientRect().top + gap : 3 * gap;
            if (!wide) return { left: gap, right: gap, top: (shown ? Math.max(keys.bottom, card.bottom) : 0) + gap, bottom: foot };
            const right = shown ? size.width - card.left + gap : 0;
            const left = shown ? keys.right + gap : 0;
            // Too narrow for both: under the keys then
            const beside = size.width - left - right > size.width * 0.45;
            if (kind === 'plan') return beside ? { left, right, top: 3 * gap, bottom: foot + gap } : { left: 0, right, top: keys.bottom + gap, bottom: foot + gap };
            return { left: right * 0.5, right, top: Math.max(keys.bottom * 0.5, 3 * gap), bottom: foot };
        },
        get view() { return view; },
    };
}
