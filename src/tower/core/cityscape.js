import * as T from 'three';
import { afterglow, blend, byHour, tints } from './sky.js';
import { touch } from './stage.js';
import { cityHours, cityLook, color, hours } from './theme.js';

// How the city is painted. It takes no light from the scene: its colours are given as they
// should appear on screen, and the shaders mix them by the way a face looks, the shadow on it
// and the air in front of it. Floors, windows and lit rooms are computed from the distance along
// the wall and the height above the ground, so there are no pictures and nothing to load.
const palette = Object.keys(cityHours);
const TINTS = palette.length;
const tint = (name) => `cityTint[${palette.indexOf(name)}]`;

const shared = /* glsl */ `
#define saturate(a) clamp(a, 0., 1.)
uniform vec3 cityTint[${TINTS}];
uniform vec3 citySun;    // toward the sun, after dark toward the moon
uniform vec4 cityBeam;   // direct light on walls, on the ground; most a shadow takes; lamps 0-1
// 1 for an eye on the building or beside it, 0 for one that looks at it from the air.
float cityHome() { return 1. - smoothstep(60., 170., length(cameraPosition.xz)); }
float cityHash(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
}
float lightness(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
`;
const air = /* glsl */ `
vec3 cityAir(vec3 rgb, vec3 ray, float deep) {
    return skyVeil(rgb, ray, deep);
}
// The sky as windows and water show it: two colours of the hour, from the horizon up.
uniform vec3 cityLow, cityHigh;
vec3 cityMirror(float up) { return mix(cityLow, cityHigh, smoothstep(0., .6, up)); }
// The haze lies in the plain. Hills, and houses on them, rise out of it.
float cityDeep(float hill, float ground) { return 1. + 1.5 * hill * smoothstep(15., 110., ground); }
`;

// The shadow map of the city: the blocks and a plain body of the tower, seen from the sun. Soft by
// the size of its texels, the filter of the GPU and a few looks. 1 is full shadow.
const shadow = /* glsl */ `
uniform highp sampler2DShadow cityShade;
uniform mat4 cityShadeView;
uniform vec3 cityShadeSize; // width of the map in metres, 1 / texels, on
float cityShadow(vec3 at, vec3 out_) {
    if (cityShadeSize.z < .5) return 0.;
    float texel = cityShadeSize.x * cityShadeSize.y;
    // The penumbra of the sun grows by 9.3 mm a metre. Nearly all of it is the tower's.
    float soft = max(clamp(length(at.xz) * .0093, .3, 1.2), texel * .9);
    // Off the surface by as much as it sinks within the reach of the looks, or it would shade itself.
    float turned = 1. - pow(dot(out_, citySun), 2.);
    vec3 q = (cityShadeView * vec4(at + out_ * (texel + soft * 1.1 * sqrt(max(0., turned))), 1.)).xyz;
    vec2 off = abs(q.xy - .5);
    float inside = 1. - smoothstep(.5 - 40. / cityShadeSize.x, .5 - 4. / cityShadeSize.x, max(off.x, off.y));
    if (inside <= 0.) return 0.;
    vec2 r = vec2(soft / cityShadeSize.x, 0.);
    // Four looks first. Where they agree, away from any edge, that is the answer.
    vec2 d = r * .72;
    d.y = d.x;
    float open = texture(cityShade, vec3(q.xy + d, q.z)) + texture(cityShade, vec3(q.xy - d, q.z));
    d.x = -d.x;
    open += texture(cityShade, vec3(q.xy + d, q.z)) + texture(cityShade, vec3(q.xy - d, q.z));
    #ifdef CITY_FINE
        if (open > .001 && open < 3.999) {
            open += texture(cityShade, q) * 2.;
            open += texture(cityShade, vec3(q.xy + r.xy, q.z)) + texture(cityShade, vec3(q.xy - r.xy, q.z));
            open += texture(cityShade, vec3(q.xy + r.yx, q.z)) + texture(cityShade, vec3(q.xy - r.yx, q.z));
            open *= .4;
        }
    #endif
    open *= .25;
    return (1. - open) * inside;
}
// Level ground or a roof in shadow: a little darker and cooler, never more than the hour allows.
vec3 cityDim(vec3 rgb, float dark) {
    return rgb * (1. - cityBeam.z * cityBeam.y * dark * vec3(1.16, 1., .74));
}
`;

