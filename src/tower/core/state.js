// A flat key/value store. Every key can travel in the address bar, so a link restores the screen.
const codecs = {
    number: { parse: Number, format: String, valid: Number.isFinite },
    boolean: { parse: (text) => text === '1', format: (value) => (value ? '1' : '0') },
    string: { parse: String, format: String },
    object: { parse: JSON.parse, format: JSON.stringify },
};

export function createState(bus, search = location.search) {
    const keys = new Map();
    const values = new Map();
    const incoming = new URLSearchParams(search);
    // Features install in any order: a value set before its key exists waits here.
    const early = new Map();
    let ready = false;
    let timer;

    // options: { initial, url, parse, format, always }
    // url: query name (defaults to the key, false keeps the key out of links).
    // always: write it into links even when it still holds the initial value.
    function define(key, options = {}) {
        if (keys.has(key)) throw new Error(`State key "${key}" is already defined`);
        const { initial = null, url = key, always = false } = options;
        const codec = codecs[initial === null ? 'string' : typeof initial];
        const definition = {
            initial,
            url,
            always,
            valid: codec.valid,
            parse: options.parse ?? codec.parse,
            format: options.format ?? codec.format,
        };
        keys.set(key, definition);
        values.set(key, early.has(key) ? early.get(key) : read(definition, incoming));
        early.delete(key);
        bus.emit('state:' + key, values.get(key));
        return values.get(key);
    }
    // A broken link must never stop the page from opening.
    function read({ url, parse, valid, initial }, query) {
        if (!url || !query.has(url)) return initial;
        try {
            const value = parse(query.get(url));
            return value === undefined || (valid && !valid(value)) ? initial : value;
        } catch {
            return initial;
        }
    }
    function get(key) {
        return values.get(key);
    }
    function set(key, value) {
        if (!keys.has(key)) {
            early.set(key, value);
            if (ready) console.warn(`State key "${key}" is not defined`);
            return;
        }
        const old = values.get(key);
        if (Object.is(old, value)) return;
        values.set(key, value);
        bus.emit('state:' + key, value);
        bus.emit('state', { key, value, old });
        // Browsers limit how often the address may change.
        clearTimeout(timer);
        timer = setTimeout(() => history.replaceState(history.state, '', url()), 400);
    }
    // fn(value) on every change, and once right away unless { now: false }. The key may be
    // defined later, which then counts as the first change. A listener that sets the key again
    // leaves nobody with the older value.
    function watch(key, fn, { now = true } = {}) {
        if (now && keys.has(key)) fn(values.get(key));
        return bus.on('state:' + key, () => fn(values.get(key)));
    }
    function url() {
        const query = new URLSearchParams(location.search);
        for (const [key, { initial, url: name, always, format }] of keys) {
            if (!name) continue;
            const value = values.get(key);
            if (value === null || (!always && Object.is(value, initial))) query.delete(name);
            else query.set(name, format(value));
        }
        const text = query.toString().replaceAll('%2C', ',').replaceAll('%3A', ':');
        return location.origin + location.pathname + (text ? '?' + text : '') + location.hash;
    }
    const snapshot = () => Object.fromEntries(values);
    function apply(next) {
        for (const [key, value] of Object.entries(next)) if (keys.has(key)) set(key, value);
    }
    bus.on('ready', () => {
        ready = true;
        for (const key of early.keys()) console.warn(`State key "${key}" is not defined`);
    });
    return { define, get, set, watch, url, snapshot, apply };
}
