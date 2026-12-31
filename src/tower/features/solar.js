import { button, choice, h, icon, slider } from '../ui/dom.js';
import './solar.css';

const dayMs = 86400000;
const directions = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const lapse = 18; // seconds for one day

export default {
    id: 'solar',
    install(app) {
        const { light, state, ui } = app;
        const wash = matchMedia('(max-width: 720px)');

        // Always on screen: the moment shown, a slider for the day, and the time lapse.
        const day = h('span', {});
        const time = h('b', { class: 'value' });
        const moment = h('button', { type: 'button', class: 'solar-moment', title: '日照', onclick: () => panel.toggle() }, icon('sunset'), day, time);
        const quick = slider({ max: 1439, step: 5, label: '時間', oninput: pick });
        const play = button('', toggleLapse, { icon: 'play', title: '一日縮時' });
        ui.header.append(moment, h('div', { class: 'solar-quick' }, quick.el), play);

        const date = h('input', { type: 'date', class: 'solar-date', 'aria-label': '日期', min: '1901-01-01', max: '2099-12-31' });
        const yearly = slider({ max: 364, label: '一年中的日期', oninput: pickDay });
        const hourly = slider({ max: 1439, step: 5, label: '時間', oninput: pick });
        const hour = h('b', { class: 'value' });
        const [rise, set, azimuth, elevation] = ['日出', '日落', '方位', '高度'].map((name) => {
            const value = h('dd', {});
            return { value, row: h('div', {}, h('dt', {}, name), value) };
        });
        const moments = { day: () => 600, dusk: () => (light.daylight().set ?? 1080) - 20, night: () => 1200, late: () => 120 };
        const times = choice(
            [['day', '日景'], ['dusk', '黃昏'], ['night', '夜景'], ['late', '深夜'], ['now', '現在']],
            (id) => {
                const now = id === 'now' && light.now();
                if (now) light.set({ date: now.date });
                glide(now ? now.minute : moments[id]());
            },
            { label: '時段' },
        );
        const solstices = choice(
            [['03-20', '春分'], ['06-21', '夏至'], ['09-23', '秋分'], ['12-21', '冬至']],
            (text) => light.set({ date: light.date.slice(0, 5) + text }),
            { label: '節氣' },
        );
        const lapseKey = button('一日縮時', toggleLapse, { icon: 'play', class: 'primary' });
        // The map of the hours of direct sun, see sunhours.js. It needs a day but no hour.
        const hoursKey = button('日照時數', () => {
            state.set('sunhours', !state.get('sunhours'));
            if (wash.matches) panel.close(); // The sheet would cover the building
        }, { icon: 'solar', pressed: 'false' });
        const hourOnly = [times.el, h('div', { class: 'line' }, h('span', { class: 'name' }, '時間'), hourly.el, hour), lapseKey];
        const panel = ui.panel({
            id: 'solar',
            title: '日照',
            content: [
                ...hourOnly.slice(0, 2),
                h('div', {},
                    h('div', { class: 'line' }, h('span', { class: 'name' }, '日期'), date),
                    yearly.el,
                ),
                solstices.el,
                h('dl', { class: 'facts solar-facts' }, rise.row, set.row, azimuth.row, elevation.row),
                h('div', { class: 'solar-actions' }, lapseKey, hoursKey),
            ],
        });
        ui.dock.add({ id: 'solar', group: 'scene', label: '日照', order: 1, panel });

        let stop = null;
        let glideStop = null;
        function halt() {
            glideStop?.();
            glideStop = null;
        }
        function pick(minute) {
            halt();
            stopLapse();
            light.set({ minute });
        }
        // Move the sun to a time of day the short way instead of jumping.
        function glide(minute) {
            halt();
            stopLapse();
            const from = light.minute;
            const way = ((((minute - from) % 1440) + 2160) % 1440) - 720;
            let t = 0;
            glideStop = app.animate((dt) => {
                t = Math.min(1, t + dt / 0.9);
                light.set({ minute: t === 1 ? minute : from + way * t * t * (3 - 2 * t) });
                if (t === 1) glideStop = null;
                return t < 1;
            });
        }
        function pickDay(value) {
            const year = light.date.slice(0, 4);
            light.set({ date: new Date(Date.UTC(year, 0, 1) + value * dayMs).toISOString().slice(0, 10) });
        }
        date.onchange = () => {
            if (date.value && date.validity.valid) light.set({ date: date.value });
            else date.value = light.date;
        };

        function showLapse(on) {
            for (const key of [play, lapseKey]) {
                key.querySelector('svg').replaceWith(icon(on ? 'pause' : 'play'));
                key.setAttribute('aria-pressed', String(on));
            }
        }
        state.define('lapse', { initial: false, url: false });
        function toggleLapse() {
            state.set('lapse', !state.get('lapse'));
        }
        function stopLapse() {
            state.set('lapse', false);
        }
        // From before sunrise to after dark, then round again until someone stops it.
        function start() {
            halt();
            const { rise: first, set: last } = light.daylight();
            const early = Math.max(0, (first ?? 240) - 50);
            const late = Math.min(1439, (last ?? 1260) + 100);
            let minute = light.minute < early || light.minute > late - 5 ? early : light.minute;
            stop = app.animate((dt) => {
                minute += (dt * (late - early)) / lapse;
                if (minute > late) minute = early;
                light.set({ minute });
            });
        }
        function end() {
            stop?.();
            stop = null;
            light.set({ minute: Math.round(light.minute) });
        }
        state.watch('lapse', (on) => {
            (on ? start : end)();
            showLapse(on);
        }, { now: false });

        let shownDate;
        let hours = false;
        function render(sun) {
            const minute = light.minute;
            const text = hours ? '直射日照' : light.clock(minute);
            if (time.textContent !== text) {
                time.textContent = hour.textContent = text;
                quick.set(minute);
                hourly.set(minute);
                for (const key of [quick.el, hourly.el]) key.setAttribute('aria-valuetext', text);
            }
            if (shownDate !== light.date + wash.matches) {
                shownDate = light.date + wash.matches;
                const [year, month, number] = light.date.split('-').map(Number);
                day.textContent = wash.matches ? `${month}/${number}` : `${month} 月 ${number} 日`;
                date.value = light.date;
                yearly.el.max = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / dayMs - 1;
                yearly.set((Date.parse(light.date) - Date.UTC(year, 0, 1)) / dayMs);
                solstices.set(light.date.slice(5));
                const { rise: first, set: last } = light.daylight();
                rise.value.textContent = first === null ? '—' : light.clock(first);
                set.value.textContent = last === null ? '—' : light.clock(last);
            }
            if (!panel.isOpen) return;
            times.set(Object.keys(moments).find((id) => Math.abs(moments[id]() - minute) < 3));
            azimuth.value.textContent = `${directions[Math.round(sun.azimuth / 45) % 8]} ${sun.azimuth.toFixed(0)}°`;
            elevation.value.textContent = `${sun.elevation.toFixed(1)}°`;
        }
        state.watch('sunhours', (on) => {
            hours = !!on;
            if (on) {
                halt();
                stopLapse();
            }
            for (const el of [...hourOnly, quick.el.parentElement, play, azimuth.row, elevation.row]) el.hidden = hours;
            hoursKey.setAttribute('aria-pressed', String(hours));
            render(light.current);
        });
        app.on('light', render);
        app.on('panel', () => render(light.current));
        wash.addEventListener('change', () => render(light.current));
        render(light.current);
    },
};