// Blocks between the camera and the building duck under the line of sight to its foot. What would
// be left as a low slab across the picture goes into the ground altogether. Their shadows stay.
const ducking = (radius, level) => /* glsl */ `
uniform float contextOpen;
// Highest point, over the street, that a block at home may have, and how strictly.
vec2 duckTo(vec2 home, float foot) {
    float eyeFar = max(length(cameraPosition.xz), .01);
    vec2 way = cameraPosition.xz / eyeFar;
    float along = dot(home, way);
    float aside = abs(dot(home, vec2(-way.y, way.x)));
    float reach = ${radius.toFixed(1)} * saturate(1. - along / eyeFar) + 32.;
    float sight = .85 * (cameraPosition.y - (${level.toFixed(2)})) * saturate((along - ${radius.toFixed(1)}) / max(1., eyeFar - ${radius.toFixed(1)}));
    // A part that stands on a roof has its foot up there. It goes down with the block that carries it.
    float street = min(foot, ${(level + 4).toFixed(2)});
    sight = mix(street - 2., max(sight, street - 2.), smoothstep(9., 20., sight - street));
    if (foot > street) sight = mix(street - 2., sight, smoothstep(foot - .5, foot + 1., sight));
    float inWay = contextOpen * smoothstep(-10., 15., along) * (1. - smoothstep(reach, reach + 34., aside));
    return vec2(sight, inWay);
}
float duck(float y, vec2 to) { return mix(y, min(y, to.x), to.y); }
`;

const facadeVertex = /* glsl */ `
attribute vec4 wall, mark;
attribute vec2 home;
varying vec3 vAt;
varying vec3 vOut;
varying vec4 vWall;       // along the wall, its length, height over the ground, height of the roof
flat varying vec3 vMark;  // number of the wall, tone of the block, windows
void main() {
    float foot = wall.z * .1;
    vec3 p = position;
    vec2 low = duckTo(home, foot);
    p.y = duck(p.y, low);
    vAt = (modelMatrix * vec4(p, 1.)).xyz;
    vOut = normal;
    vWall = vec4(wall.xy * .025, p.y - foot, duck(foot + wall.w * .1, low) - foot);
    vMark = vec3(mark.x * 255., mark.yz);
    gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.);
}
`;

