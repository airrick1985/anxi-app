import { button, h, icon } from './dom.js';
import { createLabels } from './labels.js';

const groups = ['scene', 'sales', 'building', 'show'];

export function createShell({ stage, view, modes, bus, input, credit, host }) {
    const header = h('header', { class: 'card header' });
    const badge = h('small', { class: 'dark badge' }, '示意資料');
    const hide = button('', toggle, { icon: 'hide', class: 'dark eye', title: '隱藏介面（H）' });
    const corner = h('div', { class: 'corner' }, hide, badge);
    // The licences of the map data ask for this line. Narrow screens fold it behind the key.
    const sources = button('圖資', () => sources.setAttribute('aria-expanded', String(sources.ariaExpanded !== 'true')), {
        class: 'dark credit-key',
        title: '圖資來源',
    });
    sources.setAttribute('aria-expanded', 'false');
    if (credit.length) corner.append(sources, h('p', { class: 'credit' }, credit.map((line) => h('span', {}, line))));
    const side = h('div', { class: 'side' });
    const toastBox = h('output', { class: 'dark toast', hidden: true });
    const legendBox = h('section', { class: 'dark legend', 'aria-label': '圖例', hidden: true });
    const barBox = h('section', { class: 'dark bar', hidden: true });
    const row = h('div', { class: 'deck-row' }, legendBox, barBox, h('div', { class: 'deck-end' }));
    const dockBox = h('nav', { class: 'dark dock', 'aria-label': '功能' });
    const deck = h('div', { class: 'deck' }, toastBox, row, side, dockBox);
    const label = createLabels({ stage, bus, host });
    host.append(corner, header, deck);
    const sections = new Map(groups.map((id) => [id, h('div', { class: 'dock-group', 'data-group': id })]));
    dockBox.append(...sections.values());

    let hidden = false;
    let panel = null;
    let bar = null;
    let toastTimer;

    // A feature with something of its own beside the model, such as a column of names, keeps a
    // strip free for it: reserve('id', { left, right, bottom }) in pixels, null to end.
    const reserves = new Map();
    const reserved = (side) => Math.max(0, ...[...reserves.values()].map((one) => one[side] ?? 0));
    function reserve(id, room) {
        if (room) reserves.set(id, room);
        else if (!reserves.delete(id)) return;
        layout();
    }
    // Where something is laid out, also while it still slides in.
    function placed(el) {
        const box = { left: 0, top: 0, width: el.offsetWidth, height: el.offsetHeight };
        for (let at = el; at; at = at.offsetParent) {
            box.left += at.offsetLeft;
            box.top += at.offsetTop;
        }
        return box;
    }
    // Keep the model centred in the part of the screen that stays free: over the dock and the strip
    // of controls on it, and on phones, where the bar at the top goes from side to side, under that.
    function layout() {
        const { width, height } = stage.size;
        const inset = { left: 0, right: 0, top: 0, bottom: 0 };
        if (!hidden) {
            inset.left = reserved('left');
            inset.right = reserved('right');
            // Whoever keeps the strip at the bottom, such as the tour, has put the bar away.
            const below = reserved('bottom');
            for (const el of below ? [dockBox] : [dockBox, barBox]) {
                const box = placed(el);
                if (box.height) inset.bottom = Math.max(inset.bottom, height - box.top);
            }
            inset.bottom = Math.max(inset.bottom, below);
            if (width < 721) inset.top = header.offsetTop + header.offsetHeight;
            if (panel) {
                const box = placed(panel.el);
                if (box.width > width * 0.6) inset.bottom = height - box.top;
                else inset.right = Math.max(inset.right, width - box.left);
            }
        }
        view.setInset(inset);
    }

    // They change their height with what is in them, and some features put one away.
    const heights = new ResizeObserver(layout);
    for (const el of [dockBox, barBox, header]) heights.observe(el);

    // { id, group: 'scene' | 'sales' | 'building' | 'show', label, icon, order, panel, onclick, soon }
    // With a panel the button opens and closes it. soon: announce the feature only.
    function addDock({ id, group, label: text, icon: name = id, order = 0, panel: own, onclick, soon }) {
        const el = button(text, null, { icon: name, class: 'dock-key', pressed: 'false' });
        el.dataset.feature = id;
        el.style.order = order;
        el.classList.toggle('soon', !!soon);
        el.onclick = soon ? () => toast(`${text}　即將推出`) : (onclick ?? (() => own?.toggle()));
        sections.get(group).append(el);
        const handle = {
            el,
            setActive: (on) => el.setAttribute('aria-pressed', String(on)),
            setDisabled: (on) => { el.disabled = on; },
        };
        own?.link(handle);
        return handle;
    }

    // One panel at a time: at the right on wide screens, a sheet above the dock on phones.
    // { id, title, content, onopen, onclose } → { el, body, open(), close(), toggle(), isOpen, setTitle(…) }
    function addPanel({ id, title, content = [], onopen, onclose }) {
        const heading = h('h2', {}, title);
        const body = h('div', { class: 'panel-body' }, content);
        const el = h(
            'article',
            { class: 'card panel', 'data-panel': id, 'aria-label': title, hidden: true },
            h('div', { class: 'panel-head' }, heading, button('', () => close(), { icon: 'close', title: '關閉' })),
            body,
        );
        side.append(el);
        const links = [];
        const handle = {
            id, el, body, open, close,
            toggle: () => (panel === handle ? close() : open()),
            link: (key) => links.push(key),
            setTitle: (...nodes) => heading.replaceChildren(...nodes),
            get isOpen() { return panel === handle; },
        };
        function open() {
            if (panel === handle) return;
            panel?.close();
            panel = handle;
            el.hidden = false;
            document.body.classList.add('has-panel');
            for (const key of links) key.setActive(true);
            onopen?.();
            layout();
            bus.emit('panel', id);
        }
        function close() {
            if (panel !== handle) return;
            panel = null;
            el.hidden = true;
            document.body.classList.remove('has-panel');
            for (const key of links) key.setActive(false);
            onclose?.();
            layout();
            bus.emit('panel', null);
        }
        return handle;
    }

    // A strip of controls over the dock for the feature in use, one at a time.
    // { id, label, content, onopen, onclose } → { el, open(), close(), toggle(), isOpen }
    function addBar({ id, label: text, content = [], onopen, onclose }) {
        const el = h('div', { class: 'bar-body', 'data-bar': id, role: 'group', 'aria-label': text }, content);
        const links = [];
        const handle = {
            id, el, open, close,
            toggle: () => (bar === handle ? close() : open()),
            link: (key) => links.push(key),
            get isOpen() { return bar === handle; },
        };
        function open() {
            if (bar === handle) return;
            bar?.close();
            bar = handle;
            barBox.replaceChildren(el);
            barBox.hidden = false;
            for (const key of links) key.setActive(true);
            layout();
            onopen?.();
        }
        function close() {
            if (bar !== handle) return;
            bar = null;
            barBox.hidden = true;
            for (const key of links) key.setActive(false);
            layout();
            onclose?.();
        }
        return handle;
    }

    // One legend at a time. items: [{ color, label, shape: 'circle' | 'diamond' | 'square', count, onclick, active }]
    let legendOwner = null;
    const legend = {
        set(id, items) {
            legendOwner = id;
            legendBox.replaceChildren(
                ...items.map(({ color, label: text, shape = 'circle', count, onclick, active }) =>
                    h(
                        onclick ? 'button' : 'span',
                        { class: 'legend-item', type: onclick ? 'button' : null, onclick, 'aria-pressed': active === undefined ? null : String(active) },
                        h('i', { class: shape, style: `--swatch: ${color}` }),
                        text,
                        count === undefined ? null : h('b', {}, String(count)),
                    ),
                ),
            );
            legendBox.hidden = !items.length;
        },
        clear(id) {
            if (id !== legendOwner) return;
            legendOwner = null;
            legendBox.hidden = true;
        },
    };

    function toast(text, { icon: name = 'check', duration = 2400 } = {}) {
        clearTimeout(toastTimer);
        toastBox.replaceChildren(icon(name), h('span', {}, text));
        toastBox.hidden = false;
        toastTimer = setTimeout(() => { toastBox.hidden = true; }, duration);
    }

    function toggle() {
        hidden = !hidden;
        document.body.classList.toggle('ui-hidden', hidden);
        hide.title = hidden ? '顯示介面（H）' : '隱藏介面（H）';
        hide.setAttribute('aria-label', hide.title);
        layout();
        bus.emit('ui', !hidden);
    }
    input.guard(() => {
        if (!hidden) return false;
        toggle();
        return true;
    });
    input.shortcut('KeyH', () => toggle());
    // Escape steps back once: interface, mode, panel, strip.
    input.shortcut('Escape', () => {
        if (hidden) toggle();
        else if (modes.current) modes.exit();
        else if (panel) panel.close();
        else if (bar) bar.close();
        else return false;
    });

    // The preset views from meta.json.
    const keys = view.presets.map(({ id, label: text }) => button(text, () => view.go(id), { pressed: 'false' }));
    const views = addBar({ id: 'views', label: '視角', content: h('div', { class: 'choice' }, keys) });
    const viewKey = addDock({
        id: 'view',
        group: 'scene',
        label: '視角',
        order: -1,
        onclick() {
            // Leaving a mode is the first thing expected from a button that shows the building.
            while (modes.current) modes.exit();
            views.toggle();
        },
    });
    views.link(viewKey);
    function markView({ view: id, cam }) {
        view.presets.forEach((preset, i) => keys[i].setAttribute('aria-pressed', String(!cam && preset.id === id)));
    }

    bus.on('resize', layout);
    // Style sheets may react to the mode, [data-mode='free'], and to a tool, [data-tool='measure'].
    bus.on('mode', (id) => {
        for (const [name, value] of [['mode', id], ['tool', modes.tool]]) {
            if (value) document.body.dataset[name] = value;
            else delete document.body.dataset[name];
        }
    });
    return {
        host, header, legend, toast, label, markView, layout, views, reserve, reserved,
        dock: { add: addDock },
        panel: addPanel,
        bar: addBar,
        toggle,
        end: row.lastElementChild,
        get hidden() { return hidden; },
        get openPanel() { return panel?.id ?? null; },
    };
}
