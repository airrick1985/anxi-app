// 示範採用台灣中部的概略座標，兩個模型共用同一參考點。
const site = { lat: 24, lng: 121 };
export const dayMs = 86400000;
const offset = 8 * 60;
const rad = Math.PI / 180;

export function taipeiNow(now = Date.now()) {
    const t = now + offset * 60000;
    return { date: Math.floor(t / dayMs) * dayMs, minute: Math.floor(t / 60000) % 1440 };
}

// Meeus / NOAA solar coordinates and equation of time. Geometric centre, no refraction.
// https://gml.noaa.gov/grad/solcalc/calcdetails.html
export function sunPosition(date, minute) {
    const t = (date / dayMs + (minute - offset) / 1440 - 10957.5) / 36525;
    const L = ((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) * rad;
    const M = (357.52911 + t * (35999.05029 - t * 0.0001537)) * rad;
    const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const C =
        (1.914602 - t * (0.004817 + 0.000014 * t)) * Math.sin(M) +
        (0.019993 - 0.000101 * t) * Math.sin(2 * M) +
        0.000289 * Math.sin(3 * M);
    const node = (125.04 - 1934.136 * t) * rad;
    const lambda = L + (C - 0.00569 - 0.00478 * Math.sin(node)) * rad;
    const tilt =
        (23 +
            (26 + (21.448 - t * (46.815 + t * (0.00059 - 0.001813 * t))) / 60) / 60 +
            0.00256 * Math.cos(node)) *
        rad;
    const decl = Math.asin(Math.sin(tilt) * Math.sin(lambda));
    const y = Math.tan(tilt / 2) ** 2;
    const eq =
        (4 / rad) *
        (y * Math.sin(2 * L) -
            2 * e * Math.sin(M) +
            4 * e * y * Math.sin(M) * Math.cos(2 * L) -
            0.5 * y * y * Math.sin(4 * L) -
            1.25 * e * e * Math.sin(2 * M));
    const ha = ((minute - offset + eq) / 4 + site.lng - 180) * rad;
    const lat = site.lat * rad;
    const meridian = Math.cos(decl) * Math.cos(ha);
    const east = -Math.cos(decl) * Math.sin(ha);
    const north = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * meridian;
    const up = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * meridian;
    const elevation = Math.atan2(up, Math.hypot(east, north)) / rad;
    const azimuth = (Math.atan2(east, north) / rad + 360) % 360;
    return { east, north, up, elevation, azimuth };
}

// Both crossings occur on the same local day at this latitude. Include the usual
// solar radius and refraction allowance only in the sunrise/sunset labels.
export function daylight(date) {
    function crossing(rising) {
        let a = rising ? 0 : 720;
        let b = a + 720;
        for (let i = 0; i < 14; i++) {
            const mid = (a + b) / 2;
            const visible = sunPosition(date, mid).elevation > -0.833;
            if (visible === rising) b = mid;
            else a = mid;
        }
        return Math.round((a + b) / 2);
    }
    return [crossing(true), crossing(false)];
}

function smooth(low, high, value) {
    const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
}

// Only the direction is astronomical. Exposure and twilight are a clear-sky illustration.
export function sunlight(date, minute) {
    const p = sunPosition(date, minute);
    p.dusk = 1 - smooth(-6, 7, p.elevation);
    p.warmth = 1 - smooth(0, 26, p.elevation);
    p.strength = 3.05 * smooth(0, 5, p.elevation) * (0.34 + 0.66 * smooth(0, 32, p.elevation));
    return p;
}