// Everything periodic is integrated over the width of the pixel, so that it turns into its own
// average with distance instead of flickering.
const facadeFragment = /* glsl */ `
varying vec3 vAt;
varying vec3 vOut;
varying vec4 vWall;
flat varying vec3 vMark;
uniform vec3 cityWarm, cityCool;
uniform vec2 cityLit;  // share of the windows that are lit, how brightly
uniform vec3 cityBand; // darkness of the windows: from the air, from the building, close by

// Share of the pixel [x - w/2, x + w/2] that lies between a and b of a period.
float slots(float x, float w, float period, float a, float b) {
    vec2 e = (x + vec2(-.5, .5) * w) / period, i = floor(e);
    vec2 filled = i * (b - a) + clamp((e - i) * period - a, 0., b - a);
    return (filled.y - filled.x) / w;
}
float span(float x, float w, float a, float b) {
    return saturate((min(x + .5 * w, b) - max(x - .5 * w, a)) / w);
}
void main() {
    vec3 ray = vAt - cameraPosition;
    float far = length(ray);
    // Like the haze, detail fades with the distance from the site when the eye is far from it.
    float away = max(20., far - .85 * max(0., length(cameraPosition.xz) - 45.));
    vec3 facing = normalize(vOut);
    float tone = 1. + (vMark.y - .5) * .06;
    vec2 foot = max(fwidth(vWall.xz), vec2(1e-3));
    vec3 rgb;
    if (facing.y > .5) {
        rgb = cityDim(${tint('roof')}, cityShadow(vAt, facing)) * tone;
    } else {
        // Full sun is reached well before a wall faces it squarely, as on chalk.
        float beam = cityBeam.x * saturate(dot(facing, citySun) * 1.35);
        // Walls without sun still differ, or corners would vanish: the sky is brighter on the side of the sun.
        vec3 dim = ${tint('shade')} * (1. + .055 * dot(facing.xz, normalize(citySun.xz + 1e-4)));
        vec3 bright = mix(dim, ${tint('lit')}, beam);
        rgb = bright;
        if (beam > .004) {
            float dark = cityShadow(vAt, facing);
            // Toward evening the whole sky on that side is warm, so that shadows are too.
            rgb = mix(dim, ${tint('lit')}, beam * (1. - dark * mix(1., .62, skyPhase.y)));
            rgb *= max(1., lightness(bright) * (1. - cityBeam.z * dark) / lightness(rgb));
        }
        if (facing.y < -.5) rgb *= .8;
        rgb *= tone;
        float up = vWall.z;
        rgb *= 1. - ${cityLook.contact.toFixed(3)} * saturate(1. - up / 1.8);
        // The cap of the parapet takes the light of the sky and draws the edge of the roof.
        rgb = mix(rgb, max(rgb, ${tint('roof')} * (1. - .5 * cityBeam.z)), .7 * span(up, foot.y, vWall.w - .35, vWall.w + .05));
        float floors = floor((vWall.w - 4.9) / 3.3);
        // Bands go out where a storey is four to two pixels high, whatever the screen.
        float home = cityHome();
        float show = vMark.z * smoothstep(2., 4., 3.3 / foot.y) * (1. - smoothstep(mix(180., 700., home), mix(520., 1900., home), away));
        float glow = vMark.z * cityLit.y * smoothstep(1.6, 3.2, 3.3 / foot.y);
        if (floors > -1. && show + glow > 0. && vWall.y > 2.6) {
            // Bays of 1.5 m, centred between the corners
            float count = floor((vWall.y - .9) / 1.5);
            float x = vWall.x - (vWall.y - count * 1.5) * .5;
            float y = up - 4.5;
            float onWall = span(x, foot.x, 0., count * 1.5);
            float upper = step(0., y) * step(y, floors * 3.3);
            // The glass lies behind the wall. Close by, the eye sees round the edge of the opening.
            vec3 along = vec3(-facing.z, 0., facing.x);
            vec2 shift = vec2(dot(ray, along), ray.y) / max(.08, -dot(ray, facing));
            float near = 1. - smoothstep(70., 150., far);

            float mullions = 1. - smoothstep(mix(65., 130., home), mix(160., 420., home), away);
            float band = slots(y, foot.y, 3.3, .85, 2.5) * upper * onWall;
            float bay = mix(1., slots(x, foot.x, 1.5, .06, 1.44), mullions);
            // Half of the blocks show their columns, in line with the piers of the ground floor.
            float columns = step(.5, fract(vMark.y * 37.3)) * (1. - smoothstep(mix(120., 400., home), mix(260., 1000., home), away));
            if (columns > 0.) bay *= mix(1., slots(x, foot.x, 6., .3, 5.7), columns);
            float hole = band * bay;
            float deep = 0.;
            if (near > 0. && hole > 0.) {
                vec2 in_ = vec2(fract(x / 1.5) * 1.5, mod(y, 3.3)) + shift * .2;
                float glass = span(in_.x, foot.x, .06, 1.44) * span(in_.y, foot.y, .85, 2.5);
                deep = hole * (1. - glass) * near;
                hole *= mix(1., glass, near);
            }
            // The ground floor stands .6 m back behind piers.
            float base = step(up, 4.5) * onWall;
            if (base > 0.) {
                float piers = mix(1., slots(x, foot.x, 6., .3, 5.7), 1. - smoothstep(160., 320., away));
                float open = span(up, foot.y, .15, 3.6) * base * piers;
                if (near > 0. && open > 0.) {
                    vec2 in_ = vec2(fract(x / 6.) * 6., up) + shift * .6;
                    float glass = span(in_.x, foot.x, .3, 5.7) * span(in_.y, foot.y, .0, 3.6);
                    deep += open * (1. - glass) * near;
                    open *= mix(1., glass, near);
                }
                hole += open;
            }
            vec3 pane = rgb * (1. - mix(mix(cityBand.x, cityBand.y, home), cityBand.z, near) * vec3(1.22, 1.03, .82));
            if (near > 0.) {
                // Glass: the flatter the look, the more of the sky is in it.
                vec3 look = ray / far;
                float rim = pow(1. - saturate(-dot(look, facing)), 4.);
                pane = mix(pane, cityMirror(look.y), near * (.05 + .4 * rim));
            }
            rgb = mix(rgb, pane, hole * show);
            rgb *= 1. - .07 * deep * show;

            // Rooms lit in pairs, always the same ones
            if (glow > 0. && upper > 0.) {
                vec2 room = vec2(floor(x / 3.), floor(y / 3.3));
                float pick = cityHash(vec3(room + .5, vMark.x + vMark.y * 77.));
                if (pick < cityLit.x) {
                    vec3 lamp = fract(pick * 977.) < .7 ? cityWarm : cityCool;
                    float inner = span(x - room.x * 3., foot.x, .0, 3.) * slots(x, foot.x, 1.5, .06, 1.44);
                    rgb = mix(rgb, lamp, glow * band * inner * (.62 + .38 * fract(pick * 313.)));
                }
            }
        }
    }
    gl_FragColor = vec4(cityAir(rgb, ray, cityDeep(1., vAt.y - vWall.z)), 1.);
    #include <colorspace_fragment>
    #include <dithering_fragment>
}
`;

