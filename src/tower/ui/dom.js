import { icons } from './icons.js';

// h('button', { class: 'key', onclick }, icon('sun'), '日照')
// Attributes that are null or false are left out, true writes an empty attribute.
export function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
        if (value === null || value === undefined || value === false) continue;
        if (name.startsWith('on')) el[name] = value;
        else el.setAttribute(name, value === true ? '' : value);
    }
    el.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
    return el;
}

// An icon by name from icons.js, or from the path data of a 24 × 24 line drawing.
export function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', icons[name] ?? name);
    svg.append(path);
    return svg;
}

export function button(label, onclick, { icon: name, class: style = 'key', title, pressed } = {}) {
    return h(
        'button',
        { type: 'button', class: style, onclick, title, 'aria-label': label ? null : title, 'aria-pressed': pressed },
        name ? icon(name) : null,
        label ? h('span', {}, label) : null,
    );
}

// A slider whose track is filled up to the value. set(value) moves it without calling oninput.
export function slider({ min = 0, max = 100, step = 1, value = min, label, oninput }) {
    const el = h('input', { type: 'range', class: 'range', min, max, step, 'aria-label': label });
    const paint = () => el.style.setProperty('--fill', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');
    el.oninput = () => {
        paint();
        oninput?.(el.valueAsNumber);
    };
    function set(next) {
        el.value = next;
        paint();
    }
    set(value);
    return { el, set, paint };
}

// One choice out of a few. options: [[value, label], …]. set(value) moves the mark only.
export function choice(options, onselect, { label } = {}) {
    const keys = options.map(([value, text]) =>
        button(text, () => {
            set(value);
            onselect(value);
        }, { pressed: 'false' }),
    );
    const el = h('div', { class: 'choice', role: 'group', 'aria-label': label }, keys);
    function set(value) {
        options.forEach(([own], i) => keys[i].setAttribute('aria-pressed', String(own === value)));
    }
    return { el, set, keys };
}
