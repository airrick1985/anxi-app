import { noiseTexture } from '../noise.js';
import * as THREE from 'three';
import { balconyLights, lightSurfaces } from './exterior-lighting.js';

// Reflection rays use glTF axes (east, up, south).
const optics = /* glsl */ `
varying vec3 xsPosition;
uniform vec3 xsEye;
uniform float xsNight;
uniform vec3 xsSun;
uniform sampler2D xsNoise;
uniform sampler2D xsMirror;
uniform mat4 xsProjection;
uniform float xsMirrorMix;

vec3 environment(vec3 ray, float height, float blur) {
    float exposure = mix(.19,.78,smoothstep(-.22,.28,ray.y));
    return skyRadiance(ray,blur)*exposure;
}

vec3 localReflection(vec3 fallbackColor, vec2 distortion) {
    if (xsMirrorMix < .001) return fallbackColor;
    vec4 clip = xsProjection * vec4(xsPosition,1.);
    vec2 st = clip.xy / clip.w * .5 + .5 + distortion;
    vec2 edge = min(st,1.-st);
    float weight = xsMirrorMix * smoothstep(0.,.025,min(edge.x,edge.y));
    vec4 nearColor = texture2D(xsMirror,st);
    return mix(fallbackColor,nearColor.rgb,weight*nearColor.a);
}
`;

const glazing = /* glsl */ `
vec3 eyeRay = normalize(xsEye-xsPosition);
vec3 paneN = normalize(cross(dFdx(xsPosition),dFdy(xsPosition)));
vec2 uv = vMapUv;
vec2 border = min(uv,1.-uv);
float rim = min(border.x,border.y);
vec2 bend = (uv-.5)*(.007+.033*exp(-rim*48.));
vec3 lateral = normalize(cross(vec3(0.,1.,0.),paneN));
paneN = normalize(paneN + lateral*bend.x + vec3(0.,bend.y,0.));
float incidence = clamp(dot(paneN,eyeRay),0.,1.);
float fresnel = pow(1.-incidence,5.);
vec3 reflected = reflect(-eyeRay,paneN);
vec3 surroundings = environment(reflected,xsPosition.y,.24);
#ifdef XS_LOBBY
    surroundings = localReflection(surroundings,bend*.65);
#endif
float seal = mix(.31,1.,smoothstep(0.,.023,rim));
surroundings += .095 * exp(-abs(rim-.018)*224.);
#ifdef XS_GUARD
    float coat = .46 + .46*fresnel + .07*(1.-incidence);
    vec3 tint = vec3(.67,.81,1.);
    diffuseColor.a = mix(.77,.98,1.-incidence);
    vec3 interior = outgoingLight*.39;
#else
    float coat = .32 + .59*fresnel + .08*(1.-incidence);
    vec3 tint = vec3(.66,.83,1.);
    #ifdef XS_LOBBY
        coat = .34 + .6*fresnel;
        // Inset glazing below the lintels, with a deeper overhang above the doors.
        float shadeAtHead = min(abs(xsPosition.y-7.65),abs(xsPosition.y-4.52));
        float shade = mix(.46,.83,smoothstep(.0,.46,shadeAtHead));
        tint = vec3(.63,.73,.81)*shade;
    #endif
    vec3 interior = .44*(outgoingLight-totalEmissiveRadiance) + totalEmissiveRadiance*.82;
    #ifdef XS_LOBBY
        float floorGlow = smoothstep(.05,2.66,xsPosition.y);
        interior *= 1. + xsNight*(.06+.31*floorGlow-.54*smoothstep(4.,5.,xsPosition.y));
        interior += xsNight*vec3(.32,.145,.047)*exp(-abs(xsPosition.y-3.8)*.68);
    #else
        // Let the balcony lighting lead. Keep residential windows subdued.
        vec3 unlit = .17*(outgoingLight-totalEmissiveRadiance);
        float level = floor((xsPosition.y-5.1)/3.1);
        float occupied = .04+.11*pow(.5+.5*cos(level*2.4),3.);
        interior = mix(interior,unlit+totalEmissiveRadiance*occupied,xsNight);
    #endif
#endif
outgoingLight = ((1.-coat)*interior + coat*surroundings*tint + totalSpecular*.6)*seal;
#ifdef XS_GUARD
    // Light through the centre balconies, reflected blue hour on the outer panes.
    float a = radians(52.25);
    float x = dot(xsPosition.xz,vec2(sin(a),-cos(a)));
    float depth = dot(xsPosition.xz,vec2(cos(a),sin(a)));
    float central = (1.-smoothstep(2.61,2.8,abs(x)))*smoothstep(12.,13.,depth);
    float curtain = .69+.31*texture2D(map,vMapUv).r;
    outgoingLight += xsNight*vec3(.37,.256,.177)*central*curtain*seal;
#endif
`;