// Ground, parks, water, pavements, roads and hills.
const groundVertex = /* glsl */ `
attribute float kind;
varying vec3 vAt;
varying vec3 vOut;
varying float vKind;
varying float vGrain;
void main() {
    vAt = (modelMatrix * vec4(position, 1.)).xyz;
    vOut = normal;
    vKind = kind;
    vGrain = cityHash(vec3(position.xz * .1, 7.));
    gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.);
}
`;
const groundFragment = (outline) => /* glsl */ `
varying vec3 vAt;
varying vec3 vOut;
varying float vKind;
varying float vGrain;
uniform vec3 cityStreet;
${plotTest(outline)}
// Share of the pixel in a joint of 6 cm every 4 m
float slab(float x, float w) {
    vec2 e = (x + vec2(-.5, .5) * w) / 4., i = floor(e);
    vec2 filled = i * .06 + min((e - i) * 4., .06);
    return (filled.y - filled.x) / w;
}
void main() {
    if (inPlot(vAt.xz)) discard;
    vec3 ray = vAt - cameraPosition;
    vec3 facing = normalize(vOut);
    vec3 rgb;
    float deep = 1.;
    #ifdef CITY_LAND
        // Paving in slabs of 4 m, only underfoot
        rgb = ${tint('ground')};
        float close = 1. - smoothstep(60., 210., length(ray));
        if (close > 0. && vKind < .01) {
            vec2 wide = max(fwidth(vAt.xz), vec2(1e-3));
            float joints = max(slab(vAt.x, wide.x), slab(vAt.z, wide.y));
            float shadeOf = cityHash(vec3(floor(vAt.xz / 4.), 5.)) - .5;
            rgb *= 1. - close * (.10 * joints + .035 * shadeOf * smoothstep(1.6, .4, max(wide.x, wide.y)));
        }
        rgb = cityDim(rgb, vKind < .99 ? cityShadow(vAt, facing) : 0.);
        if (vKind > 0.) {
            // Woods: a soft body without shadows, darker where it turns from the light
            float lit = saturate(dot(facing, citySun) * 1.1 + .25) * max(cityBeam.x, .35);
            vec3 hill = mix(${tint('hillShade')}, ${tint('hillLit')}, lit) * (.93 + .14 * vGrain);
            rgb = mix(rgb, hill, vKind);
            deep = cityDeep(vKind, vAt.y);
        }
    #else
        int class_ = int(vKind + .5);
        rgb = class_ == 0 ? ${tint('park')} : class_ == 1 ? ${tint('water')} : class_ == 2 ? ${tint('walk')} : class_ == 3 ? ${tint('curb')} : ${tint('road')};
        if (class_ == 1) {
            rgb = mix(rgb, cityMirror(-normalize(ray).y), .18);
        }
        rgb = cityDim(rgb, cityShadow(vAt, facing));
        // Beyond the pools of light a road still shows as a warm line.
        if (class_ == 4) rgb += cityStreet * cityBeam.w * .025 * smoothstep(420., 760., length(vAt.xz));
    #endif
    gl_FragColor = vec4(cityAir(rgb, ray, deep), 1.);
    #include <colorspace_fragment>
    #include <dithering_fragment>
}
`;
// inPlot(vec2 p): is a place on the ground inside the site of the building?
export const plotTest = (outline) => {
    if (!outline) return 'bool inPlot(vec2 p) { return false; }';
    const xs = outline.map(([x]) => x);
    const zs = outline.map(([, z]) => z);
    const list = outline.map(([x, z]) => `vec2(${x.toFixed(2)}, ${z.toFixed(2)})`).join(', ');
    return /* glsl */ `
    bool inPlot(vec2 p) {
        if (p.x < ${Math.min(...xs).toFixed(2)} || p.y < ${Math.min(...zs).toFixed(2)} || p.x > ${Math.max(...xs).toFixed(2)} || p.y > ${Math.max(...zs).toFixed(2)}) return false;
        vec2 corner[${outline.length}] = vec2[](${list});
        bool inside = false;
        vec2 a = corner[${outline.length - 1}];
        for (int i = 0; i < ${outline.length}; i++) {
            vec2 b = corner[i];
            if ((b.y > p.y) != (a.y > p.y) && p.x < (a.x - b.x) * (p.y - b.y) / (a.y - b.y) + b.x) inside = !inside;
            a = b;
        }
        return inside;
    }`;
};

