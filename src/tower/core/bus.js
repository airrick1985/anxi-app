export function createBus() {
    const listeners = new Map();

    function on(name, fn) {
        if (!listeners.has(name)) listeners.set(name, []);
        listeners.get(name).push(fn);
        return () => off(name, fn);
    }
    // Replace the list so that a listener may remove itself while it is being called.
    function off(name, fn) {
        listeners.set(name, (listeners.get(name) ?? []).filter((other) => other !== fn));
    }
    function emit(name, data) {
        const list = listeners.get(name);
        if (!list) return;
        for (let i = 0; i < list.length; i++) list[i](data);
    }
    const has = (name) => !!listeners.get(name)?.length;
    return { on, off, emit, has };
}