const metal = /* glsl */ `
vec3 eyeRay=normalize(xsEye-xsPosition);
vec3 metalN=normalize(cross(dFdx(xsPosition),dFdy(xsPosition)));
vec3 refl=reflect(-eyeRay,metalN);
float edgeLight=pow(1.-abs(dot(eyeRay,metalN)),3.);
vec3 imageLight=environment(refl,xsPosition.y,3.0);
outgoingLight += imageLight*diffuseColor.rgb*(.31+.53*edgeLight);
#ifdef XS_CROWN
    // Fade amber uplight along the gold fins from the roof terrace.
    float rise = max(0.,xsPosition.y-48.78);
    float graze = .34+.66*abs(dot(metalN.xz,vec2(.791,-.612)));
    outgoingLight += xsNight*(vec3(1.55,.76,.255)*exp(-rise*.39)*graze-totalEmissiveRadiance);
#endif
`;

// Brushed conductive finish on the entry only. The front and two rolled edge
// sections reflect different parts of the environment as the viewer moves.
const roseGold = /* glsl */ `
vec3 viewRay = normalize(xsEye-xsPosition);
vec3 n = normalize(cross(dFdx(xsPosition),dFdy(xsPosition)));
vec3 across = dFdx(xsPosition)*dFdy(vMapUv.y)-dFdy(xsPosition)*dFdx(vMapUv.y);
across /= max(length(across),1e-9);
float grain = texture2D(xsNoise,vec2(vMapUv.x*4.7,vMapUv.y*.19)).r-.5;
float roll = (vMapUv.x-.5)*.071 + grain*.005;
n = normalize(n+across*roll);
float facing = clamp(dot(n,viewRay),0.,1.);
vec3 ray = reflect(-viewRay,n);
vec3 sceneLight = environment(ray,xsPosition.y,2.55);
if (xsMirrorMix > .0) {
    vec2 delta = vec2(roll*.026,.009);
    vec3 soft = localReflection(sceneLight,vec2(0.))*.4
        + localReflection(sceneLight,delta)*.3 + localReflection(sceneLight,-delta)*.3;
    sceneLight = mix(sceneLight,soft,.56*smoothstep(.8,.99,facing));
}
vec3 rose = mix(vec3(1.,.50,.385),vec3(1.,.87,.78),pow(1.-facing,3.));
vec3 highlight = normalize(vec3(.44,.63,-.64));
float ribbon = pow(max(0.,1.-abs(dot(ray,highlight)-.46)),14.);
float skyBand = smoothstep(-.11,.12,ray.y);
float edge = 1.-smoothstep(.0,.038,min(vMapUv.x,1.-vMapUv.x));
float stripe = dot(ray,normalize(vec3(.63,.78,-.16)));
float shine = .53*exp(-abs(stripe-.315)*45.) + .38*exp(-abs(stripe-.48)*34.);
shine += .92*exp(-abs(stripe-.612)*68.)+.42*exp(-abs(stripe-.755)*45.);
float brushed = texture2D(map,vMapUv).r;
// Broad brushed faces are less reflective than the narrow polished bevels.
float sill = smoothstep(4.12,5.25,xsPosition.y);
float recess = mix(.78,.88,sill);
// Occlusion at the door head, canopy soffit and upper reveal.
float head = min(abs(xsPosition.y-4.02),abs(xsPosition.y-7.657));
if (xsPosition.y < 4.97) head = min(head,4.97-xsPosition.y);
float shade = mix(.39,1.,smoothstep(.0,.29,head));
float daylight = .157+.055*skyBand+.12*ribbon+.205*shine;
vec3 satin = (sceneLight*.43+vec3(daylight))*rose*(.5+.54*brushed);
// Warm light from the two wall sconces, stronger near the doorway.
float warm = .038 + .074*exp(-abs(xsPosition.y-4.1)*.94);
outgoingLight = (satin * mix(1.,.32,xsNight)*(.95+grain*.07) + xsNight*rose*warm
    + totalSpecular*.28 + diffuseColor.rgb*.065)*recess*shade
    + vec3(1.,.77,.61)*edge*.145;
`;

