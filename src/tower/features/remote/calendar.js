import { button, h } from '../../ui/dom.js';
import { createKeys } from './keys.js';

const pad = (n) => String(n).padStart(2, '0');

// One month to choose a day from, over the page. open('2026-12-30', '2026-12-30')
export function createCalendar(onpick) {
    let year = 2026;
    let month = 0;
    let chosen = '';
    let today = '';
    const title = h('h2', {});
    const step = (by) => () => {
        month += by;
        year += Math.floor(month / 12);
        month = (month + 12) % 12;
        render();
    };
    const days = createKeys({ style: 'calendar-days' });
    const now = button('今天', () => pick(today), { class: 'pad-key' });
    const box = h('div', { class: 'card calendar', role: 'dialog', 'aria-label': '日期' },
        h('div', { class: 'calendar-head' },
            button('', step(-1), { icon: 'left', title: '上個月', class: 'pad-key' }), title, button('', step(1), { icon: 'right', title: '下個月', class: 'pad-key' })),
        h('div', { class: 'calendar-names', 'aria-hidden': 'true' }, [...'日一二三四五六'].map((name) => h('span', {}, name))),
        days.el,
        h('div', { class: 'calendar-foot' }, now, button('關閉', close, { class: 'pad-key' })));
    const el = h('div', { class: 'calendar-sheet', hidden: true, onclick: (event) => { if (event.target === el) close(); } }, box);

    function pick(date) {
        close();
        onpick(date);
    }
    function close() {
        el.hidden = true;
    }
    function render() {
        title.textContent = `${year} 年 ${month + 1} 月`;
        const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        const keys = Array.from({ length: count }, (_, i) => {
            const date = `${year}-${pad(month + 1)}-${pad(i + 1)}`;
            return { label: String(i + 1), on: date === chosen, press: () => pick(date) };
        });
        days.render({ keys, columns: 7 });
        days.el.firstElementChild.style.gridColumnStart = new Date(Date.UTC(year, month, 1)).getUTCDay() + 1;
    }
    return {
        el, close,
        open(date, current) {
            [chosen, today] = [date, current];
            year = Number(date.slice(0, 4));
            month = Number(date.slice(5, 7)) - 1;
            render();
            el.hidden = false;
        },
    };
}
