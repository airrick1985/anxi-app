import { settings } from '../settings.js';
import { button, h, icon } from '../ui/dom.js';
import { createCaptions, lead, schedule } from './tour/captions.js';
import { createVoice } from './tour/voice.js';
import './tour.css';

const { max, min } = Math;
const clamp = (value, low, high) => min(high, max(low, value));
const smooth = (t) => t * t * (3 - 2 * t);
const query = new URLSearchParams(location.search);
// For tests: ?tourSpeed=8 runs eight times as fast.
const speed = Number(query.get('tourSpeed')) || 1;
// After so many minutes without a touch the tour starts and goes round and round.
const idle = settings.attract * 60e3;
const arrival = 2.8; // seconds for the flight to a step
const quiet = 3; // seconds without a hand on the screen until the dock makes room for the captions
const breath = 0.5; // seconds of silence after the voice

// A guided tour of everything else. It only sets states, the time of day and the camera, as
// written in taozhu/tour.json, and puts all three back when it ends.
export default {
    id: 'tour',
    async install(app) {
        const { canvas, light, modes, state, ui, units, view } = app;
        // Not in the address: a reload in the middle would take the tour's states for the visitor's.
        state.define('tour', { initial: query.get('tour') === '1', url: false });
        // Which step, from 0, and whether it rests. Setting them has the effect of the keys.
        state.define('tourAt', { initial: 0, url: false });
        state.define('tourPaused', { initial: false, url: false });
        state.define('voice', { initial: false });
        const key = ui.dock.add({ id: 'tour', group: 'show', label: '導覽', order: 1, onclick: () => state.set('tour', !state.get('tour')) });
        const data = await app.loadJson('tour.json');
        const { steps } = data;

        /* Interface */

        const captions = createCaptions();
        const text = h('p', { class: 'tour-text' });
        const dots = steps.map(() => h('i', {}));
        const voiceKey = button('旁白　關', () => state.set('voice', !state.get('voice')), { class: 'key tour-voice', pressed: 'false' });
        voiceKey.hidden = true;
        const play = button('', () => (paused ? resume() : pause()), { icon: 'pause', title: '暫停' });
        const card = h('section', { class: 'dark tour', 'aria-label': '導覽' },
            h('div', { class: 'tour-keys' },
                button('', () => go(at - 1), { icon: 'left', title: '上一段' }),
                play,
                button('', () => go(at + 1), { icon: 'right', title: '下一段' })),
            text,
            h('div', { class: 'tour-dots', 'aria-hidden': 'true' }, dots),
            voiceKey,
            button('', () => state.set('tour', false), { icon: 'close', title: '結束導覽', class: 'key tour-close' }),
            h('span', { class: 'tour-hint' }, '輕觸開始'));
        const stack = h('div', { class: 'overlay tour-stack', hidden: true }, captions.el, card);
        ui.host.append(stack);

        /* Before and after */

        let before = null;
        let running = false;
        let looping = false;
        let paused = false;
        let changing = false; // The states of the tour follow it here, not the other way round.
        let at = 0; // step
        let time = 0; // seconds into it
        let due = []; // changes still to come in this step
        let home = '';
        let clock = null; // { start, from, to } minutes
        let flights = []; // timers of the camera
        let stop = null;

        const known = (key) => state.get(key) !== undefined;
        const put = (changes) => {
            for (const [key, value] of Object.entries(changes)) if (known(key)) state.set(key, value === '@home' ? home : value);
        };
        const minutes = (text) => {
            const [hour, minute] = text.split(':').map(Number);
            return hour * 60 + minute;
        };
        // A home that is for sale, high enough for a view.
        function chooseHome() {
            const list = app.sales?.list().filter(({ status, floor }) => status === 'available' && floor < 21) ?? [];
            const best = list.sort((a, b) => b.floor - a.floor)[0];
            if (best) return best.floor + best.unitId;
            const { n } = units.floors.findLast(({ units: present }) => present?.length);
            return n + units.list[0].id;
        }
        function begin() {
            // A running time lapse would pull at the sun as well.
            ui.header.querySelector('[aria-pressed="true"]')?.click();
            const { tour: _, tourAt: __, tourPaused: ___, voice: ____, ...states } = state.snapshot();
            // Whoever starts the tour is done with the card.
            if ('ar' in states) states.ar = false;
            before = { states, pose: view.heading().pose };
            running = true;
            key.setActive(true);
            stack.hidden = false;
            document.body.dataset.tour = looping ? 'loop' : 'on';
            makeRoom();
            stir();
            ui.host.querySelector('.panel:not([hidden]) .panel-head button')?.click();
            // Walking and measuring end here. What has a state is changed by the steps.
            if (modes.tool) modes.exit(modes.tool);
            if (!['outlook', 'floors', 'structure', 'routes', 'amenities'].includes(modes.current)) modes.exit();
            home = chooseHome();
            if (known('date')) light.set({ date: light.date.slice(0, 5) + data.date });
            stop = app.animate(tick);
            rests(false);
            // Set together with the tour, such as by the remote: starts there.
            go(state.get('tourAt'));
        }
        function end() {
            running = looping = false;
            stop?.();
            stop = null;
            for (const timer of flights) clearTimeout(timer);
            clock = null;
            due = [];
            lightsOut();
            key.setActive(false);
            stack.hidden = true;
            voice?.stop();
            clearTimeout(calmTimer);
            delete document.body.dataset.tour;
            delete document.body.dataset.calm;
            ui.reserve('tour', null);
            rests(false);
            tell('tourAt', 0);
            const { states, pose } = before;
            before = null;
            const { view: preset, cam, outlook, ...others } = states;
            // While `tour` still counts nobody else moves the camera.
            holding = true;
            put({ outlook: false });
            put(others);
            setTimeout(() => {
                holding = false;
                state.set('tour', false);
                if (state.get('view') !== preset) state.set('view', preset);
                if (state.get('cam') !== cam) state.set('cam', cam);
                view.flyTo(pose, { keep: false, duration: outlook ? 0 : undefined });
                if (outlook) put({ outlook, balcony: others.balcony, against: others.against, gaze: others.gaze });
            }, 0);
        }
        // Ending takes until the next task. Until then the state stays on.
        let holding = false;

        /* Steps */

        // The homes light up storey by storey.
        let lit = null;
        function lightUp() {
            const [r, g, b] = app.rgba('--scene-window');
            const value = [r, g, b, 0, 1];
            const floors = units.floors.filter(({ units: present }) => present?.length).map(({ n }) => n);
            let height = -0.4;
            lit?.();
            lit = app.animate((dt) => {
                height += (dt * speed) / 4.5;
                app.lamp.fill(({ floor }) => {
                    value[3] = 0.85 * smooth(clamp((height - floors.indexOf(floor) / floors.length) * 5, 0, 1));
                    return value[3] ? value : null;
                });
                return height < 1.3;
            });
        }
        function lightsOut() {
            if (!lit) return;
            lit();
            lit = null;
            app.lamp.clear({ fade: 300 });
        }

        const poseOf = (pose) => {
            if (typeof pose === 'string') return view.presets.find(({ id }) => id === pose);
            if (!pose?.home) return pose;
            const { home: _, ...lens } = pose;
            const [, floor, unitId] = /^(-?\d+)(.+)$/.exec(home);
            return { target: units.center(unitId, Number(floor)), az: units.bearing(unitId, Number(floor)), ...lens };
        };
        const fly = (pose, seconds) => pose && view.flyTo(pose, { duration: (seconds * 1000) / speed, keep: false });
        const later = (fn, seconds) => flights.push(setTimeout(fn, (seconds * 1000) / speed));
        function route({ view: pose, drift }, length, from = 0) {
            for (const timer of flights) clearTimeout(timer);
            flights = [];
            if (!pose) return;
            const first = poseOf(pose);
            // One task later, when the features that a state has woken have sent the camera
            // wherever they want it.
            later(() => fly(first, min(arrival, length)), 0);
            if (drift && length - arrival - from > 0.5) later(() => fly({ ...first, ...drift }, length - arrival - from), arrival + 0.02);
        }
        function go(next) {
            if (!running) return;
            if (next >= steps.length && !looping) return state.set('tour', false);
            at = (next + steps.length) % steps.length;
            time = 0;
            tell('tourAt', at);
            const step = steps[at];
            const wanted = { ...data.rest, ...step.set };
            // The balcony hands the camera back first. Other modes end when the next one begins.
            if (!step.set?.outlook) put({ outlook: false });
            put(step.set ?? {});
            put(wanted);
            due = [...(step.then ?? [])];
            const span = step.clock && [step.clock].flat().map(minutes);
            clock = span ? { start: light.minute, from: span[0], to: span.at(-1) } : null;
            const number = (n) => String(n).padStart(2, '0');
            text.replaceChildren(h('b', {}, `${number(at + 1)} / ${number(steps.length)}`), h('span', {}, step.title));
            voice?.stop();
            captions.show(linesOf(step));
            dots.forEach((dot, i) => {
                dot.className = i === at ? 'now' : i < at ? 'done' : '';
                dot.style.removeProperty('--part');
            });
            if (step.lights) lightUp();
            else lightsOut();
            route(step, lengthOf(step));
            app.emit('tour:step', step.id);
        }
        function tick(dt) {
            if (!running) return false;
            const step = steps[at];
            const length = lengthOf(step);
            const before = time;
            // While somebody speaks, the clock of the sound card is the one that counts.
            time = max(time, lead + (voice?.heard(step.id) ?? time + dt * speed - lead));
            if (before < lead && time >= lead) speak();
            captions.tick(time);
            while (due.length && time >= due[0].at) {
                const change = due.shift();
                put(change.set ?? {});
                if (change.view) route(change, length - change.at);
            }
            if (clock) {
                const { start, from, to } = clock;
                // Into the hour of this step first, the short way round.
                const near = start + ((((from - start) % 1440) + 2160) % 1440) - 720;
                const t = clamp(time / 1.4, 0, 1);
                const along = from === to ? 0 : (to - from) * clamp((time - 1.4) / (length - 2), 0, 1);
                light.set({ minute: Math.round((start + (near - start) * smooth(t) + along) * 4) / 4 });
                if (from === to && t === 1) clock = null;
            }
            dots[at].style.setProperty('--part', `${Math.round(clamp(time / length, 0, 1) * 100)}%`);
            if (time >= length) go(at + 1);
            return true;
        }

        /* Words */

        const speaking = () => !!voice?.ready && state.get('voice');
        const spoken = (step) => (speaking() ? voice.length(step.id) : 0);
        // A step waits until its sentence has been said.
        const lengthOf = (step) => max(step.time, spoken(step) ? lead + spoken(step) + breath : 0);
        const linesOf = (step) => schedule(step.lines, spoken(step));
        // From where the step is now, so that nothing is said twice.
        function speak() {
            const { id } = steps[at];
            if (running && !paused && !document.hidden && speaking() && time >= lead && voice.heard(id) === null) voice.play(id, time - lead);
        }
        const voice = createVoice({ rate: speed, onready: showVoice, onwake: speak });
        app.hasVoice = () => !!voice?.ready;
        function showVoice() {
            const on = state.get('voice');
            voiceKey.hidden = !voice?.ready;
            voiceKey.setAttribute('aria-pressed', String(on));
            voiceKey.lastElementChild.textContent = on ? '旁白　開' : '旁白　關';
            app.emit('tour:voice');
        }
        state.watch('voice', (on) => {
            showVoice();
            if (!running) return;
            captions.show(linesOf(steps[at]), time);
            if (on) speak();
            else voice?.stop();
        });
        // The picture stands still in a hidden window, so the voice does as well.
        // The step takes over what was said since the last frame, or it would be said again.
        function hush() {
            const heard = running ? voice?.heard(steps[at].id) : null;
            if (heard != null) time = max(time, lead + heard);
            voice?.stop();
        }
        document.addEventListener('visibilitychange', () => (document.hidden ? hush() : speak()));

        /* Room */

        // The strip and the captions take the place of the dock. A hand on the screen brings it back.
        let calmTimer = 0;
        const calm = () => { document.body.dataset.calm = ''; };
        function stir(event) {
            if (!running || (event && card.contains(event.target))) return;
            clearTimeout(calmTimer);
            if (looping) return calm();
            delete document.body.dataset.calm;
            calmTimer = setTimeout(calm, quiet * 1000);
        }
        for (const type of ['pointermove', 'pointerdown']) window.addEventListener(type, stir, { capture: true, passive: true });
        // The building stands over the captions, wherever the strip is.
        function makeRoom() {
            if (running) ui.reserve('tour', { bottom: innerHeight * 0.29 });
        }
        app.on('resize', makeRoom);

        /* Pause */

        function tell(key, value) {
            changing = true;
            state.set(key, value);
            changing = false;
        }
        function rests(on) {
            paused = on;
            tell('tourPaused', on);
            showPlay();
        }
        function showPlay() {
            play.querySelector('svg').replaceWith(icon(paused ? 'play' : 'pause'));
            play.title = paused ? '繼續' : '暫停';
            play.setAttribute('aria-label', play.title);
            play.classList.toggle('primary-key', paused);
        }
        function pause({ hold = true } = {}) {
            if (!running || paused) return;
            rests(true);
            stop?.();
            stop = null;
            hush();
            for (const timer of flights) clearTimeout(timer);
            if (hold && view.active) view.flyTo(view.pose(), { duration: 0, keep: false });
        }
        function resume() {
            if (!running || !paused) return;
            rests(false);
            const step = steps[at];
            const left = lengthOf(step) - time;
            if (clock) clock.start = light.minute;
            if (step.view && left > 0.4) {
                const [last] = (step.then ?? []).filter((one) => one.view && one.at <= time);
                const goal = last ? poseOf(last.view) : { ...poseOf(step.view), ...step.drift };
                fly(goal, max(1, left));
            }
            stop = app.animate(tick);
            speak();
        }

        /* Hands on */

        let press = null;
        canvas.addEventListener('pointerdown', (event) => { press = running ? event : null; });
        canvas.addEventListener('pointermove', (event) => {
            if (!press || paused || !event.buttons) return;
            if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 6) pause({ hold: false });
        });
        canvas.addEventListener('wheel', () => pause({ hold: false }), { passive: true });
        ui.header.addEventListener('pointerdown', () => pause());
        // Any other tool of the dock starts from the visitor's own view.
        ui.host.querySelector('.dock').addEventListener('click', (event) => {
            const other = event.target.closest('.dock-key');
            if (!running || !other || other === key.el) return;
            event.stopPropagation();
            state.set('tour', false);
            setTimeout(() => other.click(), 30);
        }, true);

        // A clicker for slides sends page up and page down.
        const keys = {
            Escape: () => state.set('tour', false),
            Space: () => (paused ? resume() : pause()),
            ArrowRight: () => go(at + 1),
            PageDown: () => go(at + 1),
            ArrowLeft: () => go(at - 1),
            PageUp: () => go(at - 1),
        };
        let timer;
        let swallow = false;
        function touched(event) {
            if (looping && running) {
                // The first touch only ends the show.
                event.preventDefault();
                event.stopImmediatePropagation();
                swallow = event.type === 'pointerdown';
                state.set('tour', false);
            } else if (event.type === 'keydown' && running && keys[event.code] && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                event.stopImmediatePropagation();
                keys[event.code]();
            }
            wait();
        }
        // The next visitor at a stand does not find what the last one left behind.
        let fresh = null;
        app.startOver = ({ keep = [], ...options } = {}) => {
            while (modes.current) modes.exit();
            state.apply(Object.fromEntries(Object.entries(fresh).filter(([name]) => !keep.includes(name))));
            view.go(fresh.view, options);
        };
        function wait() {
            clearTimeout(timer);
            if (!idle) return;
            timer = setTimeout(() => {
                if (running) return paused ? (state.set('tour', false), wait()) : wait();
                looping = true;
                if (settings.kiosk) app.startOver({ duration: 0 });
                state.set('tour', true);
            }, idle);
        }
        for (const type of ['pointerdown', 'wheel', 'keydown'])
            window.addEventListener(type, touched, { capture: true, passive: false });
        for (const type of ['pointerup', 'click'])
            window.addEventListener(type, (event) => {
                if (!swallow) return;
                event.stopImmediatePropagation();
                event.preventDefault();
                if (type === 'click') swallow = false;
                else setTimeout(() => { swallow = false; }, 60);
            }, true);
        if (idle) window.addEventListener('pointermove', () => { if (!running) wait(); }, { passive: true });

        // Somebody works with the remote, which counts like a touch.
        app.on('remote:touch', () => {
            if (looping && running) state.set('tour', false);
            wait();
        });

        app.on('ready', () => {
            fresh = state.snapshot();
            state.watch('tour', (on) => {
                if (on && !running && !holding) begin();
                else if (!on && running) {
                    // Still on for the others while everything goes back.
                    state.set('tour', true);
                    end();
                }
            });
            state.watch('tourAt', (index) => { if (running && !changing) go(index); }, { now: false });
            state.watch('tourPaused', (on) => { if (running && !changing) (on ? pause : resume)(); }, { now: false });
            wait();
        });
    },
};
