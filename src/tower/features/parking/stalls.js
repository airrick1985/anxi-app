import * as T from 'three';
import { statuses, types } from './data.js';
import { layer } from './plan.js';

const cells = 8; // glyphs in one row of the picture below
const glyph = 128;
const marks = ['標', '大', ''];

// Digits, the signs for the types and a flash, white on black.
function drawGlyphs() {
    const canvas = Object.assign(document.createElement('canvas'), { width: cells * glyph, height: 2 * glyph });
    const pen = canvas.getContext('2d');
    pen.fillRect(0, 0, canvas.width, canvas.height);
    Object.assign(pen, { fillStyle: '#fff', textAlign: 'center', textBaseline: 'middle' });
    const place = (i) => [((i % cells) + 0.5) * glyph, (Math.floor(i / cells) + 0.5) * glyph];
    [...'0123456789', ...marks].forEach((text, i) => {
        pen.font = `600 ${text > '9' ? 104 : 118}px system-ui, "PingFang TC", sans-serif`;
        pen.fillText(text, ...place(i));
    });
    const [x, y] = place(12);
    pen.beginPath();
    for (const [dx, dy] of [[8, -52], [-32, 8], [-4, 8], [-10, 52], [32, -12], [4, -12], [22, -52]]) pen.lineTo(x + dx, y + dy);
    pen.fill();
    const texture = new T.CanvasTexture(canvas);
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.flipY = false;
    return texture;
}

