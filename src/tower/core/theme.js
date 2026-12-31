import * as T from 'three';

// The palette lives in ui/tokens.css, for the interface and the scene alike.
const styles = getComputedStyle(document.documentElement);

export const token = (name) => styles.getPropertyValue(name).trim();

// A palette entry such as '--scene-glass', or any CSS colour.
export const color = (name) => new T.Color(name.startsWith('--') ? token(name) : name);

// The form that the lamps take: [r, g, b, amount], 0–1, colours as written in CSS.
export function rgba(name, amount = 1) {
    const { r, g, b } = color(name).convertLinearToSRGB();
    return [r, g, b, amount];
}

// The three hours of the day, from art/direction2/STYLE2.md: the sun 25° up, 5° up and 6° under
// the horizon. Everything in between is mixed. Strength and exposure are plain numbers, haze is
// in metres from the balcony. after: what the dusk turns into once the sun is down, or gold mixed
// with night blue would be mud.
export const hours = {
    sky: { day: '#6ba6e8', dusk: '#86a7d3', after: '#5478b8', night: '#041127' },
    horizon: { day: '#d3e5f7', dusk: '#ffdcad', after: '#ffb98c', night: '#213854' },
    air: { day: '#bfd5ec', dusk: '#e8d5c7', after: '#b4bad2', night: '#182d46' },
    hazeFrom: { day: 420, dusk: 130, night: 90 },
    hazeTo: { day: 3000, dusk: 1550, night: 1200 },
    sun: { day: '#fff2d9', dusk: '#ffd095', night: '#9ebfff' },
    sunlight: { day: 3.2, dusk: 2.1, night: 0.09 },
    ambient: { day: '#e4efff', dusk: '#dce9ff', night: '#829ec5' }, // from the sky
    bounce: { day: '#c3c1bd', dusk: '#a39a96', night: '#4a5260' }, // from the ground
    skylight: { day: 1.55, dusk: 1.5, night: 0.9 },
    fill: { day: 0.8, dusk: 0.24, night: 0 }, // sky on white surfaces in shade
    leaves: { day: 0.7, dusk: 0.32, night: 0 }, // sky in the crowns of the plants
    under: { day: '#4a4c4f', dusk: '#4a4644', night: '#1c2027' }, // least light on the underside of a slab
    exposure: { day: 1, dusk: 1.1, night: 0.86 },
};

// The city, as it should appear on screen before haze. It takes no light from the scene: the
// shader mixes these by the way each face looks and by the shadow on it.
export const cityHours = {
    lit: { day: '#eeede7', dusk: '#ffe0b8', night: '#394d64' },
    shade: { day: '#b3bfcf', dusk: '#b3bfd2', night: '#202f45' },
    roof: { day: '#e2e6e9', dusk: '#e1cebc', night: '#35465e' },
    park: { day: '#9dba92', dusk: '#849a83', night: '#203b38' },
    water: { day: '#90b9cb', dusk: '#849fb6', night: '#23435b' },
    walk: { day: '#dce1e3', dusk: '#cfc7c1', night: '#33445a' },
    curb: { day: '#e8ebeb', dusk: '#dfd2c6', night: '#3d4f66' },
    road: { day: '#98a8b8', dusk: '#9297a1', night: '#26374b' },
    ground: { day: '#c6cfd7', dusk: '#b8b7b9', night: '#2b3b50' },
    hillLit: { day: '#8ba594', dusk: '#a89c86', night: '#1f323b' },
    hillShade: { day: '#5f7d7b', dusk: '#62737c', night: '#152430' },
    crownLit: { day: '#9cb580', dusk: '#b9a973', night: '#23382d' },
    crownShade: { day: '#4c6c50', dusk: '#475d51', night: '#11201c' },
    trunk: { day: '#968c7e', dusk: '#7a6d66', night: '#1c2530' },
};

export const cityLook = {
    after: '#d3def5', // over the dusk colours of ground and roofs once the sun is down
    // How much darker the windows are than the wall, linear. From the air the city is a backdrop and
    // its windows stay faint. From the building they are what gives the view its depth.
    band: { day: 0.14, dusk: 0.12, night: 0.12 },
    bandHome: { day: 0.42, dusk: 0.2, night: 0.12 },
    bandNear: { day: 0.56, dusk: 0.28, night: 0.2 }, // within 100 m
    contact: 0.12, // at the foot of a wall
    shadow: { day: 0.32, dusk: 0.18, night: 0 }, // most that a shadow may take
    windows: { day: 0, dusk: 0.015, night: 0.04 }, // share that is lit
    warm: '#ffce94',
    cool: '#ffe5c5',
    street: '#ffd49c',
};
