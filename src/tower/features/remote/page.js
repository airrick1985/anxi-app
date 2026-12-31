import { settings } from '../../settings.js';
import { cover } from '../../ui/cover.js';
import { button, h } from '../../ui/dom.js';
import { createCalendar } from './calendar.js';
import { createKeys } from './keys.js';
import { createLink } from './link.js';
import { adjusting, createPages, groups, indoors, names } from './pages.js';
import { isCode } from './protocol.js';
import { far, near } from './transports/index.js';
import './remote.css';

const number = (n) => String(n).padStart(2, '0');
const clock = (minute) => `${number(Math.floor(minute / 60))}:${number(Math.round(minute) % 60)}`;
const states = { joining: '連線中', on: '已連線', busy: '同步中', off: '離線' };

// The remote control on a tablet: tower.html?remote=<code of the screen>. It holds nothing of its
// own but the page it is on. Everything it shows is what the screen has told it.
export async function start() {
    document.documentElement.classList.add('remote-page');
    const link = createLink({
        room: settings.remote,
        open: far ?? near,
        onchange: draw,
    });
    const pages = createPages(link);
    const onhold = (code, down) => link.act({ hold: code, down });
    const grid = (options) => createKeys({ onhold, ...options });
    let page = 'view'; // whose keys the right column holds
    let feature = null; // of the screen, when last heard

    /* Header */

    const status = h('span', { class: 'remote-status', role: 'status' });
    const title = h('h1', {});
    const reset = button('重設', () => {
        page = 'view';
        link.act({ reset: true });
    }, { class: 'pad-key' });
    const retry = button('重連', () => link.hello(), { class: 'pad-key' });
    const header = h('header', { class: 'dark remote-head' },
        h('div', { class: 'remote-line' }, status, h('span', { class: 'remote-screen' }, '電視')),
        title,
        h('div', { class: 'remote-line' }, h('small', {}, '示意資料'), reset, retry));

    /* Left: every feature */

    const menu = groups.map(({ label, keys }) => ({ keys, label, pad: grid() }));
    const left = h('section', { class: 'card remote-menu', 'aria-label': '功能' }, menu.map(({ label, pad }) => h('div', {}, h('h2', {}, label), pad.el)));
    function choose(id) {
        page = id;
        // The show that runs by itself is not yet the tour for a visitor.
        if (!adjusting.includes(id) && (link.now.loop || link.now.feature !== id)) link.act({ open: id });
        draw();
    }

    /* Middle: the home, or the space in the car park */

    const floorPad = grid({ style: 'pad-floors' });
    const homePad = grid();
    const viewPad = grid();
    const homes = h('section', { class: 'card', 'aria-label': '樓層與戶別' }, h('h2', {}, '樓層'), floorPad.el, h('h2', {}, '戶別'), homePad.el, viewPad.el);
    const levelPad = grid();
    const spacePad = grid({ style: 'pad-spaces' });
    const spaces = h('section', { class: 'card remote-spaces', 'aria-label': '車位' }, h('h2', {}, '樓層'), levelPad.el, h('h2', {}, '車位'), h('div', { class: 'remote-scroll' }, spacePad.el));
    function drawHomes({ floors, units }) {
        const { state, place } = link;
        // On the page of a single storey the floors are the storeys themselves.
        const level = page === 'floors' && state.level !== '' ? state.level : null;
        const unitId = place?.unitId ?? units[0].id;
        floorPad.render({
            columns: 7,
            keys: floors.map(({ n, homes: present }) => ({
                label: String(n),
                on: level === null ? n === place?.floor : n === level,
                off: level === null && !present.length,
                press: () => link.set(level === null ? { unit: n + (present.includes(unitId) ? unitId : present[0]) } : { level: n }),
            })),
        });
        const here = floors.find(({ n }) => n === place?.floor)?.homes ?? [];
        homePad.render({
            columns: units.length,
            keys: units.map(({ id, label }) => ({ label, on: place?.unitId === id, off: !here.includes(id), press: () => link.set({ unit: place.floor + id }) })),
        });
        viewPad.render({ columns: 1, keys: [{ label: '陽台視野', on: state.outlook, off: !place, press: () => (state.outlook ? link.set({ outlook: false }) : choose('outlook')) }] });
    }
    function drawSpaces({ levels }) {
        const [id, code] = link.state.parking.split('-');
        const level = levels.find((one) => one.id === id) ?? levels[0];
        levelPad.render({ columns: levels.length, keys: levels.map((one) => ({ label: one.id, on: one === level && !!link.state.parking, press: () => link.set({ parking: one.id }) })) });
        const only = link.state.parkingOnly.split('.').filter(Boolean);
        const lets = (list, value) => !list.some((one) => only.includes(one.id)) || only.includes(value);
        spacePad.render({
            columns: 6,
            keys: level.spots.map(([name, sale, type]) => ({
                label: name,
                on: name === code,
                off: !lets(link.catalog.statuses, sale) || !lets(link.catalog.types, type),
                press: () => link.set({ parking: `${level.id}-${name}` }),
            })),
        });
        for (const [i, [, sale]] of level.spots.entries()) spacePad.el.children[i].dataset.sale = sale;
    }

    /* Right: the feature, and always the tour */

    const heading = h('h2', {});
    const rows = Array.from({ length: 4 }, () => grid());
    const options = h('div', { class: 'remote-options' }, heading, rows.map(({ el }) => el));
    const stepName = h('small', {});
    const stepTitle = h('h2', {});
    const tourPad = grid();
    const voicePad = grid();
    const tour = h('div', { class: 'remote-tour' }, h('div', { class: 'remote-line' }, stepTitle, stepName), tourPad.el, voicePad.el);
    const right = h('section', { class: 'card remote-right' }, options, tour);
    function drawTour({ steps }) {
        const { state, playing } = link;
        const at = playing ? state.tourAt : 0;
        const last = playing && at === steps.length - 1;
        const running = playing && !state.tourPaused;
        const go = (index) => link.set({ tour: true, tourAt: index });
        stepTitle.textContent = `導覽　${number(at + 1)} / ${number(steps.length)}`;
        stepName.textContent = steps[at].label;
        tourPad.render({
            columns: 3,
            keys: [
                { label: '上一步', off: !playing || !at, press: () => go(at - 1) },
                {
                    label: last ? '重播' : running ? '暫停' : '播放',
                    on: running,
                    press() {
                        if (last) go(0);
                        else if (playing) link.set({ tourPaused: running });
                        else choose('tour');
                    },
                },
                { label: '下一步', off: !playing || last, press: () => go(at + 1) },
            ],
        });
        voicePad.el.hidden = !link.now.voice;
        voicePad.render({ columns: 1, keys: [{ label: state.voice ? '旁白　開' : '旁白　關', on: state.voice, press: () => link.set({ voice: !state.voice }) }] });
    }

    /* Bottom: the day */

    const calendar = createCalendar((date) => link.set({ date }));
    const day = button('', () => calendar.open(link.state.date, link.now.today), { class: 'pad-key remote-day' });
    day.append(h('span', {}));
    const time = h('b', { class: 'remote-clock' });
    // The scale ends at midnight, the last value is five minutes before it.
    const slider = h('input', { type: 'range', class: 'range', min: 0, max: 1440, step: 5, 'aria-label': '時間' });
    slider.oninput = () => link.set({ time: Math.min(1435, slider.valueAsNumber) }, { smooth: true });
    const marks = h('div', { class: 'remote-marks', 'aria-hidden': 'true' }, ['00:00', '06:00', '12:00', '18:00', '24:00'].map((text) => h('span', {}, text)));
    const play = button('播放時間', () => link.set({ lapse: !link.state.lapse }), { class: 'pad-key' });
    const foot = h('footer', { class: 'card remote-foot' }, day, time, h('div', { class: 'remote-slider' }, slider, marks), play);
    function drawTime() {
        const { state } = link;
        const [, month, date] = state.date.split('-').map(Number);
        day.lastElementChild.textContent = `${month}月${date}日`;
        time.textContent = clock(state.time);
        slider.value = state.time;
        slider.style.setProperty('--fill', `${state.time / 14.4}%`);
        slider.setAttribute('aria-valuetext', time.textContent);
        slider.disabled = play.disabled = state.sunhours;
        play.setAttribute('aria-pressed', String(state.lapse));
    }

    /* All of it */

    // What the screen shows, in words
    function titleOf({ views, amenities, routes, units, steps }) {
        const { state, now, place } = link;
        const label = (list, id) => list.find((one) => one.id === id)?.label ?? '';
        if (now.loop) return ['待機展示'];
        const home = place && `${place.floor}F · ${label(units, place.unitId)}`;
        const [level, code] = state.parking.split('-');
        const more = {
            view: home || (now.still && label(views, state.view)),
            tour: steps[state.tourAt]?.label,
            floors: state.level !== '' ? `${state.level}F` : home,
            amenities: label(amenities, state.amenity),
            routes: label(routes, state.route),
            parking: level === 'on' ? '' : [level, code].filter(Boolean).join(' · '),
            measure: '', free: '', share: '', ar: '', structure: '',
        };
        return [names[now.feature], more[now.feature] ?? home];
    }
    const main = h('main', { class: 'remote-body' }, left, homes, spaces, right, foot);
    document.body.append(h('div', { class: 'remote' }, header, main, calendar.el));

    // The home the picture is about: on a balcony or indoors it may be another one than the chosen.
    function placeOf({ indoors: inside, balcony, unit }) {
        const [, floor, unitId] = /^(\d+)(\w+)$/.exec(inside || balcony || unit || '') ?? [];
        return unitId ? { floor: Number(floor), unitId } : null;
    }
    function draw() {
        const { status: line, busy, catalog, now, state } = link;
        const on = line === 'on';
        status.textContent = states[on && busy ? 'busy' : line];
        status.dataset.line = line;
        reset.hidden = !on;
        retry.hidden = line !== 'off';
        main.inert = !on;
        if (!on) calendar.close();
        main.classList.toggle('out', !on);
        if (!catalog) {
            title.textContent = '';
            return;
        }
        if (now.feature !== feature) {
            // Somebody has opened something, here or at the screen.
            if (feature !== null || now.feature !== 'view') page = now.feature;
            feature = now.feature;
        }
        link.place = placeOf(state);
        link.playing = state.tour && !now.loop;
        title.replaceChildren(...titleOf(catalog).filter(Boolean).map((text) => h('span', {}, text)));
        for (const { keys, label, pad } of menu) {
            pad.render({ label, columns: 3, keys: keys.map(([id, name]) => ({ label: name, on: id === page, off: indoors.includes(id) && !link.place, press: () => choose(id) })) });
        }
        const parked = page === 'parking' && catalog.levels.length;
        homes.hidden = parked;
        spaces.hidden = !parked;
        if (parked) drawSpaces(catalog);
        else drawHomes(catalog);
        heading.textContent = names[page];
        const list = pages[page](catalog);
        rows.forEach((pad, i) => {
            pad.el.hidden = !list[i]?.keys.length;
            if (list[i]) pad.render(list[i]);
        });
        drawTour(catalog);
        drawTime();
    }
    draw();
    cover.done();
    if (!isCode(settings.remote)) cover.fail('請重新掃描電視上的條碼');
    return { link };
}
