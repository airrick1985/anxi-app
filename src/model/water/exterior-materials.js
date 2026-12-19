import { noiseTexture } from '../noise.js';
import { balconyLamps, nightFunctions, nightLevels, nightShader } from './exterior-night.js';
import * as THREE from 'three';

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
    // Attenuate grazing light under overhangs without adding an artificial horizon.
    return skyRadiance(ray, blur) * mix(.38, .95, smoothstep(-.34, .47, ray.y));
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
        float shadeAtHead = min(abs(xsPosition.y-7.5),abs(xsPosition.y-3.7));
        float shade = mix(.46,.83,smoothstep(.0,.46,shadeAtHead));
        tint = vec3(.63,.73,.81)*shade;
    #endif
    vec3 interior = .44*(outgoingLight-totalEmissiveRadiance) + totalEmissiveRadiance*.82;
    #ifdef XS_LOBBY
        interior *= 1. - .60*xsNight*smoothstep(4.,5.,xsPosition.y);
    #endif
#endif
outgoingLight = ((1.-coat)*interior + coat*surroundings*tint + totalSpecular*.6)*seal;
`;

const waterNormals = /* glsl */ `
uniform float xsTime;
vec2 slopeAt(vec2 p) {
    return texture2D(xsNoise,p).rg*2.-1.;
}
vec2 waterSlope(vec2 p) {
    float t = xsTime;
    vec2 flow = vec2(.108,.063)*t;
    vec2 warp = slopeAt(p*.27-flow*.21);
    vec2 n = slopeAt((p-flow)*.71+.042*warp);
    n += .65*slopeAt(mat2(.8,.6,-.6,.8)*p*1.52+vec2(.058,-.096)*t);
    n += .28*slopeAt(p*3.4-flow*.72+.038*n);
    vec2 radial = p-vec2(-23.39,-5.71);
    float d = length(radial);
    n += .67*radial/max(d,.03)*cos(27.*d-4.7*t+.5*warp.x)*exp(-d*.96);
    return n*.089;
}
`;

const water = /* glsl */ `
vec3 ray = normalize(xsEye-xsPosition);
// Inverse of the 122.68 degree plan bearing.
vec2 plan = mat2(.84170,.53995,.53995,-.84170)*xsPosition.xz;
vec2 slope = waterSlope(plan);
vec2 wave = mat2(.84170,.53995,.53995,-.84170)*slope;
vec3 normalW = normalize(vec3(wave.x,1.,wave.y));
vec3 reflection = reflect(-ray,normalW);
float facing = clamp(dot(ray,normalW),0.,1.);
float f = .14+.84*pow(1.-facing,3.2);
vec3 sky = environment(reflection,1.,.58);
vec3 bounced = localReflection(sky, wave*.205);
vec3 pebble = texture2D(map, vMapUv + slope*.28).rgb;
float caustic = pow(max(0.,1.-abs(texture2D(xsNoise,plan*.66+slope*.39+xsTime*.031).b-.53)*8.),4.);
vec3 bed = pebble*vec3(.24,.39,.38)*(totalDiffuse+vec3(.065))*(.94+.57*caustic);
vec3 sunRay = xsSun;
float glint = pow(max(0.,dot(sunRay,reflection)),430.);
outgoingLight = mix(bed,bounced,f) + vec3(1.,.89,.63)*glint*(1.-xsNight)*smoothstep(.0,.1,xsSun.y)*2.7;
`;

// The creek runs toward decreasing surveyed levels. Its moving ripples are
// independent from the rock-centred wave pattern of the courtyard pond.
const current = /* glsl */ `
vec2 site = mat2(.84170,.53995,.53995,-.84170)*xsPosition.xz;
vec2 along = mat2(.818,-.575,.575,.818)*site;
vec2 drift = vec2(xsTime*.42,0.);
vec2 ripple = slopeAt((along-drift)*vec2(.45,.87))
    + .61*slopeAt((along-drift*.64)*vec2(.94,1.58)+.04*sin(along*.8));
vec3 ray = normalize(xsEye-xsPosition);
vec3 n = normalize(vec3(ripple.x*.135,1.,ripple.y*.115));
vec3 reflected = reflect(-ray,n);
float f = .19+.72*pow(1.-clamp(dot(n,ray),0.,1.),3.4);
vec3 sky = localReflection(environment(reflected,1.,.75),ripple*.017);
float glint = pow(max(0.,dot(xsSun,reflected)),220.)*(1.-xsNight);
float fleck = texture2D(xsNoise,(along-drift)*vec2(.11,.38)).b;
vec3 stream = (totalDiffuse + vec3(.015,.071,.055)*(1.-xsNight*.85))*(.55+.83*fleck);
float lightBand = abs(site.y-27.1-.066*site.x);
float overhead = smoothstep(2.6,7.,lightBand);
stream *= .38+.62*overhead;
sky *= .55+.45*overhead;
outgoingLight = mix(stream,sky,f) + vec3(1.,.89,.67)*glint*.68;
`;

const metal = /* glsl */ `
vec3 eyeRay=normalize(xsEye-xsPosition);
vec3 metalN=normalize(cross(dFdx(xsPosition),dFdy(xsPosition)));
vec3 refl=reflect(-eyeRay,metalN);
float edgeLight=pow(1.-abs(dot(eyeRay,metalN)),3.);
vec3 imageLight=environment(refl,xsPosition.y,3.0);
outgoingLight += imageLight*diffuseColor.rgb*(.31+.53*edgeLight);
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
float head = min(abs(xsPosition.y-4.02),abs(xsPosition.y-7.57));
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

