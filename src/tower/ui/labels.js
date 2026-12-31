import * as T from 'three';
import { h } from './dom.js';

// Notes that stay on a point of the scene while the camera moves.
export function createLabels({ stage, bus, host }) {
    const layer = h('div', { class: 'labels' });
    host.append(layer);
    const labels = new Set();
    const screen = new T.Vector3();

    // content: text or an element. position: Vector3 or [x, y, z], may be changed later. align: 'start'
    // puts the note to the right of its point, 'above' over it; the distance is a margin in its style.
    // Returns { el, position, visible, remove() }. Call app.draw() after moving one.
    function label(content, position, { class: style = '', onclick, align = 'center' } = {}) {
        const el = h(onclick ? 'button' : 'div', { class: `label ${style}`.trim(), onclick, type: onclick ? 'button' : null }, content);
        const item = {
            el,
            shift: { center: '-50%, -50%', start: '0, -50%', above: '-50%, -100%' }[align],
            align,
            position: Array.isArray(position) ? new T.Vector3(...position) : position.clone(),
            visible: true,
            remove() {
                labels.delete(item);
                el.remove();
            },
        };
        labels.add(item);
        layer.append(el);
        stage.draw();
        return item;
    }
    bus.on('frame', () => {
        if (!labels.size) return;
        const { camera, size } = stage;
        camera.updateMatrixWorld();
        for (const { el, position, visible, shift, align } of labels) {
            screen.copy(position).project(camera);
            const shown = visible && screen.z < 1 && Math.abs(screen.x) < 1.1 && Math.abs(screen.y) < 1.1;
            el.hidden = !shown;
            if (!shown) continue;
            const x = ((screen.x + 1) * size.width) / 2;
            const y = ((1 - screen.y) * size.height) / 2;
            // A note to the right of its point stops at the edge of the picture.
            const left = align === 'start' ? `min(${x.toFixed(1)}px, ${size.width}px - 100% - 8 * var(--u))` : `${x.toFixed(1)}px`;
            el.style.transform = `translate(${left}, ${y.toFixed(1)}px) translate(${shift})`;
        }
    });
    return label;
}
