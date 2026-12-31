export const dayMs = 86400000;
const rad = Math.PI / 180;

export const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const ramp = (low, high, value) => Math.max(0, Math.min(1, (value - low) / (high - low)));

// Dates are the UTC midnight of a local calendar day, minutes are local wall clock time.
export function solarSite({ lat, lng, zone }) {
    const wallClock = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
    });
    const offsets = new Map();

    function zoneOffset(utc) {
        const p = {};
        for (const { type, value } of wallClock.formatToParts(utc)) p[type] = Number(value);
        const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
        return Math.round((wall - utc) / 60000);
    }
    // Look the offset up by the hour, so the days on which the clocks change also hold.
    function offsetAt(date, minute) {
        const hour = date + Math.floor(minute / 60) * 3600000;
        let offset = offsets.get(hour);
        if (offset === undefined) {
            offset = zoneOffset(hour - zoneOffset(hour) * 60000);
            offsets.set(hour, offset);
        }
        return offset;
    }
    function now(ms = Date.now()) {
        const local = Math.floor(ms / 60000) + zoneOffset(ms - (ms % 60000));
        return { date: Math.floor(local / 1440) * dayMs, minute: ((local % 1440) + 1440) % 1440 };
    }

    // Meeus / NOAA solar coordinates and equation of time. Geometric centre, no refraction.
    // https://gml.noaa.gov/grad/solcalc/calcdetails.html
    function coordinates(date, utcMinute) {
        const t = (date / dayMs + utcMinute / 1440 - 10957.5) / 36525;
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
        return { decl, eq };
    }
    // Unit vector toward the sun (east, north, up) with its elevation and azimuth in degrees.
    function position(date, minute) {
        const utc = minute - offsetAt(date, minute);
        const { decl, eq } = coordinates(date, utc);
        const ha = ((utc + eq) / 4 + lng - 180) * rad;
        const phi = lat * rad;
        const meridian = Math.cos(decl) * Math.cos(ha);
        const east = -Math.cos(decl) * Math.sin(ha);
        const north = Math.cos(phi) * Math.sin(decl) - Math.sin(phi) * meridian;
        const up = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * meridian;
        const elevation = Math.atan2(up, Math.hypot(east, north)) / rad;
        const azimuth = (Math.atan2(east, north) / rad + 360) % 360;
        return { east, north, up, elevation, azimuth };
    }
    // Local minutes of sunrise, solar noon and sunset, with the usual allowance for
    // the solar radius and refraction. rise and set are null when the sun does not cross.
    function daylight(date) {
        const noon = 720 - 4 * lng + offsetAt(date, 720) - coordinates(date, 720).eq;
        const visible = (minute) => position(date, minute).elevation > -0.833;
        function crossing(below, above) {
            if (visible(below) || !visible(above)) return null;
            for (let i = 0; i < 16; i++) {
                const mid = (below + above) / 2;
                if (visible(mid)) above = mid;
                else below = mid;
            }
            return Math.round(above);
        }
        return { rise: crossing(noon - 720, noon), noon: Math.round(noon), set: crossing(noon + 720, noon) };
    }
    // Only the direction is astronomical. The three looks are full at 25°, 5° and −6° and
    // blend in between, so day + dusk + night is always 1.
    function sunlight(date, minute) {
        const sun = position(date, minute);
        sun.day = ramp(5, 25, sun.elevation);
        sun.night = ramp(5, -6, sun.elevation);
        sun.dusk = 1 - sun.day - sun.night;
        sun.evening = ramp(8, -6, sun.elevation); // Lamps and windows come on
        return sun;
    }
    return { now, position, daylight, sunlight };
}
