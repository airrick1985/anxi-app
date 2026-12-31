import * as T from 'three';
import { h } from '../../ui/dom.js';
import './tags.css';

const touch = matchMedia('(pointer: coarse)');

// Labels in one column beside the building, each tied by a thin line to what it names.
// item: { id, content, points: Float32Array of x, y, z, ring, lift(), title }, from the top down.
// ring: the points outline a level plate round the core, and the line meets its edge at the
// height of its middle. Otherwise it runs to the outermost of the points.
// side: 'left' or 'right'. thin: leave out every other label where they would crowd, down to a
// short mark, otherwise they push each other apart.
export function createTags(app, { side = 'left', thin = true, onpick, style = '' }) {
    const { camera, stage, ui } = app;
    const deck = ui.host.querySelector('.deck');
    const layer = h('div', { class: `overlay space-tags ${style}`, hidden: true });
    ui.host.insertBefore(layer, deck);
    const matrix = new T.Matrix4();
    const sign = side === 'left' ? -1 : 1;
    let items = [];
    let picked = null;
    let every = 1;
    let sized = false;
    let unit = 4; // The basic measure of the interface, 4 to 12 pixels
    let margin = 0;
    let obstacles = [];

    function set(next) {
        for (const { el, line } of items) {
            el.remove();
            line.remove();
        }
        items = next.map((item) => {
            const el = h('button', { type: 'button', class: 'space-tag', title: item.title, onclick: () => onpick(item.id) }, h('span', {}, item.content));
            const line = h('i', { class: 'space-leader' });
            layer.append(line, el);
            return { ...item, el, line, ok: false, shown: true, tick: false, x: 0, y: 0, at: 0, width: 0, height: 0, lineX: NaN, lineY: NaN, lineAt: NaN };
        });
        layer.hidden = !items.length;
        mark(picked);
    }
    function mark(id) {
        picked = id;
        for (const { id: own, el } of items) el.setAttribute('aria-pressed', String(own === id));
        stale();
    }
    // Sizes are read once after something changed, never while the camera moves.
    function measure() {
        sized = true;
        const { width } = stage.size;
        unit = Math.min(12, Math.max(4, width * 0.003125));
        margin = ui.header.getBoundingClientRect().left || 4 * unit;
        const solid = ['.header', '.corner', '.dock', '.legend', '.bar', '.deck-end', '.panel:not([hidden])'];
        obstacles = solid
            .map((name) => ui.host.querySelector(name)?.getBoundingClientRect())
            .filter((box) => box?.width);
        for (const item of items) {
            show(item, true);
            item.width = item.el.offsetWidth;
            item.height = item.el.offsetHeight;
            item.lineX = NaN;
        }
    }
    function stale() {
        if (!items.length) return;
        sized = false;
        app.draw();
    }
    new ResizeObserver(stale).observe(deck);
    for (const name of ['resize', 'panel', 'ui', 'ready']) app.on(name, stale);

    function show(item, on) {
        if (item.shown === on) return;
        item.shown = on;
        item.el.hidden = item.line.hidden = !on;
        item.tick = false;
        item.lineX = NaN;
    }
    // A label that was left out keeps a short mark in the column.
    function mind(item, on) {
        if (item.shown || item.tick === on) return;
        item.tick = on;
        item.line.hidden = !on;
        item.lineX = NaN;
    }
    // Where the line ends on the page, false when that lies behind the camera.
    function project(item) {
        const e = matrix.elements;
        const { points, ring } = item;
        const { width, height } = stage.size;
        const lift = item.lift?.() ?? 0;
        const level = points[1] + lift;
        const middle = ring ? (e[5] * level + e[13]) / (e[7] * level + e[15]) : 0;
        const count = points.length;
        let best = -Infinity;
        let previous = false;
        let px = 0;
        let py = 0;
        for (let i = ring ? -3 : 0; i < count; i += 3) {
            const k = i < 0 ? count - 3 : i;
            const x = points[k];
            const y = points[k + 1] + lift;
            const z = points[k + 2];
            const w = e[3] * x + e[7] * y + e[11] * z + e[15];
            if (w <= 0) return false;
            const u = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w) * sign;
            const v = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
            if (!ring) {
                if (u > best) {
                    best = u;
                    item.y = ((1 - v) * height) / 2;
                }
            } else if (previous && v > middle !== py > middle) best = Math.max(best, px + ((u - px) * (middle - py)) / (v - py));
            previous = true;
            px = u;
            py = v;
        }
        if (best === -Infinity) return false;
        if (ring) item.y = ((1 - middle) * height) / 2;
        item.x = ((best * sign + 1) * width) / 2;
        return true;
    }
    function place(item, edge) {
        const { el, line, width, height, x, y, at } = item;
        if (item.lineX === x && item.lineY === y && item.lineAt === at && item.edge === edge) return;
        item.lineX = x;
        item.lineY = y;
        item.lineAt = at;
        item.edge = edge;
        if (item.tick) {
            line.style.transform = `translate(${(edge + (side === 'left' ? -1.5 * unit : 0)).toFixed(1)}px, ${y.toFixed(1)}px) scaleX(${(1.5 * unit).toFixed(1)})`;
            return;
        }
        const left = side === 'left' ? edge - width : edge;
        el.style.transform = `translate(${left.toFixed(1)}px, ${(at - height / 2).toFixed(1)}px)`;
        // On a narrow screen the column may cover the place itself, which needs no line then.
        line.hidden = (x - edge) * sign > 0;
        line.style.transform = `translate(${edge.toFixed(1)}px, ${at.toFixed(1)}px) rotate(${Math.atan2(y - at, x - edge).toFixed(4)}rad) scaleX(${Math.hypot(x - edge, y - at).toFixed(1)})`;
    }
    app.on('frame', () => {
        if (!items.length || ui.hidden) return;
        if (!sized) measure();
        const { width, height } = stage.size;
        camera.updateMatrixWorld();
        matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        let outer = -Infinity;
        let widest = 0;
        for (const item of items) {
            item.ok = project(item);
            if (!item.ok) continue;
            outer = Math.max(outer, item.x * sign);
            widest = Math.max(widest, item.width);
        }
        // The column keeps clear of the building, but never leaves the screen.
        const edge = side === 'left' ? Math.max(margin + widest, -outer - 5 * unit) : Math.min(width - margin - widest, outer + 5 * unit);
        const from = side === 'left' ? edge - widest : edge;
        let top = margin;
        let bottom = height - margin;
        for (const box of obstacles) {
            if (box.right < from || box.left > from + widest) continue;
            if (box.top < height * 0.3) top = Math.max(top, box.bottom + unit);
            else bottom = Math.min(bottom, box.top - unit);
        }
        if (thin) thinOut(top, bottom);
        else pushApart(top, bottom);
        for (const item of items) if (item.shown || item.tick) place(item, edge);
    });

    function thinOut(top, bottom) {
        const gap = Math.max(7 * unit, touch.matches ? 44 : 0);
        const pitch = items.length > 1 ? Math.abs(items[items.length - 1].y - items[0].y) / (items.length - 1) : gap;
        // Keep the present spacing until it clearly no longer fits.
        if (pitch * every < gap || pitch * (every - 1) > gap * 1.15) every = Math.max(1, Math.ceil(gap / Math.max(1, pitch)));
        let chosen = null;
        for (const item of items) if (item.id === picked && item.ok) chosen = item;
        let previous = -Infinity;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            item.at = item.y;
            const fits = item.ok && item.y - item.height / 2 >= top && item.y + item.height / 2 <= bottom;
            const near = chosen && chosen !== item && Math.abs(chosen.y - item.y) < gap * 0.92;
            const on = fits && !near && (item === chosen || (i % every === 0 && item.y - previous > gap * 0.92));
            if (on) previous = item.y;
            show(item, on);
            mind(item, fits);
        }
    }
    function pushApart(top, bottom) {
        let limit = top;
        for (const item of items) {
            item.ok &&= item.y > 0 && item.y < stage.size.height;
            show(item, item.ok);
            if (!item.ok) continue;
            item.at = Math.max(item.y, limit + item.height / 2);
            limit = item.at + item.height / 2 + unit;
        }
        // Whatever ended up too low moves up again and pushes the ones above.
        limit = bottom;
        for (let i = items.length - 1; i >= 0; i--) {
            const item = items[i];
            if (!item.ok) continue;
            item.at = Math.min(item.at, limit - item.height / 2);
            limit = item.at - item.height / 2 - unit;
        }
    }
    // Room that the column takes at that side of the screen.
    function room() {
        if (!sized) measure();
        return Math.max(0, ...items.map(({ width }) => width)) + margin + unit;
    }
    return { set, mark, room, clear: () => set([]) };
}