export function finishExterior(root, { sky }) {
    const noise = noiseTexture();
    const uniforms = {
        xsNoise: { value: noise },
        xsEye: { value: new THREE.Vector3() },
        xsSun: { value: new THREE.Vector3(74, 65, -15).normalize() },

        xsNight: { value: 0 },
    };
    sky.uniforms.cloudNoise.value = noise;
    Object.assign(uniforms, sky.uniforms);
    const mirrors = {};
    let trim;
    const mirrorUniforms = () => ({
        xsMirror: { value: null },
        xsMirrorMix: { value: 0 },
        xsProjection: { value: new THREE.Matrix4() },
    });
    // The door trim shares the glazing reflection, filtered across the brushed surface.
    const entry = mirrorUniforms();
    const bump = {
        'Honed stone': 0.32,
        'Ivory ceramic': 0.19,
        'Graphite tile': 0.27,
        'Fluted spandrel': 0.26,
        'Granite promenade': 0.48,
        'Roof pavers': 0.35,
        Basalt: 0.47,
        'Silver limestone': 0.32,
        'Play court': 0.09,
        Lawn: 0.31,
        Hedges: 0.29,
        Bark: 0.34,
    };
    root.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material,
            name = m.name;
        // The GLB leaves normals implicit for flat facades. Three also needs
        // vertex normals to offset shadow lookups on the receiving surface.
        if (!o.geometry.hasAttribute('normal')) o.geometry.computeVertexNormals();
        o.receiveShadow = true;
        o.castShadow = name !== 'Smoked balustrade';
        if (m.map) m.map.anisotropy = m.alphaTest ? 2 : 8;
        if (bump[name] && m.map) {
            m.bumpMap = m.map;
            m.bumpScale = bump[name];
        }
        const front = name === 'Lobby glazing',
            guard = name === 'Smoked balustrade';
        const windowPane = guard || front || name === 'Insulated glass' || name === 'Interior glass';
        const bronze = ['Champagne bronze', 'Bronze blades', 'Crown uplight', 'Aluminium'].includes(name);
        const rose = name === 'Rose gold entrance';
        lightSurfaces(m, uniforms.xsNight);
        if (!windowPane && !bronze && !rose) return;
        if (guard) {
            m.transparent = true;
            m.depthWrite = false;
            m.forceSinglePass = true;
            o.renderOrder = 1;
        }
        if (rose) trim = o;
        const projected = front || rose ? entry : mirrorUniforms();
        if (front) mirrors.front = { mesh: o, ...projected };
        const crown = name === 'Crown uplight';
        const kind = crown ? 'crown' : rose ? 'rose' : front ? 'front' : guard ? 'guard' : bronze ? 'metal' : 'window';
        m.customProgramCacheKey = () => 'garden-sky-' + kind;
        m.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, uniforms, projected);
            shader.vertexShader =
                'varying vec3 xsPosition;\n' +
                shader.vertexShader.replace(
                    '#include <begin_vertex>',
                    '#include <begin_vertex>\nxsPosition=position;',
                );
            const defines = crown ? '#define XS_CROWN\n' : guard ? '#define XS_GUARD\n' : front ? '#define XS_LOBBY\n' : '';
            shader.fragmentShader =
                defines +
                sky.shader + '\n' +
                optics +
                shader.fragmentShader.replace(
                    '#include <opaque_fragment>',
                    (rose ? roseGold : bronze ? metal : glazing) + '\n#include <opaque_fragment>',
                );
        };
        m.needsUpdate = true;
    });
    const lamps = balconyLights(root, uniforms);
    return {
        trim,
        mirrors,
        noise,
        sun(direction) {
            uniforms.xsSun.value.copy(direction).normalize();
        },
        theme(night) {
            uniforms.xsNight.value = Number(night);
            lamps.visible = night > 0;
        },
        update(camera, seconds) {
            root.updateWorldMatrix(true, false);
            camera.getWorldPosition(uniforms.xsEye.value);
            root.worldToLocal(uniforms.xsEye.value);
        },
    };
}

export function setSunlight({ sun, hemi, exterior }, light) {
    const { east, north, up, strength, dusk, warmth } = light;
    const direction = new THREE.Vector3(east, up, -north);
    exterior.sun(direction);
    exterior.theme(dusk);
    sun.position.copy(sun.target.position).addScaledVector(direction, 200);
    sun.intensity = strength;
    sun.color.set(0xfff3e0).lerp(new THREE.Color(0xff9755), warmth);
    hemi.intensity = 1.74 - dusk * 0.76;
    hemi.color
        .set(0xfffdff)
        .lerp(new THREE.Color(0xffdec4), warmth * 0.36)
        .lerp(new THREE.Color(0xcad8ff), dusk);
}
