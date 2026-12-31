import { createCatalog } from './catalog.js';
import { createCommands } from './commands.js';
import { beat, createEnd, mirrored } from './protocol.js';

const pace = 125; // milliseconds at least between two reports of what has changed
const away = 3 * beat; // of silence until a remote is forgotten

// The end of the line at the screen: tells the remotes what it shows and does what they ask for.
// `ways` are the transports to listen on. Without a remote it does nothing at all.
export function createHost(app, { room, ways, onremotes }) {
    const { modes, state, ui } = app;
    const remotes = new Map(); // name → { end, seen }
    let ends = [];
    let commands = null;
    let catalog = null;
    let number = 0;
    let sent = {};
    let sentNow = '';
    let timer = 0;

    /* What the screen shows */

    // The feature that has the picture, by the name of its key.
    function feature() {
        const on = (key) => state.get(key);
        if (on('tour')) return 'tour';
        if (on('ar')) return 'ar';
        if (ui.openPanel === 'share') return 'share';
        if (modes.isOn('measure')) return 'measure';
        for (const id of ['outlook', 'interior', 'parking', 'sunhours']) if (on(id)) return id;
        if (on('xray')) return 'structure';
        if (on('explode') || on('level') !== '' || on('basement')) return 'floors';
        if (on('route')) return 'routes';
        if (on('amenity')) return 'amenities';
        if (modes.isOn('free')) return 'free';
        return on('status') ? 'status' : 'view';
    }
    const now = () => {
        const { rise, set } = app.light.daylight();
        return {
            feature: feature(),
            loop: document.body.dataset.tour === 'loop',
            still: !state.get('cam'), // The camera stands where `view` says
            sun: [rise, set],
            today: app.light.now().date,
            picks: commands.picks(),
            voice: !!app.hasVoice?.(),
        };
    };
    const read = () => Object.fromEntries(mirrored.map((key) => [key, key === 'time' ? Math.round(state.get(key)) : state.get(key)]).filter(([, value]) => value !== undefined));

    /* Reports */

    const tell = (type, fields) => { for (const end of new Set([...remotes.values()].map((one) => one.end))) end.send(type, fields); };
    function changed() {
        if (remotes.size) timer ||= setTimeout(report, pace);
    }
    function report() {
        clearTimeout(timer);
        timer = 0;
        if (!remotes.size) return;
        const all = read();
        const part = Object.fromEntries(Object.entries(all).filter(([key, value]) => !Object.is(value, sent[key])));
        const next = now();
        const text = JSON.stringify(next);
        if (!Object.keys(part).length && text === sentNow) return;
        sent = all;
        sentNow = text;
        number++;
        tell('state', { n: number, state: part, now: next });
    }

    /* Remotes */

    let sweep = 0;
    function count() {
        onremotes(remotes.size);
        if (remotes.size) sweep ||= setInterval(() => {
            for (const [name, { seen }] of remotes) if (performance.now() - seen > away) leave(name);
        }, beat);
        else {
            clearInterval(sweep);
            sweep = 0;
            commands?.stop();
        }
    }
    function leave(name) {
        if (remotes.delete(name)) count();
    }
    async function greet(end, from) {
        catalog ??= createCatalog(app);
        const lists = await catalog;
        commands ??= createCommands(app, lists);
        if (!ends.includes(end)) return;
        // Everybody else first gets what this one is about to hear.
        report();
        const fresh = !remotes.has(from);
        remotes.set(from, { end, seen: performance.now() });
        if (remotes.size === 1) [sent, sentNow] = [read(), JSON.stringify(now())];
        end.send('state', { to: from, full: true, n: number, state: read(), now: now(), catalog: lists });
        if (fresh) count();
    }
    function receive(end, { type, from, id, ...message }) {
        if (type === 'bye') return leave(from);
        if (type === 'hello') return void greet(end, from);
        const remote = remotes.get(from);
        // Somebody who was away for too long starts again with a hello.
        if (!remote) return;
        remote.seen = performance.now();
        const answer = () => end.send('ack', { to: from, id, n: number });
        if (type === 'ping') answer();
        if (type !== 'do') return;
        app.emit('remote:touch', from);
        try {
            commands.run(message, () => {
                report();
                answer();
            });
        } catch (error) {
            console.error('A command from the remote failed', error);
        }
    }

    // A code for each pairing. A new one leaves the old remotes behind.
    function open(code) {
        close();
        ends = ways.map((way) => {
            const end = createEnd({ room: code, open: way, onmessage: (message) => receive(end, message) });
            return end;
        });
    }
    function close() {
        tell('bye');
        for (const end of ends) end.close();
        ends = [];
        remotes.clear();
        count();
    }

    app.on('state', ({ key }) => { if (key === 'cam' || mirrored.includes(key)) changed(); });
    for (const name of ['mode', 'panel', 'tour:step', 'tour:voice']) app.on(name, changed);
    new MutationObserver(changed).observe(ui.host.querySelector('.bar'), { childList: true, subtree: true, attributeFilter: ['aria-pressed', 'hidden'] });
    window.addEventListener('pagehide', () => tell('bye'));
    open(room);
    return { open, get remotes() { return remotes.size; } };
}
