import { button, h } from '../../ui/dom.js';

// Seven steps by their lower bound. More light is always lighter, so that it also reads in grey.
export const steps = [0, 2, 4, 6, 8, 10, 12];
export const stepOf = (hours) => steps.findLastIndex((from) => hours >= from);

export const hoursText = (value) => (Number.isFinite(value) ? `${value.toFixed(1)} 小時` : '未計算');
export const dayText = (date) => date.split('-').slice(1).map(Number).join(' 月 ') + ' 日';

export function createLegend(ui, onclose) {
    const el = h('section', { class: 'dark legend sun-legend', 'aria-label': '直射日照圖例' },
        h('div', { class: 'sun-legend-head' },
            h('b', {}, '直射日照'),
            h('span', {}, '小時'),
            button('', onclose, { icon: 'close', title: '結束日照時數' }),
        ),
        h('div', { class: 'sun-ramp' }, steps.map((from) =>
            h('span', {}, h('i', { style: `background: var(--scene-hours-${from})` }), from === 12 ? '12+' : String(from)))),
        h('div', { class: 'sun-missing' }, h('i', {}), '未計算'),
    );
    const deck = ui.host.querySelector('.deck-row');
    const bar = deck.querySelector('.bar');
    // In the place of the common legend, directly before the strip: the page's own rules for
    // narrow screens then stack the two.
    return { el, show: () => deck.insertBefore(el, bar), hide: () => el.remove() };
}
