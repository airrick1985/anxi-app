import * as T from 'three';
import { isoDate, solarSite } from './solar.js';
import { blend, byHour, tints } from './sky.js';
import { hours } from './theme.js';
import { touch } from './stage.js';

const { clamp, lerp } = T.MathUtils;
const clock = (minute) => {
    const m = Math.round(minute) % 1440;
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};
const mix = (day, dusk, night, sun) => byHour({ day, dusk, night }, sun);

export function createLight({ stage, sky, lamp, state, bus, meta }) {
    const { scene, renderer } = stage;
    const { bounds } = meta;
    const solar = solarSite(meta.site);
    const middle = bounds.height / 2;
    const span = Math.hypot(bounds.radius, middle) * 1.12;
    const mapSize = touch ? 2048 : 4096;

    const sun = new T.DirectionalLight();
    sun.target.position.set(0, middle, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    // Deep enough for a low sun: from the 508 m tower in the southwest to the far end of the
    // shadow on the ground.
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 2600 });
    sun.shadow.bias = -0.00012;
    sun.shadow.normalBias = 0.05;
    const ambient = new T.HemisphereLight();
    scene.add(sun, sun.target, ambient);

    const sunColors = tints(hours.sun);
    const above = tints(hours.ambient);
    const below = tints(hours.bounce);
    // Shared by materials that give off light after dark.
    const uniforms = { towerEvening: { value: 0 } };
    const direction = new T.Vector3();
    const moon = new T.Vector3(-0.45, 0.72, 0.53).normalize();
    const weather = { cover: 0, haze: 0 };
    const events = new Map();
    let current;

    state.define('date', {
        initial: isoDate(solar.now().date),
        always: true,
        parse: (text) => (Number.isFinite(Date.parse(text)) ? isoDate(Date.parse(text)) : undefined),
    });
    state.define('time', {
        initial: 600,
        always: true,
        format: clock,
        parse(text) {
            const [h, m] = text.split(':').map(Number);
            return Number.isFinite(h + m) ? clamp(h * 60 + m, 0, 1439) : undefined;
        },
    });

    function update() {
        const { cover, haze } = weather;
        current = solar.sunlight(Date.parse(state.get('date')), state.get('time'));
        const { elevation } = current;
        const up = elevation > 0;
        // Sunlight fades over the last five degrees and is gone at the horizon. A faint cool light
        // from a fixed side then takes over.
        const { day, dusk, night } = hours.sunlight;
        const direct = up
            ? lerp(dusk, day, current.day) * (1 - (1 - clamp(elevation / 5, 0, 1)) ** 2) * (1 - cover * 0.93)
            : night * clamp(-elevation / 6, 0, 1);
        direction.copy(up ? sky.uniforms.skySun.value.set(current.east, current.up, -current.north) : moon);
        sun.position.copy(sun.target.position).addScaledVector(direction, 1500);
        sun.intensity = direct;
        if (up) sun.color.copy(sunColors[1]).lerp(sunColors[0], current.day);
        else sun.color.copy(sunColors[2]);
        sun.shadow.radius = mix(2, 3, 4, current) * (touch ? 0.5 : 1);
        ambient.intensity = byHour(hours.skylight, current) * (1 + cover * 0.55 * (1 - current.night));
        blend(ambient.color, above, current);
        blend(ambient.groundColor, below, current);
        renderer.toneMappingExposure = byHour(hours.exposure, current);
        uniforms.towerEvening.value = current.evening;
        lamp.setLevel(lerp(0.3, 0.8, current.day), mix(0.7, 0.65, 0.7, current));
        sky.update(current, cover, haze);
        document.documentElement.dataset.sky = current.night > 0.5 ? 'night' : 'day';
        bus.emit('light', current);
        stage.refreshShadows();
    }
    // Any of { date: 'YYYY-MM-DD', minute: 0–1439, cover: 0–1, haze: 0–1 }.
    function set({ date, minute, cover, haze }) {
        if (cover !== undefined || haze !== undefined) {
            Object.assign(weather, { cover: cover ?? weather.cover, haze: haze ?? weather.haze });
            update();
        }
        if (date !== undefined) state.set('date', date);
        if (minute !== undefined) state.set('time', ((minute % 1440) + 1440) % 1440);
    }
    // { rise, noon, set } in minutes for a date, the current one by default.
    function daylight(date = state.get('date')) {
        if (!events.has(date)) events.set(date, solar.daylight(Date.parse(date)));
        return events.get(date);
    }
    // Direction toward the sun at any moment, for studies: a world vector plus elevation.
    function sunAt(date, minute, out = new T.Vector3()) {
        const { east, north, up, elevation, azimuth } = solar.position(Date.parse(date), minute);
        return { direction: out.set(east, up, -north), elevation, azimuth };
    }
    function now() {
        const { date, minute } = solar.now();
        return { date: isoDate(date), minute };
    }
    state.watch('date', update, { now: false });
    state.watch('time', update);
    return {
        sun, ambient, uniforms, weather, set, daylight, sunAt, now, clock,
        get date() { return state.get('date'); },
        get minute() { return state.get('time'); },
        get current() { return current; },
    };
}
