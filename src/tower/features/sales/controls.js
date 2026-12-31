import { h } from '../../ui/dom.js';

// A slider with two handles. value: [low, high]. set(value) moves them without calling oninput.
export function span({ min, max, step = 1, value = [min, max], label, oninput }) {
    const [low, high] = ['下限', '上限'].map((name) =>
        h('input', { type: 'range', class: 'range', min, max, step, 'aria-label': `${label}${name}` }),
    );
    const el = h('div', { class: 'span', role: 'group', 'aria-label': label }, low, high);
    let held = null;
    const part = (input) => (max > min ? ((input.value - min) / (max - min)) * 100 : 0);
    function paint() {
        el.style.setProperty('--low', part(low) + '%');
        el.style.setProperty('--high', part(high) + '%');
    }
    function set([from, to]) {
        low.value = from;
        high.value = to;
        paint();
    }
    function moved(input) {
        if (input === low) low.value = Math.min(low.value, high.value);
        else high.value = Math.max(low.value, high.value);
        paint();
        oninput?.([low.valueAsNumber, high.valueAsNumber]);
    }
    low.oninput = () => moved(low);
    high.oninput = () => moved(high);
    // The two inputs lie on top of each other, so the pointer is read here and moves the nearer
    // handle. The keyboard uses the inputs themselves.
    function valueAt(event) {
        const box = el.getBoundingClientRect();
        const thumb = parseFloat(getComputedStyle(el).fontSize) * 1.2;
        const t = (event.clientX - box.left - thumb / 2) / (box.width - thumb);
        return min + Math.min(1, Math.max(0, t)) * (max - min);
    }
    function follow(event) {
        const before = held.value;
        held.value = valueAt(event);
        if (held.value !== before) moved(held);
    }
    el.onpointerdown = (event) => {
        if (event.button) return;
        const at = valueAt(event);
        const [toLow, toHigh] = [Math.abs(at - low.value), Math.abs(at - high.value)];
        held = toLow < toHigh || (toLow === toHigh && at < low.value) ? low : high;
        el.setPointerCapture(event.pointerId);
        follow(event);
    };
    el.onpointermove = (event) => { if (held) follow(event); };
    el.onpointerup = el.onpointercancel = () => { held = null; };
    set(value);
    return { el, set };
}

export function toggle(label, onchange) {
    const el = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': 'false' }, h('span', {}, label), h('i', {}));
    el.onclick = () => onchange(el.getAttribute('aria-checked') !== 'true');
    return { el, set: (on) => el.setAttribute('aria-checked', String(on)) };
}
