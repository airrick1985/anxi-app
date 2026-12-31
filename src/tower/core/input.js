// Pointer, wheel and keyboard on the canvas: gestures for the orbit camera or the current
// mode, and taps that stay clear of drags.
export function createInput({ stage, view, modes, bus, pick }) {
    const { canvas, size } = stage;
    const pointers = new Map();
    const shortcuts = new Map();
    let tap = null;
    let lastTap = null;
    let hovering = null;
    let flick = { x: 0, y: 0, time: 0 };

    const between = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const controls = () => modes.spec?.controls;
    // A drag across the shorter side of the screen turns the model half way round.
    const degrees = () => 180 / Math.min(size.width, size.height);

    canvas.addEventListener('pointerdown', (event) => {
        canvas.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, event);
        tap = pointers.size === 1 && event.button === 0 ? event : null;
        flick = { x: 0, y: 0, time: 0 };
        controls()?.down?.(event);
    });
    canvas.addEventListener('pointermove', (event) => {
        if (tap && between(tap, event) > (event.pointerType === 'mouse' ? 5 : 10)) tap = null;
        const last = pointers.get(event.pointerId);
        if (!last) {
            if (event.pointerType === 'mouse' && bus.has('hover')) hover(event);
            return;
        }
        if (tap) return;
        const own = controls();
        if (own) own.move?.(event);
        else drag(event, last);
        pointers.set(event.pointerId, event);
    });
    function drag(event, last) {
        const dx = event.clientX - last.clientX;
        const dy = event.clientY - last.clientY;
        let other = null;
        for (const p of pointers.values()) if (p !== last) other = p;
        if (other) {
            view.zoom(Math.max(10, between(last, other)) / Math.max(10, between(event, other)), 26);
            view.pan(dx / 2, dy / 2);
        } else if (event.shiftKey || event.buttons & 6) {
            view.pan(dx, dy);
        } else {
            const k = degrees();
            view.rotate(dx * k, dy * k * 0.7);
            const dt = Math.max(1, event.timeStamp - last.timeStamp);
            flick = { x: (dx * k) / dt, y: (dy * k * 0.7) / dt, time: event.timeStamp };
        }
    }
    function release(event) {
        if (!pointers.delete(event.pointerId)) return;
        controls()?.up?.(event);
        if (event.type !== 'pointerup') {
            tap = null;
            return;
        }
        if (tap && event.timeStamp - tap.timeStamp < 500) tapped(event);
        // Let the model coast after a quick drag.
        else if (!controls() && !pointers.size && event.timeStamp - flick.time < 40)
            view.rotate(flick.x * 160, flick.y * 160, 5);
        tap = null;
    }
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    // fn() → true takes the tap away from everything else.
    const guards = [];
    function tapped(event) {
        for (const fn of guards) if (fn(event)) return;
        const double = lastTap && event.timeStamp - lastTap.timeStamp < 350 && between(event, lastTap) < 24;
        lastTap = double ? null : event;
        const { spec } = modes;
        const wanted = spec?.tap || bus.has('tap') || double;
        const hit = wanted ? pick(event.clientX, event.clientY) : null;
        if (double) {
            if (!spec?.controls && hit) view.focus(hit.point);
            bus.emit('doubletap', { event, hit });
        } else if (spec?.tap) spec.tap(hit, event);
        else bus.emit('tap', { event, hit });
    }
    // At most once per frame, and only while someone listens.
    function hover(event) {
        if (!hovering) {
            requestAnimationFrame(() => {
                const { clientX, clientY } = hovering;
                const over = hovering;
                hovering = null;
                if (!pointers.size) bus.emit('hover', { event: over, hit: pick(clientX, clientY) });
            });
        }
        hovering = event;
    }
    canvas.addEventListener('pointerleave', (event) => {
        if (!pointers.size) bus.emit('hover', { event, hit: null });
    });
    canvas.addEventListener(
        'wheel',
        (event) => {
            event.preventDefault();
            const own = controls();
            if (own) {
                own.wheel?.(event);
                return;
            }
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
            const delta = Math.max(-240, Math.min(240, event.deltaY * unit));
            view.zoom(Math.exp(delta * (event.ctrlKey ? 0.009 : 0.0016)));
        },
        { passive: false },
    );
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    // code as in KeyboardEvent.code. The latest registration for a key is asked first and
    // passes it on by returning false.
    function shortcut(code, fn) {
        if (!shortcuts.has(code)) shortcuts.set(code, []);
        shortcuts.get(code).unshift(fn);
    }
    window.addEventListener('keydown', (event) => {
        if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
        const typing = event.target.closest?.('input, textarea, select, [contenteditable]');
        if (typing && event.code !== 'Escape') return;
        if (event.code !== 'Escape' && controls()?.key?.(event)) {
            event.preventDefault();
            return;
        }
        for (const fn of shortcuts.get(event.code) ?? [])
            if (fn(event) !== false) {
                event.preventDefault();
                return;
            }
    });
    const orbiting = (fn) => () => (controls() ? false : void fn());
    shortcut('ArrowLeft', orbiting(() => view.rotate(9, 0, 8)));
    shortcut('ArrowRight', orbiting(() => view.rotate(-9, 0, 8)));
    shortcut('ArrowUp', orbiting(() => view.rotate(0, 6, 8)));
    shortcut('ArrowDown', orbiting(() => view.rotate(0, -6, 8)));
    shortcut('Equal', orbiting(() => view.zoom(0.85)));
    shortcut('Minus', orbiting(() => view.zoom(1 / 0.85)));

    return { shortcut, guard: (fn) => guards.push(fn) };
}
