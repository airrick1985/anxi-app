// Who has the scene. Without a mode the visitor simply orbits. A mode takes the scene over, one at
// a time. A tool lies over the scene as it is, or over the modes named in its `over`, and has the
// taps and the gestures first. One tool at a time.
export function createModes(bus) {
    const modes = new Map();
    let base = null;
    let tool = null;

    // spec: {
    //   enter(options), exit(),
    //   tap(hit, event)      a tap on the canvas, instead of the 'tap' event
    //   controls: { down, move, up, wheel, key }   raw input, instead of the orbit camera
    //   over: [ids]          makes it a tool that works together with these modes
    // }
    function define(id, spec) {
        if (modes.has(id)) throw new Error(`Mode "${id}" is already defined`);
        modes.set(id, { id, ...spec });
    }
    const current = () => (base ?? tool)?.id ?? null;
    function endTool() {
        const previous = tool;
        tool = null;
        previous?.exit?.();
    }
    function endBase() {
        const previous = base;
        base = null;
        previous?.exit?.();
    }
    function enter(id, options) {
        const next = modes.get(id);
        if (!next) throw new Error(`Mode "${id}" is not defined`);
        if (next === base || next === tool) return;
        if (next.over) {
            const previous = tool;
            const under = base && !next.over.includes(base.id) ? base : null;
            // Whoever ends finds its successor in `current`.
            tool = next;
            previous?.exit?.();
            if (under && base === under) endBase();
        } else {
            const previous = base;
            const lost = tool && !tool.over.includes(id);
            base = next;
            if (lost) endTool();
            previous?.exit?.();
        }
        next.enter?.(options);
        bus.emit('mode', current());
    }
    // Without an id the topmost ends.
    function exit(id = (tool ?? base)?.id) {
        if (!id || (tool?.id !== id && base?.id !== id)) return;
        if (tool?.id === id) endTool();
        else endBase();
        bus.emit('mode', current());
    }
    const isOn = (id) => base?.id === id || tool?.id === id;
    const toggle = (id, options) => (isOn(id) ? exit(id) : enter(id, options));
    return {
        define, enter, exit, toggle, isOn,
        // The mode, or the tool where it is alone.
        get current() { return current(); },
        get tool() { return tool?.id ?? null; },
        // Whose taps and gestures count.
        get spec() { return tool ?? base; },
    };
}
