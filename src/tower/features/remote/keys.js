import { h } from '../../ui/dom.js';
import { expiry } from './protocol.js';

// A grid of keys that is described anew after every change and keeps its elements as long as the
// labels stay the same, so that a finger never loses the key it is on.
export function createKeys({ onhold, style = '' } = {}) {
    const el = h('div', { class: `pad ${style}`, role: 'group' });
    let list = [];
    let shown = '';
    function make({ label, hold }, i) {
        const key = h('button', { type: 'button', class: 'pad-key' }, label);
        if (!hold) {
            key.onclick = () => list[i].press();
            return key;
        }
        let timer = 0;
        const up = () => {
            if (!timer) return;
            clearInterval(timer);
            timer = 0;
            onhold(hold, false);
        };
        key.onpointerdown = (event) => {
            if (timer || event.button) return;
            key.setPointerCapture(event.pointerId);
            onhold(hold, true);
            timer = setInterval(() => (key.isConnected && !key.disabled ? onhold(hold, true) : up()), expiry * 0.4);
        };
        key.onlostpointercapture = up;
        // Keyboard and assistive technology press buttons without a pointer.
        key.onclick = ({ detail }) => {
            if (detail) return;
            onhold(hold, true);
            setTimeout(() => onhold(hold, false), 200);
        };
        return key;
    }
    return {
        el,
        render({ keys, columns, label }) {
            list = keys;
            const text = JSON.stringify([columns, keys.map((key) => [key.label, key.hold])]);
            if (text !== shown) {
                shown = text;
                el.style.setProperty('--columns', columns);
                el.classList.toggle('long', columns > 2 && keys.some((key) => key.label.length > 4));
                el.replaceChildren(...keys.map(make));
            }
            if (label) el.setAttribute('aria-label', label);
            keys.forEach(({ on, off, hold }, i) => {
                const key = el.children[i];
                if (!hold) key.setAttribute('aria-pressed', String(!!on));
                key.disabled = !!off;
            });
        },
    };
}
