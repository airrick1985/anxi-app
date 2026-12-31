import { beat, createEnd, patience } from './protocol.js';

const trust = 1200; // milliseconds that a value of ours counts before the screen has confirmed it
const pace = 80; // milliseconds at least between two values of the same slider
const again = 2000; // milliseconds between two attempts to find the screen

// The end of the line at the remote: a copy of what the screen shows, and the way to change it.
// onchange() after every change of anything.
export function createLink({ room, open, onchange }) {
    const link = {
        status: 'joining', // 'on', 'off'
        busy: false, // something is on its way
        state: {}, now: null, catalog: null,
    };
    let screen = null; // its name for this visit
    let number = 0;
    let base = {}; // as the screen has told it
    const ours = new Map(); // key → { value, until }, not confirmed yet
    const waiting = new Map(); // id of a message → when it went out
    let next = 0;
    let asked = 0;
    let settle = 0;

    const end = createEnd({ room, open, onmessage: receive, onopen: hello, onclose: lost });

    function publish() {
        const time = performance.now();
        for (const [key, { value, until }] of ours) if (until < time || Object.is(base[key], value)) ours.delete(key);
        link.state = { ...base, ...Object.fromEntries([...ours].map(([key, { value }]) => [key, value])) };
        link.busy = [...waiting.values()].some(({ command }) => command);
        onchange();
    }
    function hello() {
        asked = performance.now();
        end.send('hello');
    }
    function lost() {
        waiting.clear();
        ours.clear();
        if (link.status === 'off') return;
        link.status = 'off';
        publish();
    }
    function receive({ type, from, ...message }) {
        // While one screen answers, no other is heard.
        if (link.status === 'on' && from !== screen) return;
        if (type === 'bye') return from === screen && lost();
        if (type === 'state' && message.full) {
            screen = from;
            link.status = 'on';
            link.catalog = message.catalog;
            base = {};
            waiting.clear();
        } else if (link.status !== 'on') return;
        if (type === 'state') {
            if (!message.full && message.n !== number + 1) return hello();
            number = message.n;
            base = { ...base, ...message.state };
            link.now = message.now;
        }
        if (type === 'ack') {
            waiting.delete(message.id);
            // The last report got lost on the way.
            if (message.n !== number) hello();
        }
        publish();
    }

    function post(type, fields) {
        const id = ++next;
        waiting.set(id, { since: performance.now(), command: type === 'do' });
        end.send(type, { id, ...fields });
        return id;
    }
    function act(command) {
        if (link.status !== 'on') return;
        post('do', command);
        publish();
    }

    /* Values of a slider: the newest one, a few times a second */

    const late = new Map(); // key → { value, timer }
    function set(changes, { smooth = false } = {}) {
        if (link.status !== 'on') return;
        const until = performance.now() + trust;
        for (const [key, value] of Object.entries(changes)) ours.set(key, { value, until });
        clearTimeout(settle);
        settle = setTimeout(publish, trust + 20);
        if (!smooth) return act({ set: changes });
        for (const [key, value] of Object.entries(changes)) {
            const one = late.get(key);
            if (one) {
                one.value = value;
                one.fresh = true;
                continue;
            }
            const mine = { value, fresh: false };
            late.set(key, mine);
            act({ set: { [key]: value } });
            const flush = () => {
                if (!mine.fresh) return late.delete(key);
                mine.fresh = false;
                act({ set: { [key]: mine.value } });
                setTimeout(flush, pace);
            };
            setTimeout(flush, pace);
        }
        publish();
    }

    /* Is anybody there? */

    let pinged = 0;
    function check() {
        const time = performance.now();
        if (link.status !== 'on') {
            if (time - asked > again) hello();
            if (link.status === 'joining' && time > patience) lost();
            return;
        }
        for (const { since } of waiting.values()) if (time - since > patience) return lost();
        if (time - pinged < beat) return;
        pinged = time;
        post('ping');
    }
    const timer = setInterval(check, 250);
    // A tablet that wakes up has not been listening.
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        waiting.clear();
        hello();
    });
    const bye = () => end.send('bye');
    window.addEventListener('pagehide', bye);

    return Object.assign(link, {
        me: end.me, act, set, hello,
        get screen() { return screen; },
        close() {
            clearInterval(timer);
            bye();
            end.close();
        },
    });
}
