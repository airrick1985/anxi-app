// What keeps the page fit for a public screen: it stays in place under any gesture, the pointer
// gets out of the picture, and the screen stays on.

// The page is one picture. Only lists scroll, and nothing is zoomed, dragged or marked.
export function guardPage() {
    const firm = { passive: false };
    const stop = (event) => event.preventDefault();
    for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dragstart']) document.addEventListener(type, stop, firm);
    document.addEventListener('touchmove', (event) => { if (event.touches.length > 1) event.preventDefault(); }, firm);
    // Two fingers on a trackpad arrive as a wheel with the control key.
    window.addEventListener('wheel', (event) => { if (event.ctrlKey) event.preventDefault(); }, firm);
    window.addEventListener('contextmenu', (event) => { if (!event.target.closest?.('input, textarea')) event.preventDefault(); });
}

export function hidePointer(seconds) {
    const { classList } = document.documentElement;
    let timer = 0;
    let moved = 0;
    function check() {
        const left = moved + seconds * 1000 - performance.now();
        timer = left > 0 ? setTimeout(check, left) : 0;
        if (!timer) classList.add('still');
    }
    function move(event) {
        if (event && event.pointerType !== 'mouse') return;
        moved = performance.now();
        if (timer) return;
        classList.remove('still');
        timer = setTimeout(check, seconds * 1000);
    }
    window.addEventListener('pointermove', move, { passive: true, capture: true });
    window.addEventListener('pointerdown', move, { passive: true, capture: true });
    move();
}

// The browser lets go of the screen whenever the page is hidden, and some want a touch first.
export function keepAwake() {
    let lock = null;
    async function hold() {
        if (lock || document.hidden || !navigator.wakeLock) return;
        try {
            lock = await navigator.wakeLock.request('screen');
            lock.addEventListener('release', () => { lock = null; });
        } catch {
            lock = null;
        }
    }
    for (const type of ['visibilitychange', 'pointerdown', 'keydown']) document.addEventListener(type, hold, { passive: true });
    hold();
}