// A tree is one square that faces the eye. In it the shader finds a handful of balls of leaves,
// at their places in space, so the crown turns as one walks round it.
const treeVertex = /* glsl */ `
attribute vec4 spot;
attribute float crown;
varying vec2 vQuad;
varying vec3 vAt;
flat varying vec4 vTree; // radius, seed, shadow, trunk
flat varying vec3 vRight, vUp, vEye;
void main() {
    float radius = crown * .5;
    vec3 middle = (modelMatrix * vec4(spot.xyz + vec3(0., spot.w - radius * 1.08, 0.), 1.)).xyz;
    vEye = normalize(cameraPosition - middle);
    vec3 side = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vRight = normalize(side - vEye * dot(side, vEye));
    vUp = cross(vEye, vRight);
    float seed = fract(sin(dot(spot.xz, vec2(12.99, 78.23))) * 43758.55);
    vTree = vec4(radius, seed, cityShadow(middle, vec3(0.)), position.z);
    vQuad = position.xy;
    if (position.z < .5) vAt = middle + (vRight * position.x + vUp * position.y) * radius * 1.22;
    else {
        vec3 level = normalize(vec3(vRight.x, 0., vRight.z));
        float foot = middle.y - spot.w + radius * 1.08;
        vAt = vec3(middle.x, mix(foot, middle.y, position.y * .5 + .5), middle.z) + level * position.x * .13;
    }
    gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.);
}
`;
// Eleven balls on a spiral from the foot of the crown to its top: centre and size
const balls = Array.from({ length: 11 }, (_, i) => {
    if (!i) return [0, 0, 0, 0.62];
    const part = (x) => x - Math.floor(x);
    const high = -0.66 + i * 0.135;
    const wide = (0.56 + 0.14 * part(i * 0.61)) * Math.sqrt(Math.max(0, 1 - high * high * 1.15));
    return [Math.cos(i * 2.4) * wide, high, Math.sin(i * 2.4) * wide, 0.27 + 0.15 * part(i * 0.37 + 0.2)];
}).map((ball) => `leaves(vec4(${ball.map((x) => x.toFixed(3)).join(', ')}));`).join(' ');
const treeFragment = /* glsl */ `
varying vec2 vQuad;
varying vec3 vAt;
flat varying vec4 vTree;
flat varying vec3 vRight, vUp, vEye;
float front, gap; // nearest leaf so far, distance to the outline
vec2 crownAt;
vec3 crownRight, crownUp, crownEye, bulge;
void leaves(vec4 ball) {
    vec2 d = crownAt - vec2(dot(ball.xyz, crownRight), dot(ball.xyz, crownUp));
    float far = dot(d, d), rim = sqrt(far) - ball.w;
    gap = min(gap, rim);
    if (rim >= 0.) return;
    float lift = sqrt(ball.w * ball.w - far), at = dot(ball.xyz, crownEye) + lift;
    if (at <= front) return;
    front = at;
    bulge = vec3(d, lift) / ball.w;
}
void main() {
    vec3 ray = vAt - cameraPosition;
    vec3 rgb;
    float cover = 1.;
    if (vTree.w > .5) {
        rgb = ${tint('trunk')} * (.8 + .2 * vQuad.x);
    } else {
        vec2 q = vQuad * 1.22;
        if (dot(q, q) > 1.45) discard;
        float px = max(length(fwidth(q)) * .7, 1e-4);
        // Leaves, as long as they are larger than a pixel
        float detail = 1. - smoothstep(.02, .08, px);
        vec3 leaf = texture2D(skyNoise, q * .31 + vTree.y * 7.).rgb - .5;
        vec3 fine = texture2D(skyNoise, q * 1.1 + vTree.y * 13.).rgb - .5;
        vec2 at = q + (leaf.xy * .16 + fine.xy * .11) * detail;
        front = -9.;
        gap = 9.;
        crownAt = at;
        // The same crown for every tree, each turned another way
        float turn = vTree.y * 40.;
        mat2 spin = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
        crownRight = vec3(spin * vRight.xz, vRight.y).xzy;
        crownUp = vec3(spin * vUp.xz, vUp.y).xzy;
        crownEye = vec3(spin * vEye.xz, vEye.y).xzy;
        ${balls}
        vec3 facing = vRight * bulge.x + vUp * bulge.y + vEye * bulge.z;
        // Every ball also belongs to the round of the whole crown.
        facing = normalize(mix(facing, vRight * at.x + vUp * at.y + vEye * front, .5));
        cover = smoothstep(px, -px, gap);
        if (cover < .05) discard;
        facing = normalize(facing + (vRight * (leaf.x + fine.x) + vUp * (leaf.y + fine.y)) * 1.2 * detail);
        float lit = smoothstep(-.25, .95, dot(facing, citySun)) * mix(.45, 1., cityBeam.x) * (1. - .8 * vTree.z);
        float hollow = smoothstep(-.2, .85, front) * (.66 + .34 * smoothstep(-.9, .5, facing.y));
        rgb = mix(${tint('crownShade')}, ${tint('crownLit')}, lit) * mix(.62, 1.08, hollow) * (1. + (leaf.z * .4 + fine.z * .55) * detail) * (.9 + .2 * vTree.y);
    }
    gl_FragColor = vec4(cityAir(rgb, ray, 1.), cover);
    #include <colorspace_fragment>
    #include <dithering_fragment>
}
`;

