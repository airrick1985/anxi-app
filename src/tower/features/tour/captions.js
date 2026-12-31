import { h } from '../../ui/dom.js';

const pace = 4; // characters a second at most
const least = 4; // seconds for the shortest line
export const lead = 0.5; // seconds from the start of a step to its first words
const { max } = Math;

const plain = (text) => text.replaceAll('\n', '');
const need = (text) => max(least, plain(text).length / pace);

// When each line of a step comes up: [{ text, at, need }], seconds into the step. A line starts at
// its own `at`, otherwise as soon as the one before has been read, or said by a voice that speaks
// for `spoken` seconds in all.
export function schedule(lines = [], spoken = 0) {
    const list = lines.map((line) => (typeof line === 'string' ? { text: line } : line));
    const letters = list.reduce((sum, { text }) => sum + plain(text).length, 0);
    let next = lead;
    return list.map(({ text, at = next }) => {
        next = at + (spoken ? (spoken * plain(text).length) / letters : need(text));
        return { text, at, need: need(text) };
    });
}

// The box over the strip. show(schedule, seconds) at the start of a step or when its times have
// changed, tick(seconds) while it runs.
export function createCaptions() {
    const el = h('p', { class: 'dark tour-caption', 'aria-live': 'polite', hidden: true });
    let list = [];
    let at = -1;
    let shown = '';
    function put(i) {
        at = i;
        const text = list[i]?.text ?? '';
        if (text === shown) return;
        shown = text;
        el.hidden = !text;
        if (!text) return;
        el.replaceChildren(...text.split('\n').map((line) => h('span', {}, line)));
        // Fades in again, also from one line to the next.
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = '';
    }
    const last = (time) => list.findLastIndex((line) => time >= line.at);
    return {
        el,
        show(next, time = 0) {
            list = next;
            put(last(time));
        },
        tick(time) {
            if (at + 1 < list.length && time >= list[at + 1].at) put(last(time));
        },
    };
}
