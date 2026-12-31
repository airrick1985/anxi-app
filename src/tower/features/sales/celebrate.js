import * as T from 'three';
import { h } from '../../ui/dom.js';

const length = 5.2; // seconds
const amount = 210;
const fields = 8; // x, y, vx, vy, start, turn, spin, size
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Three soft bursts of paper at the home that was sold, with its name above. Ends by itself.
// Returns a function that ends it at once.
let current = null;
export function celebrate(app, { title, text, point }) {
    current?.();
    const { stage, camera } = app;
    const { width, height } = stage.size;
    const at = new T.Vector3().copy(point).project(camera);
    const inView = Math.abs(at.x) < 1 && Math.abs(at.y) < 1 && at.z < 1;
    const [x, y] = inView ? [((at.x + 1) * width) / 2, ((1 - at.y) * height) / 2] : [width * 0.42, height * 0.45];
    const unit = height / 100;
    // Paper needs no more than 1080 lines, also on a 4K screen.
    const ratio = Math.min(devicePixelRatio, 1920 / Math.max(width, height) || 1, 2);
    const canvas = h('canvas', { width: Math.round(width * ratio), height: Math.round(height * ratio) });
    const card = h('div', { class: 'dark deal-card' }, h('b', {}, title), h('span', {}, text));
    card.style.left = x + 'px';
    const el = h('div', { class: 'overlay deal' }, canvas, card);
    app.ui.host.append(el);
    const context = canvas.getContext('2d');
    context.scale(ratio, ratio);
    const inks = ['--scene-available', '--scene-sold', '--scene-reserved', '--scene-selected', '--scene-window'].map(app.token);
    const paper = new Float32Array(amount * fields);
    for (let i = 0; i < amount; i++) {
        const burst = i % 3;
        const angle = Math.random() * Math.PI * 2;
        const force = (22 + Math.random() * 62) * unit;
        paper.set(
            [
                x + [0, -15, 14][burst] * unit,
                y + [-3, -12, -9][burst] * unit,
                Math.cos(angle) * force,
                Math.sin(angle) * force * 0.8 - 30 * unit,
                [0.05, 0.5, 0.95][burst],
                Math.random() * 6.3,
                (Math.random() - 0.5) * 9,
                (0.55 + Math.random() * 0.75) * unit,
            ],
            i * fields,
        );
    }
    let time = 0;
    const stop = app.animate((dt) => {
        time += dt;
        if (time > length) {
            end();
            return false;
        }
        if (calm.matches) return true;
        context.clearRect(0, 0, width, height);
        const drag = Math.exp(-dt * 1.7);
        for (let i = 0; i < amount; i++) {
            const k = i * fields;
            const age = time - paper[k + 4];
            if (age < 0) continue;
            paper[k + 2] *= drag;
            paper[k + 3] = paper[k + 3] * drag + 26 * unit * dt;
            paper[k] += (paper[k + 2] + Math.sin(age * 2.4 + paper[k + 5]) * 3 * unit) * dt;
            paper[k + 1] += paper[k + 3] * dt;
            const turn = paper[k + 5] + age * paper[k + 6];
            const size = paper[k + 7];
            context.globalAlpha = Math.min(1, Math.max(0, (length - 0.4 - time) / 1.2));
            context.fillStyle = inks[i % inks.length];
            context.setTransform(ratio * Math.cos(turn), ratio * Math.sin(turn), -ratio * Math.sin(turn), ratio * Math.cos(turn), paper[k] * ratio, paper[k + 1] * ratio);
            // A strip that tumbles, seen from the edge now and then.
            context.fillRect(-size / 2, (-size * Math.cos(age * 5 + i)) / 3, size, Math.max(0.6, Math.abs((size * 2 * Math.cos(age * 5 + i)) / 3)));
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
    });
    function end() {
        if (current !== end) return;
        current = null;
        stop();
        window.removeEventListener('pointerdown', end, true);
        el.remove();
        app.draw();
    }
    current = end;
    // The press that asked for it is still on its way up.
    setTimeout(() => { if (current === end) window.addEventListener('pointerdown', end, true); }, 300);
    return end;
}
export const celebrating = () => !!current;
export const endCelebration = () => current?.();