// What lies on the ground without being a thing: the dark at the foot of a wall, the shadow of a
// tree, the pool of a street lamp. Colours that take light away have alpha, those that give it have none.
const shadeVertex = /* glsl */ `
attribute vec4 shape;
attribute vec2 home;
varying vec3 vShape;
varying vec3 vAt;
varying float vSeen;
void main() {
    vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
    vShape = vec3(shape.xy, floor(shape.z));
    vSeen = 1.;
    if (shape.z < 1.) {
        vSeen = smoothstep(0., 6., duck(position.y + shape.w, duckTo(home, position.y)) - position.y);
    } else if (shape.z < 2.) {
        // The crown thrown on the ground: away from the sun by its height, longer the lower the sun.
        float radius = fract(shape.z) * 10., rise = max(citySun.y, .16);
        vec2 level = normalize(citySun.xz + vec2(1e-5, 0.));
        float middle = shape.w - radius;
        float reach = middle * sqrt(1. - rise * rise) / rise;
        vec2 on = shape.xy * vec2(radius / rise, radius);
        p.xz += -level * reach + level * on.x + vec2(-level.y, level.x) * on.y;
        vSeen = cityBeam.y * (1. - cityShadow(p, vec3(0., 1., 0.)));
    }
    vAt = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
`;
const shadeFragment = (outline) => /* glsl */ `
varying vec3 vShape;
varying vec3 vAt;
varying float vSeen;
${plotTest(outline)}
void main() {
    vec3 ray = vAt - cameraPosition;
    float clear = (1. - skyMist(ray, 1.)) * vSeen;
    float dark = 0.;
    vec3 light = vec3(0.);
    if (vShape.z < .5) {
        dark = ${cityLook.contact.toFixed(3)} * vShape.y;
    } else if (vShape.z < 1.5) {
        dark = cityBeam.z * (1. - smoothstep(.45, 1., length(vShape.xy)));
        if (inPlot(vAt.xz)) discard;
    } else {
        float fall = 1. - min(1., length(vShape.xy));
        // As much as .14 of linear light adds to a road at night, once encoded
        light = vec3(.30, .195, .075) * cityBeam.w * fall * (2. - fall);
    }
    // Written over a picture that is already encoded for the screen.
    gl_FragColor = vec4(light * clear, 1. - pow(1. - dark * clear, 1. / 2.2));
}
`;

