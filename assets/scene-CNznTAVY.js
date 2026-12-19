import{a as E,F as B,S as U,A as O,k as j,M as F,p as k,C as _,e as Y,f as X,o as G,B as q,g as I,b as V,j as T,h as W,n as H,V as K}from"./viewer-CpSXBanS.js";import{n as Q}from"./noise-B5MukzvM.js";import"./shims-BK3iYsae.js";const Z=`
vec2 planXY(vec3 v) {
    float a = radians(52.25);
    return mat2(sin(a),-cos(a),cos(a),sin(a))*vec2(v.x,-v.z) + vec2(15.65,20.70);
}
float pool(vec2 delta, vec2 radius) {
    vec2 q = delta/radius;
    return exp(-dot(q,q));
}
`,J=`
vec2 p = planXY(xsPosition);
float h = xsPosition.y;
vec3 facadePoint = vec3(p.x,h,p.y);
vec3 n = abs(normalize(cross(dFdx(facadePoint),dFdy(facadePoint))));
if (xsNight > 0.) {
    vec3 gold = vec3(1.,.575,.26);
    // The side elevations are in shade. Keep the street-facing piers cool.
    vec3 ambient = vec3(1.05,.98,.91)*(1.-.76*n.x);
    if (h > 48.72) outgoingLight -= totalEmissiveRadiance*xsNight;
    outgoingLight *= mix(vec3(1.),ambient,xsNight);
    float wash = 0.;
    if (h > 48.72) {
        // Uplights graze the inner faces of the roof fins. Evaluate per pixel
        // across the seam between the two stone materials in the mesh.
        float rise = max(0.,h-48.78);
        float front = 1.-smoothstep(7.2,9.2,p.y);
        float side = smoothstep(12.,14.,abs(p.x-15.65)) * (1.-smoothstep(6.8,8.5,abs(p.y-20.7)));
        float rear = smoothstep(32.,34.,p.y);
        float reveal = max(n.x*max(front,rear),n.z*side);
        float ledge = smoothstep(48.72,48.93,h);
        wash = ledge*(.045*max(front+rear,side)+1.08*reveal)*exp(-.42*rise)*(1.-n.y);
    } else if (h>5. && p.y<10.) {
        // Two recessed downlights per storey flank the wider central loggia.
        float fall = mod(7.70-h,3.1);
        float dx = min(abs(p.x-8.08),abs(p.x-23.1));
        float width = .36+.48*fall;
        float cone = exp(-dx*dx/(width*width)-fall*1.12);
        float inset = smoothstep(5.72,6.7,p.y)*(1.-smoothstep(7.2,8.1,p.y));
        wash = cone*(.045+.72*inset)*(1.-.74*n.y);
        float central = 1.-smoothstep(2.65,2.8,abs(p.x-15.72));
        float recess = smoothstep(6.58,7.52,p.y);
        float cove = exp(-.76*mod(8.34-h,3.1));
        wash += central*recess*(.035+.41*cove+.04*n.y)*(.7+.3*cos(2.4*(p.x-15.7)));
        wash += central*n.y*.11*exp(-abs(p.y-7.14)*2.7);
    }
    if (h<7.75 && p.y<9.) {
        // Light from the four lanterns, lobby transom and garage threshold.
        float dx = min(abs(p.x-12.52),abs(p.x-18.68));
        dx = min(dx,min(abs(p.x-9.49),abs(p.x-21.19)));
        wash += .39*pool(vec2(dx,h-2.86),vec2(.65,1.68))*exp(-abs(p.y-5.6));
        wash += .34*pool(p-vec2(15.6,6.3),vec2(3.4,2.4))*exp(-.24*abs(h));
        float jamb = min(abs(p.x-23.6),abs(p.x-28.65));
        wash += (.43*exp(-jamb*jamb*1.7)+.07)*pool(vec2(p.y-6.7,h+.56),vec2(1.45,1.77));
    }
    // The garage recedes behind the drive. Fade uplight along its side walls.
    if (h<3. && p.x>23.4 && p.x<29.6 && p.y>7.) {
        float depth = max(0.,p.y-7.);
        wash += .31*exp(-depth*.56)*exp(-abs(h+.42)*1.4);
    }
    outgoingLight += xsNight*gold*wash;
}
`,$=`
vec2 p = planXY(xsPosition);
if (xsNight > 0. && p.y<6.5) {
    // Pools under the frontage trees, fading up the trunks into the canopy.
    float h = max(0.,xsPosition.y+.064*p.x-.65);
    // Plan centres of the seven LA-06 street trees, including the two new wells.
    vec2 trees[7] = vec2[7](vec2(3.44,.49),vec2(7.4,.04),vec2(11.25,-.35),
        vec2(20.14,-1.18),vec2(33.16,-1.05),vec2(40.98,-.65),vec2(45.09,-.21));
    float radius = .66+.27*h;
    float beam = 0.;
    for (int i=0;i<7;i++) beam = max(beam,pool(p-trees[i],vec2(radius,1.35*radius)));
    float fill = pool(p-vec2(5.8,4.),vec2(5.6,1.4));
    outgoingLight += diffuseColor.rgb*vec3(1.,.72,.34)*xsNight*(beam*1.35+fill*.58)*exp(-h*.4);
}
`;function ee(t,n){const c=t.name,o=t.alphaTest>0||c==="Bark";!o&&!["Ivory ceramic","Stone reveal","Honed stone","Graphite tile","Fluted spandrel","Granite promenade","Basalt","Pale granite","Planter granite","Court pavers","Ramp cladding","Pebble bed","Stone inlay"].includes(c)||(t.customProgramCacheKey=()=>o?"garden-garden":"garden-stone",t.onBeforeCompile=i=>{i.uniforms.xsNight=n,i.vertexShader=`varying vec3 xsPosition;
`+i.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
xsPosition=position;`),i.fragmentShader=`uniform float xsNight; varying vec3 xsPosition;
`+Z+i.fragmentShader.replace("#include <opaque_fragment>",(o?$:J)+`
#include <opaque_fragment>`)})}function te(t,n){const c=[],o=F.degToRad(52.25);for(let r=0;r<14;r++)for(const[v,p]of[[8.08,6.04],[23.1,6.45]]){const e=v-15.65,a=p-20.7;c.push(e*Math.sin(o)-a*Math.cos(o),7.637+r*3.1,-e*Math.cos(o)-a*Math.sin(o))}const i=new E;i.setAttribute("position",new B(c,3));const h=new U({transparent:!0,blending:O,depthWrite:!1,uniforms:{xsNight:n.xsNight,xsEye:n.xsEye,heightPx:{value:900}},vertexShader:`
            uniform vec3 xsEye;
            uniform float heightPx;
            varying float visibility;
            void main(){
                vec3 eye = xsEye-position;
                float d = max(1.,length(eye));
                visibility = smoothstep(-.025,.055,-eye.y/d)*smoothstep(0.,.22,dot(eye,vec3(.612,0.,.791))/d);
                gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
                gl_PointSize = clamp(heightPx*3.6/d,3.,94.);
            }`,fragmentShader:`
            uniform float xsNight;
            varying float visibility;
            void main(){
                vec2 p = gl_PointCoord-.5;
                float r = length(p);
                float halo = .56*exp(-9.*r)+.27*exp(-abs(p.y)*84.-abs(p.x)*7.);
                float bulb = 1.-smoothstep(.023,.079,r);
                gl_FragColor = vec4((vec3(1.,.68,.29)*halo+vec3(1.,.88,.62)*bulb),xsNight*visibility);
            }`}),d=new j(i,h);return d.visible=!1,d.renderOrder=2,d.onBeforeRender=r=>{h.uniforms.heightPx.value=r.domElement.height},t.add(d),d}const oe=`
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
`,se=`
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
`,ae=`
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
`,ie=`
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
`;function ne(t,{sky:n}){const c=Q(),o={xsNoise:{value:c},xsEye:{value:new k},xsSun:{value:new k(74,65,-15).normalize()},xsNight:{value:0}};n.uniforms.cloudNoise.value=c,Object.assign(o,n.uniforms);const i={};let h;const d=()=>({xsMirror:{value:null},xsMirrorMix:{value:0},xsProjection:{value:new Y}}),r=d(),v={"Honed stone":.32,"Ivory ceramic":.19,"Graphite tile":.27,"Fluted spandrel":.26,"Granite promenade":.48,"Roof pavers":.35,Basalt:.47,"Silver limestone":.32,"Play court":.09,Lawn:.31,Hedges:.29,Bark:.34};t.traverse(e=>{if(!e.isMesh)return;const a=e.material,f=a.name;e.geometry.hasAttribute("normal")||e.geometry.computeVertexNormals(),e.receiveShadow=!0,e.castShadow=f!=="Smoked balustrade",a.map&&(a.map.anisotropy=a.alphaTest?2:8),v[f]&&a.map&&(a.bumpMap=a.map,a.bumpScale=v[f]);const w=f==="Lobby glazing",m=f==="Smoked balustrade",u=m||w||f==="Insulated glass"||f==="Interior glass",P=["Champagne bronze","Bronze blades","Crown uplight","Aluminium"].includes(f),y=f==="Rose gold entrance";if(ee(a,o.xsNight),!u&&!P&&!y)return;m&&(a.transparent=!0,a.depthWrite=!1,a.forceSinglePass=!0,e.renderOrder=1),y&&(h=e);const L=w||y?r:d();w&&(i.front={mesh:e,...L});const R=f==="Crown uplight",C=R?"crown":y?"rose":w?"front":m?"guard":P?"metal":"window";a.customProgramCacheKey=()=>"garden-sky-"+C,a.onBeforeCompile=S=>{Object.assign(S.uniforms,o,L),S.vertexShader=`varying vec3 xsPosition;
`+S.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
xsPosition=position;`);const s=R?`#define XS_CROWN
`:m?`#define XS_GUARD
`:w?`#define XS_LOBBY
`:"";S.fragmentShader=s+n.shader+`
`+oe+S.fragmentShader.replace("#include <opaque_fragment>",(y?ie:P?ae:se)+`
#include <opaque_fragment>`)},a.needsUpdate=!0});const p=te(t,o);return{trim:h,mirrors:i,noise:c,sun(e){o.xsSun.value.copy(e).normalize()},theme(e){o.xsNight.value=Number(e),p.visible=e>0},update(e,a){t.updateWorldMatrix(!0,!1),e.getWorldPosition(o.xsEye.value),t.worldToLocal(o.xsEye.value)}}}function re({sun:t,hemi:n,exterior:c},o){const{east:i,north:h,up:d,strength:r,dusk:v,warmth:p}=o,e=new k(i,d,-h);c.sun(e),c.theme(v),t.position.copy(t.target.position).addScaledVector(e,200),t.intensity=r,t.color.set(16774112).lerp(new _(16750421),p),n.intensity=1.74-v*.76,n.color.set(16776703).lerp(new _(16768708),p*.36).lerp(new _(13293823),v)}const pe="/assets/scene-DFF2uh2P.glb",A=`
uniform sampler2D cloudNoise;
uniform vec3 skySun;
uniform float skyNight, skyAmber, skyQuiet;

vec3 skyRadiance(vec3 d, float blur) {
    float h = smoothstep(-.14,.62,d.y);
    float below = smoothstep(.08,.94,-d.y);
    float sun = max(0.,dot(d,skySun));
    float warm = pow(sun,4.);
    float low = exp(-abs(d.y)*5.);
    vec3 day = mix(vec3(.77,.882,.963),vec3(.108,.36,.738),pow(h,.58));
    day = mix(day,vec3(.46,.702,.927),below);
    vec3 evening = mix(vec3(.94,.57,.394),vec3(.122,.18,.39),smoothstep(-.08,.4,d.y));
    evening += vec3(.38,.098,.008)*warm*low;
    vec3 night = mix(vec3(.034,.074,.157),vec3(.0018,.006,.023),pow(h,.44));
    night *= (1.-skyQuiet*.65)*(1.-below*.52);
    evening = mix(evening,vec3(.54,.36,.43),below);
    vec3 color = mix(mix(day,night,skyNight),evening,skyAmber*.9);

    vec2 uv = d.xz/(.23+abs(d.y))*.34;
    uv += vec2(.43,.33)*below;
    float c = texture2D(cloudNoise,uv,blur).b*.67
            + texture2D(cloudNoise,uv*3.13,blur).b*.23
            + texture2D(cloudNoise,uv*7.73,blur).b*.10;
    float veil = smoothstep(.604,.865,c)*(smoothstep(.015,.16,d.y)+.56*below);
    vec3 silver = mix(vec3(1.),night*1.75,skyNight);
    silver = mix(silver,vec3(1.23,.72,.49),skyAmber*(.64+.36*warm));
    color = mix(color,silver,veil*.58);
    color += skyAmber*vec3(.64,.31,.16)*pow(sun,26.);
    color += vec3(1.,.81,.51)*smoothstep(-.01,.036,skySun.y)*
             (.4*pow(sun,65.)+1.2*smoothstep(.99994,.99999,sun));
    return color;
}`;function le(){const t={cloudNoise:{value:null},skySun:{value:new k},skyNight:{value:0},skyAmber:{value:0},skyQuiet:{value:0}},n=new X(new G(1,40,24),new U({uniforms:t,side:q,depthWrite:!1,vertexShader:`
                varying vec3 ray;
                void main() {
                    ray = position;
                    gl_Position = (projectionMatrix * viewMatrix * vec4(position,0.)).xyww;
                }`,fragmentShader:A+`
                varying vec3 ray;
                void main() {
                    gl_FragColor = vec4(skyRadiance(normalize(ray),0.),1.);
                    #include <colorspace_fragment>
                }`}));return n.frustumCulled=!1,n.renderOrder=5,{mesh:n,shader:A,uniforms:t,update({east:c,up:o,north:i,dusk:h,warmth:d,minute:r,elevation:v}){const p=F.smoothstep;t.skySun.value.set(c,o,-i),t.skyNight.value=h,t.skyAmber.value=d*p(v,-10,1);const e=r/60;t.skyQuiet.value=p(e<12?e+24:e,21.5,26)}}}const he={4:[-.03,-13.7],5:[1,0],6:[7.95,20.6],7:[-7.6,-18.45]},ve=-4.48,me=[.64,.73],ue=[[117,0,170,26,22],[107,34,183,21,0],[304,12,178,26,0],[142.25,0,152,26,8],[142.25,0,13.6,3.43,1.58],[93,31,90,48,0],[75,30,10.9,-3.25,0],[57,1,15.8,1.62,0]];function ge(t,n,c){const o=le(),i=[[-6.95135,29.99035,-1.41426],[-4.21632,32.52971,-1.82758],[2.83035,39.0714,-2.89244],[6.8059,42.76206,-3.4932],[11.2428,46.87863,-4.16355],[11.58095,46.57626,-4.18006],[11.95513,46.24166,-4.19833],[13.82759,44.56733,-4.28975],[16.832,46.58628,-4.70054],[18.44703,47.65331,-4.92033],[22.37405,50.28829,-5.45704],[22.7992,50.57356,-5.51515],[24.86287,51.95825,-5.79719],[25.26319,52.22686,-5.8519],[25.52324,52.40135,-5.88744],[25.54152,52.37222,-5.88762]],h=[[-6.94176,29.94878,-1.41288],[-8.05657,28.91411,-1.24443],[-42.88369,8.12738,3.37052],[-43.9071,9.8457,3.37541],[-44.9197,11.57047,3.37886],[-10.46309,32.13605,-1.18699],[8.31867,49.56767,-4.02495],[-41.05702,93.72098,-1.61427],[-35.77827,99.67085,-2.47087],[14.5668,54.6507,-4.92887],[85.90849,102.4249,-14.67385],[89.50591,95.20618,-14.62489],[29.45828,54.99509,-6.42263]],d=[[32.0923,41.9693,-5.63],[32.6818,41.9753,-5.63],[36.3053,44.1851,-5.63],[40.4058,45.1795,-5.63],[45.8097,37.1572,-5.63],[46.9546,36.8282,-5.63],[33.9,26.4],[31.7,24.6],[31.5,24],[49.3,0],[38.5,-1.4],[26.6,-2.5],[0,0]],r=52.25*Math.PI/180;function v(s,l){const g=-.064*s,x=Math.max(0,l-4)*.098;return F.clamp(g-x,-5.64,.18)}const p=[],e=[],a=[];function f(s,l=[],g=!1){const x=p.length/3,b=([N,M])=>new K(N,M),D=H.triangulateShape(s.map(b),l.length?[l.map(b)]:[]);for(const[N,M,z]of[...s,...l])p.push(N-15.65,M-20.7,z===void 0?v(N,M)+.65:z+1),a.push(Number(g));for(const[N,M,z]of D)e.push(x+N,x+M,x+z)}f([[-296,-296],[-296,296],[296,296],[296,-296]],[i[0],...h,i.at(-1),...d]),f([[-900,-900],[-900,900],[900,900],[900,-900]],[[-296,-296],[-296,296],[296,296],[296,-296]]),f([...i,...h.slice().reverse()],[],!0);const w=i.slice(1).reverse().map(([s,l])=>[s,l-.5,-5.615]);f([...i,d[0],...w]);const m=new E;m.setAttribute("position",new B(p,3)),m.setAttribute("isAsphalt",new B(a,1)),m.setIndex(e),m.computeVertexNormals();const u=new X(m,new I({roughness:.98,side:V}));u.rotation.order="YXZ",u.rotation.x=-Math.PI/2,u.rotation.y=Math.PI/2-r,u.receiveShadow=!0,u.material.onBeforeCompile=s=>{Object.assign(s.uniforms,o.uniforms),s.vertexShader=`attribute float isAsphalt; varying float rearRoad; varying vec2 planXY;
`+s.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
rearRoad=isAsphalt; planXY=position.xy+vec2(15.65,20.70);`),s.fragmentShader=o.shader+`varying float rearRoad; varying vec2 planXY;
`+s.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
     vec2 p = planXY;
     float s = abs(p.y+5.6+clamp(min(.095*p.x,4.94-.092*p.x),0.,2.5));
     float t = abs(p.y-.70*(p.x-52.)+5.6)*.82;
     float street = mix(s,t,smoothstep(51.,53.,p.x));
     float n = fract(sin(dot(floor(p*32.), vec2(41.32,19.89)))*4873.);
     vec3 base = vec3(.54,.553,.563)*(.987+.026*n);
     vec3 asphalt = vec3(.165,.176,.206)+.035*n;
     vec3 pavement = vec3(.57,.54,.49)*(.94+.08*n);
     vec3 road = mix(asphalt,pavement,smoothstep(3.92,4.06,street));
     road += vec3(.26)*(1.-smoothstep(.02,.10,abs(street-3.8)));
     vec3 surroundings = mix(road,base,smoothstep(5.6,5.9,street));
     diffuseColor.rgb *= mix(surroundings,asphalt,rearRoad);
     `).replace("#include <opaque_fragment>",`// Keep the site and nearby streets solid. Fade distant ground into
                 // the same sky colour on both sides of the 360-degree seam.
                 float reach = length(planXY-vec2(15.65,20.70));
                 float mist = smoothstep(40.,173.,reach)*smoothstep(27.,152.,length(vViewPosition));
                 vec3 ray = normalize(-vViewPosition)*mat3(viewMatrix);
                 outgoingLight = mix(outgoingLight,skyRadiance(ray,0.),mist);
                 #include <opaque_fragment>`)},t.add(u);const P=(s,l,g)=>new k(s*Math.sin(r)-l*Math.cos(r),g,-s*Math.cos(r)-l*Math.sin(r)),y=o.mesh;t.add(y);const L=[[-3.13,-15.78,2.85,1.5],[3.03,-15.78,2.85,1.5],[-8.3,-17.1,1.25,10],[6.7,-17,1.35,12],[10.55,18.5,-2.4,16],[1.2,18.4,-1.7,20],[14.6,-17.8,.85,18]].map(([s,l,g,x])=>{const b=new T(16762246,0,8,2);return b.position.copy(P(s,l,g)),t.add(b),{lamp:b,power:x}}),R={front:new W(P(0,-1,0),-13.7)};function C(s){return t.add(s.scene),ne(s.scene,{sky:o})}function S(s,l){const{dusk:g}=l;re({sun:n,hemi:c,exterior:s},l),o.update(l),u.material.color.set(14737887).lerp(new _(6648976),g);for(const{lamp:x,power:b}of L)x.intensity=b*g}return{sky:y,ground:u,plan:P,mirrorPlanes:R,build:C,lightScene:S}}export{ge as createScene,ve as minHeight,me as portraitFit,ue as presets,he as targets,pe as url};