export function finishExterior(root, { atmosphere }) {
    const noise = noiseTexture();
    const uniforms = {
        xsNoise: { value: noise },
        xsEye: { value: new THREE.Vector3() },
        xsSun: { value: new THREE.Vector3(74, 65, -15).normalize() },
        xsTime: { value: 0 },
        xsNight: { value: 0 },
        xsCircuits: { value: new THREE.Vector3() },
    };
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
        'Garden rock': 0.72,
        'Standing stone': 0.64,
        'Garden stepping stones': 0.38,
        'Garden gravel': 0.48,
        Lawn: 0.31,
        Hedges: 0.29,
        Bark: 0.34,
        'Site masonry': 0.38,
        'Site asphalt': 0.12,
        'Site concrete': 0.19,
    };
    root.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material,
            name = m.name;
        // The GLB leaves normals implicit for flat facades. Three also needs
        // vertex normals to offset shadow lookups on the receiving surface.
        if (!o.geometry.hasAttribute('normal')) o.geometry.computeVertexNormals();
        o.receiveShadow = true;
        o.castShadow = name !== 'Garden pool' && name !== 'Site creek' && name !== 'Smoked balustrade';
        if (m.map) m.map.anisotropy = m.alphaTest ? 2 : 8;
        if (bump[name] && m.map) {
            m.bumpMap = m.map;
            m.bumpScale = bump[name];
        }
        const pond = name === 'Garden pool',
            stream = name === 'Site creek',
            front = name === 'Lobby glazing',
            guard = name === 'Smoked balustrade';
        const windowPane = guard || front || name === 'Insulated glass' || name === 'Interior glass';
        const bronze = ['Champagne bronze', 'Bronze blades', 'Crown uplight', 'Aluminium'].includes(name);
        const rose = name === 'Rose gold entrance';
        const lighting = nightShader(name);
        if (!pond && !stream && !windowPane && !bronze && !rose && !lighting) return;
        if (guard) {
            m.transparent = true;
            m.depthWrite = false;
            m.forceSinglePass = true;
            o.renderOrder = 1;
        }
        if (rose) trim = o;
        const projected = front || rose ? entry : mirrorUniforms();
        if (pond || front || stream)
            mirrors[stream ? 'creek' : pond ? 'pond' : 'front'] = { mesh: o, ...projected };
        const finish = stream
            ? current
            : rose
              ? roseGold
              : pond
                ? water
                : bronze
                  ? metal
                  : windowPane
                    ? glazing
                    : '';
        m.customProgramCacheKey = () =>
            'water-sky-' + (m.alphaTest ? 'foliage' : name);
        m.onBeforeCompile = (shader) => {
            Object.assign(shader.uniforms, uniforms, projected, atmosphere.uniforms);
            shader.vertexShader =
                'varying vec3 xsPosition;\n' +
                shader.vertexShader.replace(
                    '#include <begin_vertex>',
                    '#include <begin_vertex>\nxsPosition=position;',
                );
            const defines = guard ? '#define XS_GUARD\n' : front ? '#define XS_LOBBY\n' : '';
            shader.fragmentShader =
                defines +
                atmosphere.glsl +
                optics +
                (lighting ? nightFunctions : '') +
                (pond || stream ? waterNormals : '') +
                shader.fragmentShader.replace(
                    '#include <opaque_fragment>',
                    finish + '\n' + lighting + '\n#include <opaque_fragment>',
                );
        };
        m.needsUpdate = true;
    });
    const lamps = balconyLamps(THREE, uniforms);
    root.add(lamps);
    return {
        trim,
        mirrors,
        noise,
        sun(direction) {
            uniforms.xsSun.value.copy(direction).normalize();
        },
        theme(night, levels = nightLevels()) {
            uniforms.xsCircuits.value.set(levels.balcony, levels.screen, levels.crown);
            uniforms.xsNight.value = Number(night);
            lamps.visible = night * levels.balcony > 0.001;
        },
        update(camera, seconds) {
            root.updateWorldMatrix(true, false);
            camera.getWorldPosition(uniforms.xsEye.value);
            root.worldToLocal(uniforms.xsEye.value);
            uniforms.xsTime.value = seconds;
        },
    };
}

export function setSunlight({ sun, hemi, exterior }, light) {
    const { east, north, up, strength, dusk, warmth } = light;
    const direction = new THREE.Vector3(east, up, -north);
    exterior.sun(direction);
    const levels = nightLevels(light.minute);
    exterior.theme(dusk, levels);
    sun.position.copy(sun.target.position).addScaledVector(direction, 200);
    sun.intensity = strength;
    sun.color.set(0xfff3e0).lerp(new THREE.Color(0xff9755), warmth);
    hemi.intensity = 1.74 - dusk * 0.76;
    hemi.color
        .set(0xfffdff)
        .lerp(new THREE.Color(0xffdec4), warmth * 0.36)
        .lerp(new THREE.Color(0xcad8ff), dusk);
    return levels;
}