// All spaces of one level in one draw. Lines, signs and numbers keep their size on the screen,
// and the numbers and signs stay upright however the plan is turned.
export function createStalls(app, most) {
    const geometry = new T.InstancedBufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const tones = statuses.map(({ id }) => new T.Vector3().fromArray(app.color(`--scene-${id}`).convertLinearToSRGB().toArray()));
    const uniforms = {
        glyphs: { value: drawGlyphs() },
        tones: { value: tones },
        right: { value: new T.Vector2(1, 0) },
        up: { value: new T.Vector2(0, -1) },
        unit: { value: 1 }, // device pixels for one pixel of the art direction
        digits: { value: 0 }, // height of the numbers in the latter, 0 without
        sign: { value: 0 }, // the same for the type
        chosen: { value: -1 },
    };
    const material = new T.ShaderMaterial({
        uniforms,
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
            attribute vec4 place, form, code;
            varying vec2 vLocal, vAway;
            flat varying vec4 vForm, vCode;
            flat varying vec2 vHead;
            flat varying int vIndex;
            void main() {
                vec2 nose = place.zw, side = vec2(-nose.y, nose.x);
                vLocal = position.xy * (form.xy + 1.4);
                vAway = side * vLocal.x + nose * vLocal.y;
                vForm = form;
                vCode = code;
                vHead = nose;
                vIndex = gl_InstanceID;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(place.x + vAway.x, 0., place.y + vAway.y, 1.);
            }`,
        fragmentShader: /* glsl */ `
            uniform sampler2D glyphs;
            uniform vec3 tones[3];
            uniform vec2 right, up;
            uniform float unit, digits, sign;
            uniform int chosen;
            varying vec2 vLocal, vAway;
            flat varying vec4 vForm, vCode;
            flat varying vec2 vHead;
            flat varying int vIndex;
            vec4 drawn = vec4(0.);
            void lay(vec3 color, float amount) { drawn = vec4(color, 1.) * amount + drawn * (1. - amount); }
            float box(vec2 p, vec2 r) { vec2 d = abs(p) - r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
            float cover(float d) { return clamp(.5 - d * unit, 0., 1.); }
            // p from the middle of the glyph in units of its height
            float glyphAt(vec2 p, float which, float tall) {
                if (max(abs(p.x), abs(p.y)) > .5) return 0.;
                vec2 at = (vec2(mod(which, ${cells}.), floor(which / ${cells}.)) + vec2(p.x, -p.y) + .5) / vec2(${cells}., 2.);
                return textureLod(glyphs, at, max(0., log2(${glyph}. / (tall * unit)))).r;
            }
            void main() {
                float metre = 1. / (length(vec2(dFdx(vLocal.x), dFdy(vLocal.x))) * unit);
                vec2 p = vLocal * metre, half_ = vForm.xy * metre - 1.;
                vec2 q = vec2(dot(vAway, right), dot(vAway, up)) * metre;
                vec3 tone = tones[int(vForm.z)];
                bool on = vCode.w > .5;
                float edge = box(p, half_);
                bool wide = metre > 6.4; // room for dashes and double lines, the same for all types
                float line = cover(abs(edge) - .8);
                if (vForm.z == 1.) {
                    float along = abs(p.y) > half_.y - 2. ? p.x : p.y;
                    line *= wide ? step(.42, fract(along / 8. + .25)) : 1.;
                } else if (vForm.z == 2. && wide) {
                    line = max(cover(abs(edge) - .5), cover(abs(edge + 3.5) - .5));
                }
                lay(tone, cover(edge) * (on ? .16 : .04));
                lay(tone, line * (on ? 1. : .28));

                // The way from the middle of the space to its nose, on the screen.
                vec2 ahead = vec2(dot(vHead, right), dot(vHead, up));
                float r = min(7., half_.x * .62);
                vec2 s = q - ahead * (half_.y - r - (wide ? 5. : 2.));
                float shape = vForm.z == 0. ? length(s) - r : vForm.z == 1. ? (abs(s.x) + abs(s.y) - r * 1.2) * .707 : box(s, vec2(r * .86));
                lay(tone, cover(shape) * (on ? 1. : .28));
                if (on && sign > 0.) lay(vec3(1.), glyphAt((q + ahead * (half_.y - sign * .5 - 3.)) / sign, 10. + vForm.w, sign));
                if (on && digits > 0.) {
                    // Behind the status, in the middle once there is a sign at the other end.
                    vec2 n = (q + ahead * (sign > 0. ? 0. : r + 2.)) / digits;
                    float column = floor(n.x / .6 + 1.5);
                    if (column >= 0. && column < 3.) {
                        float digit = column < 1. ? vCode.x : column < 2. ? vCode.y : vCode.z;
                        n.x -= (column - 1.) * .6;
                        if (abs(n.x) < .3) lay(vec3(1.), glyphAt(n, digit, digits));
                    }
                }
                if (vIndex == chosen) lay(vec3(1.), cover(abs(box(p, half_ + 4.5)) - 1.5));
                if (drawn.a < .002) discard;
                gl_FragColor = drawn;
            }`,
    });
    const mesh = new T.Mesh(geometry, material);
    mesh.name = 'Parking stalls';
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.userData.noPick = true;
    mesh.layers.set(layer);
    mesh.renderOrder = 1;
    app.scene.add(mesh);

    // Room for the fullest level: three.js notes how many there can be at the first drawing.
    const [place, form, code] = ['place', 'form', 'code'].map((name) => {
        const attribute = new T.InstancedBufferAttribute(new Float32Array(most * 4), 4);
        geometry.setAttribute(name, attribute);
        return attribute;
    });
    // shows(spot) → whether the filter lets it through
    function set(spots, shows, chosen, y) {
        spots.forEach((spot, i) => {
            const turn = (spot.angle * Math.PI) / 180;
            place.setXYZW(i, spot.x, spot.z, Math.cos(turn), -Math.sin(turn));
            form.setXYZW(i, spot.w / 2, spot.d / 2, statuses.findIndex(({ id }) => id === spot.status), types.findIndex(({ id }) => id === spot.type));
            code.setXYZW(i, ...[...spot.code.padStart(3, '0').slice(-3)].map(Number), Number(shows(spot)));
        });
        for (const attribute of [place, form, code]) attribute.needsUpdate = true;
        geometry.instanceCount = spots.length;
        uniforms.chosen.value = spots.indexOf(chosen);
        mesh.position.y = y + 0.4;
        app.draw();
    }
    return { mesh, uniforms, set };
}
