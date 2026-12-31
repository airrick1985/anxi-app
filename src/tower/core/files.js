// Everything in the data folder. A file that does not exist yet simply has no address.
const files = import.meta.glob('../taozhu/*.{glb,json,webp,jpg,png,ktx2}', { query: '?url', import: 'default', eager: true });

export const asset = (name) => files[`../taozhu/${name}`] ?? null;

// Every file is fetched once, everybody gets a copy of their own.
const texts = new Map();
async function fetchText(name, address) {
    const response = await fetch(address);
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response.text();
}
export async function loadJson(name) {
    const address = asset(name);
    if (!address) return null;
    if (!texts.has(name)) texts.set(name, fetchText(name, address));
    try {
        return JSON.parse(await texts.get(name));
    } catch (error) {
        texts.delete(name);
        throw error;
    }
}
// Also those that nobody has asked for yet.
export const loadAllJson = () => Promise.allSettled(Object.keys(files).filter((path) => path.endsWith('.json')).map((path) => loadJson(path.split('/').pop())));
