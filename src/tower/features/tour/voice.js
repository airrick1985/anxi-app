// The spoken lines, one file for each step: taozhu/voice/<step id>.mp3. There may be none.
const files = import.meta.glob('../../taozhu/voice/*.mp3', { query: '?url', import: 'default', eager: true });
const sounds = Object.entries(files).map(([path, address]) => [path.split('/').pop().slice(0, -4), address]);
const fade = 0.14; // seconds
const { max } = Math;

// null when there is no file. Everything is fetched and decoded at the start, so that a sound
// begins with its caption and a stand does without a network. onready() when there is something to
// hear, onwake() when the browser allows sound at last, which takes a touch of the page. Times are
// seconds in the file, `rate` is the speed.
export function createVoice({ rate = 1, onready, onwake } = {}) {
    if (!sounds.length) return null;
    const buffers = new Map();
    let context = null;
    let playing = null; // { id, source, gain, begun, from }

    const decoder = new OfflineAudioContext(1, 1, 44100);
    Promise.allSettled(sounds.map(async ([id, address]) => {
        const response = await fetch(address);
        if (!response.ok) throw new Error(`${id}.mp3: ${response.status}`);
        buffers.set(id, await decoder.decodeAudioData(await response.arrayBuffer()));
    })).then((results) => {
        for (const { reason } of results) if (reason) console.error('A voice file could not be loaded', reason);
        if (buffers.size) onready?.();
    });

    function wake() {
        if (!context) {
            context = new AudioContext();
            context.onstatechange = () => { if (context.state === 'running') onwake?.(); };
            const touch = () => { if (context.state !== 'running') context.resume(); };
            for (const type of ['pointerup', 'keydown']) window.addEventListener(type, touch, { capture: true, passive: true });
        }
        if (context.state !== 'running') context.resume();
        return context.state === 'running';
    }
    function stop() {
        if (!playing) return;
        const { source, gain } = playing;
        const now = context.currentTime;
        playing = null;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + fade);
        source.stop(now + fade);
    }
    // Nothing happens when the file is missing or shorter than that.
    function play(id, from = 0) {
        stop();
        const buffer = buffers.get(id);
        if (!buffer || from >= buffer.duration || !wake()) return;
        const source = context.createBufferSource();
        const gain = context.createGain();
        const mine = { id, source, gain, begun: context.currentTime, from: max(0, from) };
        source.buffer = buffer;
        source.playbackRate.value = rate;
        source.connect(gain).connect(context.destination);
        gain.gain.setValueAtTime(0, mine.begun);
        gain.gain.linearRampToValueAtTime(1, mine.begun + fade);
        source.start(mine.begun, mine.from);
        source.onended = () => { if (playing === mine) playing = null; };
        playing = mine;
    }
    return {
        play, stop,
        get ready() { return buffers.size > 0; },
        // 0 without a file.
        length: (id) => buffers.get(id)?.duration ?? 0,
        // How far the file of a step has been heard, null while it is silent.
        heard: (id) => (playing?.id === id ? playing.from + (context.currentTime - playing.begun) * rate : null),
    };
}
