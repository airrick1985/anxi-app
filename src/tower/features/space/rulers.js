import * as T from 'three';
import { h, icon } from '../../ui/dom.js';
import './rulers.css';

const svg = (name, attributes = {}) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
};
export const metres = (value) => `${value.toFixed(2)} m`;

// Dimension lines over the picture. A ruler: { a, b, name, value, notes, follow(ruler), always,
// corner, stem, rest }. follow moves the ends before each frame, always means nothing hides it,
// corner: Vector3 of the right angle under a slanted line, stem: Vector3 where a thin line to b starts,
// rest: the two ends that the number is taken from, where they are not those on the picture.
export function createRulers(app, { onpick }) {
    const { camera, model, stage, ui } = app;
    const lines = svg('svg');
    const dots = [0, 1].map(() => ({ el: svg('circle', { class: 'ruler-dot' }), position: new T.Vector3(), on: false }));
    const layer = h('div', { class: 'overlay rulers', hidden: true }, lines);
    lines.append(...dots.map(({ el }) => el));
    ui.host.insertBefore(layer, ui.host.querySelector('.deck'));
    const items = [];
    let unit = 1;
    let sized = false;
    let top = 0;
    let bottom = 0;
    let right = 0;

    function add(ruler) {
        const value = h('b');
        const note = h('small');
        const el = h('button', { type: 'button', class: 'ruler-label', title: '刪除', onclick: () => onpick(item) },
            h('span', {}, h('i', {}, ruler.name ? h('em', {}, ruler.name) : null, value, icon('close')), note));
        const group = svg('g');
        const thin = svg('path', { class: 'ruler-thin' });
        const edge = svg('path', { class: 'ruler-case' });
        const line = svg('path', { class: 'ruler-line' });
        group.append(thin, edge, line);
        lines.prepend(group);
        layer.append(el);
        const item = { ...ruler, el, value, note, group, thin, edge, line, seen: true, shown: true, sign: 1, width: 0, height: 0, x: 0, y: 0, nx: 0, ny: 0 };
        items.push(item);
        write(item);
        stale();
        return item;
    }
    function write(item) {
        const { value, note } = item;
        const [a, b] = item.rest ?? [item.a, item.b];
        const text = metres(a.distanceTo(b));
        const rise = Math.abs(a.y - b.y);
        const flat = Math.hypot(a.x - b.x, a.z - b.z);
        const both = item.notes && rise > 0.3 && flat > 0.3 ? `高差 ${metres(rise)}　水平 ${metres(flat)}` : '';
        if (value.textContent.length !== text.length || note.textContent.length !== both.length) sized = false;
        value.textContent = text;
        note.textContent = both;
        note.hidden = !both;
        item.legs = Boolean(both);
    }
    function remove(item) {
        items.splice(items.indexOf(item), 1);
        item.el.remove();
        item.group.remove();
        app.draw();
    }
    function stale() {
        sized = false;
        app.draw();
    }
    new ResizeObserver(() => items.length && stale()).observe(ui.host.querySelector('.deck'));
    for (const name of ['resize', 'panel', 'ui']) app.on(name, () => items.length && stale());

    // Sizes are read once after something changed, never while the camera moves.
    function measure() {
        sized = true;
        const { width, height } = stage.size;
        unit = Math.min(12, Math.max(4, width * 0.003125)) / 4;
        const box = (name) => ui.host.querySelector(name)?.getBoundingClientRect();
        const strip = box('.bar:not([hidden])');
        const dock = box('.dock');
        const header = box('.header');
        const panel = box('.panel:not([hidden])');
        top = header?.width > width * 0.6 ? header.bottom : 4 * unit;
        bottom = (strip?.height ? strip.top : dock?.height ? dock.top : height) - 4 * unit;
        right = panel?.height > height * 0.6 && panel.left > width / 2 ? panel.left : width;
        for (const item of items) {
            show(item, true);
            item.width = item.el.offsetWidth;
            item.height = item.el.offsetHeight;
            item.drawn = '';
        }
    }
    function show(item, on) {
        if (item.shown === on) return;
        item.shown = on;
        item.el.hidden = !on;
        item.group.style.display = on ? '' : 'none';
    }

    /* Ends on the page. ends: x and y of both, whole: which of them lies on the page. */
    const from = new T.Vector3();
    const to = new T.Vector3();
    const ends = new Float64Array(4);
    function project(a, b) {
        from.copy(a).applyMatrix4(camera.matrixWorldInverse);
        to.copy(b).applyMatrix4(camera.matrixWorldInverse);
        const near = -camera.near * 1.05;
        if (from.z > near && to.z > near) return false;
        if (from.z > near) from.lerp(to, (from.z - near) / (from.z - to.z));
        else if (to.z > near) to.lerp(from, (to.z - near) / (to.z - from.z));
        from.applyMatrix4(camera.projectionMatrix);
        to.applyMatrix4(camera.projectionMatrix);
        const { width, height } = stage.size;
        ends[0] = ((from.x + 1) * width) / 2;
        ends[1] = ((1 - from.y) * height) / 2;
        ends[2] = ((to.x + 1) * width) / 2;
        ends[3] = ((1 - to.y) * height) / 2;
        return true;
    }
    // The part of the line inside a box, as shares of its length.
    const span = [0, 1];
    function clip(x0, y0, x1, y1) {
        let low = 0;
        let high = 1;
        const dx = ends[2] - ends[0];
        const dy = ends[3] - ends[1];
        for (let side = 0; side < 4; side++) {
            const way = side === 0 ? -dx : side === 1 ? dx : side === 2 ? -dy : dy;
            const room = side === 0 ? ends[0] - x0 : side === 1 ? x1 - ends[0] : side === 2 ? ends[1] - y0 : y1 - ends[1];
            if (!way) {
                if (room < 0) return false;
                continue;
            }
            const share = room / way;
            if (way < 0) low = Math.max(low, share);
            else high = Math.min(high, share);
        }
        span[0] = low;
        span[1] = high;
        return low < high;
    }
    const n = (value) => Math.round(value * 10) / 10;

    function lay(item) {
        item.follow?.(item);
        const { width, height } = stage.size;
        if (item.off || !item.seen || !project(item.a, item.b) || !clip(-50, -50, width + 50, height + 50)) return show(item, false);
        show(item, true);
        const [ax, ay, bx, by] = ends;
        const long = Math.hypot(bx - ax, by - ay) || 1;
        const ux = (bx - ax) / long;
        const uy = (by - ay) / long;
        const tick = 5 * unit;
        const [low, high] = span;
        // Beyond the page only the part near it is drawn, which keeps the numbers small.
        const d = `M${n(ax + ux * long * low)} ${n(ay + uy * long * low)}L${n(ax + ux * long * high)} ${n(ay + uy * long * high)}`
            + (low === 0 ? `M${n(ax - uy * tick)} ${n(ay + ux * tick)}L${n(ax + uy * tick)} ${n(ay - ux * tick)}` : '')
            + (high === 1 ? `M${n(bx - uy * tick)} ${n(by + ux * tick)}L${n(bx + uy * tick)} ${n(by - ux * tick)}` : '');
        if (d !== item.drawn) {
            item.drawn = d;
            item.edge.setAttribute('d', d);
            item.line.setAttribute('d', d);
        }
        // The label sits beside the middle of what is in sight, clear of the line.
        const safe = clip(0, top, right, bottom);
        const middle = safe ? (span[0] + span[1]) / 2 : 0.5;
        if (ux * item.sign > 0.35) item.sign = -1;
        else if (ux * item.sign < -0.35) item.sign = 1;
        item.nx = -uy * item.sign;
        item.ny = ux * item.sign;
        if (Math.abs(ux) <= 0.35 && item.nx < 0) {
            item.sign *= -1;
            item.nx *= -1;
            item.ny *= -1;
        }
        const clear = (Math.abs(item.nx) * item.width) / 2 + (Math.abs(item.ny) * item.height) / 2 + 4 * unit;
        item.x = ax + ux * long * middle + item.nx * clear;
        item.y = ay + uy * long * middle + item.ny * clear;
        // Thin helpers: the right angle under a slanted line, or a stem to what is measured.
        let thin = '';
        const bend = item.legs ? corner.set(item.b.x, item.a.y, item.b.z) : item.stem;
        if (bend && project(bend, item.b)) thin = `M${n(ends[0])} ${n(ends[1])}L${n(ends[2])} ${n(ends[3])}`;
        if (item.legs && project(item.a, bend)) thin += `M${n(ends[0])} ${n(ends[1])}L${n(ends[2])} ${n(ends[3])}`;
        if (thin !== item.thinDrawn) {
            item.thinDrawn = thin;
            item.thin.setAttribute('d', thin);
        }
    }
    const corner = new T.Vector3();

    // Free means no label placed before is in the way.
    function free(count, x, y, halfW, halfH) {
        for (let k = 0; k < count; k++) {
            const other = items[k];
            if (other.shown && Math.abs(other.x - x) < halfW + other.width / 2 && Math.abs(other.y - y) < halfH + other.height / 2) return false;
        }
        return true;
    }
    function place() {
        const gap = unit * 2;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item.shown) continue;
            const halfW = item.width / 2;
            const halfH = item.height / 2;
            item.x = Math.min(right - halfW - gap, Math.max(halfW + gap, item.x));
            // Where labels crowd, the nearest gap right above or below another one.
            if (!free(i, item.x, item.y, halfW, halfH)) {
                let best = Infinity;
                let y = item.y;
                for (let k = 0; k < i * 2; k++) {
                    const other = items[k >> 1];
                    if (!other.shown) continue;
                    const option = other.y + (k & 1 ? 1 : -1) * (halfH + other.height / 2 + 1);
                    const away = Math.abs(option - item.y) + (option < top + halfH || option > bottom - halfH ? 1e4 : 0);
                    if (away >= best || !free(i, item.x, option, halfW, halfH)) continue;
                    best = away;
                    y = option;
                }
                item.y = y;
            }
            const move = `translate(${n(item.x - halfW)}px, ${n(item.y - halfH)}px)`;
            if (move !== item.move) item.el.style.transform = item.move = move;
        }
        for (const dot of dots) {
            const on = dot.on && project(dot.position, dot.position);
            if (on !== dot.shown) dot.el.style.display = on ? '' : 'none';
            dot.shown = on;
            if (on) dot.el.setAttribute('transform', `translate(${n(ends[0])} ${n(ends[1])})`);
        }
    }
    app.on('frame', () => {
        const idle = !items.length && !dots[0].on && !dots[1].on;
        if (layer.hidden !== idle) layer.hidden = idle;
        if (idle || ui.hidden) return;
        if (!sized) measure();
        camera.updateMatrixWorld();
        items.forEach(lay);
        place();
        look();
    });

    /* What the building hides. The rays are slow, so one is cast now and then while the camera
       moves and the rest once it stands still, never within a frame. */
    const seenFrom = new Float64Array(16);
    const ray = new T.Raycaster();
    const eye = new T.Vector3();
    const goal = new T.Vector3();
    const solid = [];
    let timer = 0;
    let turn = 0;
    let moved = 0;
    let open = 0;
    function look() {
        const { elements } = camera.matrixWorld;
        let same = true;
        for (let i = 0; i < 16; i++)
            if (seenFrom[i] !== elements[i]) {
                seenFrom[i] = elements[i];
                same = false;
            }
        if (same && open === 0) return;
        if (!same) {
            moved = performance.now();
            open = items.length;
        }
        timer ||= setTimeout(check, 120);
    }
    function check() {
        timer = 0;
        if (!items.length) return;
        const moving = performance.now() - moved < 100;
        const item = items[turn++ % items.length];
        const seen = item.always || (item.dummy ? true : inSight(item));
        if (!moving) open--;
        if (seen !== item.seen) {
            item.seen = seen;
            app.draw();
        }
        if (moving || open > 0) timer = setTimeout(check, moving ? 120 : 0);
    }
    function inSight({ a, b }) {
        if (!solid.length)
            model.root.traverse((mesh) => {
                if (mesh.isMesh && !mesh.isInstancedMesh && /stone_white|facade_glass|core_glass|ground/.test(mesh.material.name)) solid.push(mesh);
            });
        eye.setFromMatrixPosition(camera.matrixWorld);
        return [0.5, 0.02, 0.98].some((share) => {
            const distance = goal.copy(a).lerp(b, share).distanceTo(eye);
            ray.set(eye, ray.ray.direction.subVectors(goal, eye).normalize());
            ray.near = camera.near;
            ray.far = Math.max(camera.near, distance - 0.25);
            return !ray.intersectObjects(solid.filter(shownNow), false).length;
        });
    }
    function shownNow(object) {
        for (let o = object; o; o = o.parent) if (!o.visible) return false;
        return true;
    }
    function lookAgain() {
        open = items.length;
        timer ||= setTimeout(check, 0);
    }

    return { add, remove, write, dots, lookAgain, items };
}