export function createCityscape({ sky, units, meta }) {
    const level = meta.ground ?? 0;
    const outline = meta.siteOutline;
    const list = palette.map((name) => tints(cityHours[name]));
    const [white, after, tone, gone] = [new T.Color(1, 1, 1), color(cityLook.after), new T.Color(), new T.Color()];
    const low = tints(hours.horizon);
    const high = tints(hours.sky);
    const look = {
        cityTint: { value: palette.map(() => new T.Color()) },
        citySun: { value: new T.Vector3(0, 1, 0) },
        cityBeam: { value: new T.Vector4(1, 1, 0.24, 0) },
        cityWarm: { value: color(cityLook.warm) },
        cityCool: { value: color(cityLook.cool) },
        cityStreet: { value: color(cityLook.street) },
        cityLit: { value: new T.Vector2() },
        cityBand: { value: new T.Vector3() },
        cityLow: { value: new T.Color() },
        cityHigh: { value: new T.Color() },
        contextOpen: { value: 1 },
        cityShade: { value: null },
        cityShadeView: { value: new T.Matrix4() },
        cityShadeSize: { value: new T.Vector3(1000, 1 / 2048, 0) },
    };
    const uniforms = { ...sky.uniforms, ...look };
    const head = sky.glsl + shared + air;
    const duck = ducking(meta.bounds.radius, level);
    const make = (name, vertexShader, fragmentShader, extra = {}) => {
        const material = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader, defines: touch ? {} : { CITY_FINE: '' }, ...extra });
        material.name = name;
        material.toneMapped = false;
        return material;
    };
    const land = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 };
    const materials = {
        city: make('City', shared + duck + facadeVertex, head + shadow + facadeFragment),
        terrain: make('Terrain', shared + groundVertex, head + shadow + groundFragment(outline), land),
        cover: make('Ground cover', shared + groundVertex, head + shadow + groundFragment(outline), { depthWrite: false }),
        // The canvas keeps its alpha of 1, or the page behind it would show along every crown.
        trees: make('City trees', shared + shadow + treeVertex, head + treeFragment, {
            side: T.DoubleSide, alphaToCoverage: true,
            blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.ZeroFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
        }),
        shade: make('Ground shade', shared + shadow + duck + shadeVertex, head + shadeFragment(outline), {
            transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
            blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
        }),
    };
    materials.terrain.defines.CITY_LAND = '';

    // The shadow map
    const size = touch ? 1536 : 3072;
    const width = touch ? 900 : 1150; // metres
    const target = new T.WebGLRenderTarget(size, size, { format: T.RedFormat, generateMipmaps: false, stencilBuffer: false });
    target.depthTexture = Object.assign(new T.DepthTexture(size, size), { compareFunction: T.LessEqualCompare, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
    look.cityShade.value = target.depthTexture;
    look.cityShadeSize.value.set(width, 1 / size, 0);
    const eye = new T.OrthographicCamera(-width / 2, width / 2, width / 2, -width / 2, 1, 3000);
    const stageOfShadows = new T.Scene();
    stageOfShadows.matrixWorldAutoUpdate = false;
    const casting = new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
    const toMap = new T.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    let stale = true;
    const cast = (geometry, y) => {
        const mesh = new T.Mesh(geometry, casting);
        mesh.position.y = y;
        mesh.frustumCulled = false;
        mesh.updateMatrixWorld(true);
        stageOfShadows.add(mesh);
    };
    cast(towerBody(units), 0);

    // sun: light.current. Sunlight takes hold within the first degrees over the horizon.
    function update(sun, cover) {
        const cool = tone.lerpColors(white, after, afterglow(sun));
        palette.forEach((name, i) => {
            gone.copy(list[i][1]).multiply(cool);
            blend(look.cityTint.value[i], [list[i][0], gone, list[i][2]], sun);
        });
        blend(look.cityLow.value, low, sun);
        blend(look.cityHigh.value, high, sun);
        const rise = T.MathUtils.clamp(sun.elevation / 5, 0, 1);
        const day = sun.elevation > 0;
        const beam = day ? 1 - (1 - rise) ** 2 : T.MathUtils.clamp(-sun.elevation / 6, 0, 1);
        const way = look.citySun.value;
        if (day) way.set(sun.east, sun.up, -sun.north);
        else way.set(-0.45, 0.72, 0.53).normalize();
        const open = 1 - cover * 0.93;
        look.cityBeam.value.set(
            beam * open,
            day ? T.MathUtils.smoothstep(sun.up, 0, 0.3) * open : 0,
            byHour(cityLook.shadow, sun),
            T.MathUtils.smoothstep(sun.evening, 0.42, 0.78),
        );
        look.cityLit.value.set(byHour(cityLook.windows, sun), T.MathUtils.smoothstep(sun.evening, 0.05, 0.5));
        look.cityBand.value.set(byHour(cityLook.band, sun), byHour(cityLook.bandHome, sun), byHour(cityLook.bandNear, sun));
        const shown = day && look.cityBeam.value.x > 0.01 ? 1 : 0;
        look.cityShadeSize.value.z = shown;
        if (shown) stale = true;
    }
    // Call before a picture. The blocks do not move, so only a new hour costs anything. An empty map
    // is drawn even at night: shaders cannot do with one that was never written.
    let empty = true;
    function drawShadows(renderer) {
        if (!empty && (!stale || !look.cityShadeSize.value.z)) return;
        empty = false;
        stale = false;
        eye.position.copy(look.citySun.value).multiplyScalar(1500);
        eye.up.set(0, 1, 0);
        eye.lookAt(0, 0, 0);
        eye.updateMatrixWorld();
        look.cityShadeView.value.multiplyMatrices(toMap, eye.projectionMatrix).multiply(eye.matrixWorldInverse);
        const before = renderer.getRenderTarget();
        renderer.setRenderTarget(target);
        renderer.render(stageOfShadows, eye);
        renderer.setRenderTarget(before);
    }
    // The graphics card dropped everything
    const renew = () => { empty = true; };
    return { materials, uniforms: look, cast, update, drawShadows, renew };
}

// The tower for the shadow map: one body a storey, without balustrades and plants, so that its
// shadow has a calm edge.
function towerBody(units) {
    const position = [];
    const index = [];
    for (const floor of units.floors) {
        if (floor.n < 2) continue;
        for (const { id } of units.list) {
            if (!units.has(id, floor.n)) continue;
            const ring = units.outline(id, floor.n);
            const first = position.length / 3;
            for (const { x, y, z } of ring) position.push(x, y - units.slab, z, x, y + floor.h - units.slab + 0.05, z);
            const n = ring.length;
            for (let i = 0; i < n; i++) {
                const [a, b] = [first + i * 2, first + ((i + 1) % n) * 2];
                index.push(a, a + 1, b + 1, a, b + 1, b);
            }
            const plan = ring.map(({ x, z }) => new T.Vector2(x, z));
            for (const [a, b, c] of T.ShapeUtils.triangulateShape(plan, [])) index.push(first + a * 2 + 1, first + b * 2 + 1, first + c * 2 + 1);
        }
    }
    const top = units.floors.at(-1);
    const core = new T.CylinderGeometry(9, 9, top.y + 4, 24).toNonIndexed();
    const base = position.length / 3;
    core.translate(0, (top.y + 4) / 2, 0);
    position.push(...core.attributes.position.array);
    for (let i = 0; i < core.attributes.position.count; i++) index.push(base + i);
    const body = new T.BufferGeometry();
    body.setAttribute('position', new T.Float32BufferAttribute(position, 3));
    body.setIndex(index);
    return body;
}
