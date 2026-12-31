import { isCode, makeCode } from './protocol.js';

const store = 'tower-rooms';

function read() {
    try {
        const list = JSON.parse(localStorage.getItem(store));
        return Array.isArray(list) ? list.filter(isCode) : [];
    } catch {
        return [];
    }
}
function write(list) {
    try {
        localStorage.setItem(store, JSON.stringify(list.slice(-8)));
    } catch {
        // Without storage the code lasts until the page is loaded again.
    }
}
// Holds a code as long as this page is open: true, or false when another window has it.
const hold = (code, options = { ifAvailable: true }) => new Promise((resolve) => {
    navigator.locks.request(`tower-${code}`, options, (lock) => {
        resolve(!!lock);
        return lock ? new Promise(() => {}) : undefined;
    }).catch(() => resolve(false));
});

// The code of this screen. It stays the same when the page is loaded again, so that the tablet at
// the stand finds its way back, and no two windows ever share one.
export async function claimRoom() {
    const mine = sessionStorage.getItem(store);
    // Locks need https or localhost. Without them each window keeps to itself.
    if (!navigator.locks) return mine && isCode(mine) ? mine : newRoom();
    // The page before a reload may take a moment to let go.
    if (mine && isCode(mine) && (await hold(mine, { signal: AbortSignal.timeout(1500) }))) return mine;
    for (const code of read()) {
        if (!(await hold(code))) continue;
        sessionStorage.setItem(store, code);
        return code;
    }
    return newRoom();
}
// Another code from now on. Whoever has the old one is out.
export async function newRoom(old) {
    const code = makeCode();
    write([...read().filter((one) => one !== old), code]);
    sessionStorage.setItem(store, code);
    if (navigator.locks) await hold(code);
    return code;
}
