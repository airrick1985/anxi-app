import{ar as h,g as w,O as F,am as D,r as A,P as N,ak as _,af as G,B as U,a3 as T,T as I,a4 as O,a2 as L,ag as j,aq as M,a0 as W,ah as X}from"./meshopt_decoder.module-BUgYG1Hu.js";import{n as E}from"./noise-CvN-z6o6.js";function R(e=1200){const o=d=>{const u=Math.min(1,Math.max(0,(e-d+5)/10));return u*u*(3-2*u)},x=o(1080),a=o(1260),f=o(1380),l=o(1434);return{balcony:x*(1-a),screen:x*(1-f),crown:x*(1-l),sky:o(280)*(1-.66*a)*(1-f)}}const V=`
uniform vec3 xsCircuits; // balcony, screens, crown
float xsPool(float distanceToLight, float radius) {
    float t = distanceToLight / radius;
    return exp(-t*t);
}
float xsFloor(float z) {
    float height = z > 33. ? 3.3 : 3.2;
    return 33. + floor((z-33.)/height+.5)*height;
}
`,q=`
    // The original GLB has six thin emissive strips. Replace them with the
    // five four-lamp clusters of 01n.jpg, lighting both faces of each fin.
    if (z < 45.35) outgoingLight -= totalEmissiveRadiance * xsNight;
    bool front = p.x > 14.9 && abs(p.y) < 7.6;
    bool side = p.y > 14. && abs(p.x-5.46) < 3.91;
    if (z > 8.5 && z < 45.35 && (front || side)) {
        float u = front ? abs(p.y - (p.y<0. ? -5.665 : 5.95)) : abs(p.x-5.46);
        float dx = front ? min(abs(u-.39),abs(u-1.17)) : abs(u-3.36);
        float dy = abs(mod(z-14.6+3.2,6.4)-3.2);
        if (z < 11.4) dy = abs(z-14.6);
        if (z > 37.) dy = abs(z-40.4);
        float beam = xsPool(dx,.087)*xsPool(dy,.43);
        float spill = xsPool(dx,.152)*xsPool(dy,.87);
        outgoingLight += xsNight*xsCircuits.y*(vec3(1.,.43,.13)*beam*2.7
            + vec3(.36,.095,.031)*spill + vec3(.022,.010,.006));
    }
    if (z >= 45.35) {
        float up = max(0.,z-46.2);
        outgoingLight -= totalEmissiveRadiance * xsNight*(1.-xsCircuits.z);
        if ((p.x>14.6 && abs(p.y)<3.5) || (p.y>13.7 && abs(p.x-5.46)<2.8))
            outgoingLight += xsNight*xsCircuits.z*vec3(1.,.78,.55)*.79*exp(-up*.47);
    }
    if (z < 3.2 && p.x>5.6 && p.y>5.2) {
        float spread = .54+.19*(3.2-z);
        float spot = xsPool(abs(mod(p.y-6.52,2.68)-1.34),spread);
        outgoingLight += xsNight*vec3(.43,.291,.198)*(.23+spot)*(.77-.079*z);
    }
`,Y=e=>`
    bool east = p.x>11.25 && abs(p.y-.155)<3.94 && z>10.56;
    bool north = p.y>13.1 && abs(p.x-5.46)<2.76 && z>4.18;
    bool west = p.x< -14.3 && abs(p.y+4.5)<2.76 && z>4.18;
    if (z<46.21 && (east || north || west)) {
        float u = east ? abs(p.y-.155) : (north ? abs(p.x-5.46) : abs(p.y+4.5));
        float dy = xsFloor(z)-.26-z;
        float dx = east ? min(abs(u-.955),abs(u-2.8)) : abs(u-2.04);
        float bounce = xsPool(dx,.63+max(0.,dy)*.34)*xsPool(dy-.42,.94);
        float cone = xsPool(dx,.32)*xsPool(dy,.52);
        outgoingLight += xsNight*xsCircuits.x*vec3(1.,.633,.36)*(.135*bounce+.103*cone)*${e?".11":"1."};
    }
`,Z=`
    float u = p.x>14. ? abs(p.y-.155) : abs(p.x-5.46);
    float reflection = smoothstep(.05,1.58,z-xsFloor(z));
    vec3 skyTint = p.x>14. ? mix(vec3(.38,.22,.14),vec3(.23,.236,.29),smoothstep(10.,39.,z))
                           : vec3(.076,.107,.17);
    float softbox = xsPool(u-(p.x>14. ? .95 : 2.04),.7);
    outgoingLight += xsNight * (.4+.6*reflection) *
        (skyTint*(.18+.82*xsCircuits.x)+vec3(.097,.069,.05)*softbox*xsCircuits.x);
`,$=`
    // Light behind the inset fanlight and double doors, retaining the
    // reflection and the gasket at the edge of the glass.
    float light = .4+.65*xsPool(p.y-.15,1.24);
    float falloff = xsPool(xsPosition.y-(xsPosition.y>4.5 ? 6.27 : 2.35),1.38);
    outgoingLight += xsNight*seal*vec3(1.,.48,.23)*light*(.21+.84*falloff)
        *mix(.58,1.,smoothstep(.03,.42,rim))*(.62+.45*smoothstep(3.6,5.,xsPosition.y));
`,C=`
    if (p.x>13.6 && abs(p.y)<7.8 && z<8.6) {
        float r = abs(p.y-.155);
        float base = xsPool(r-2.13,.85)*xsPool(z-1.,3.6);
        float wash = xsPool(r-5.98,1.95)*xsPool(z-7.92,3.37);
        outgoingLight += xsNight*vec3(1.,.69,.4)*(.35*base+.58*wash);
    }
    if (p.y>13.3 && p.x>3.3 && z<3.3) {
        float wash = xsPool(p.x-5.8,1.57)*xsPool(p.y-14.7,2.4);
        outgoingLight += xsNight*vec3(1.,.76,.56)*wash*.84;
    }
`,H=`
    if (p.x>14.) {
        float d = length(vec2((p.x-17.7)*.76,mod(p.y-4.29,4.)-2.));
        float front = xsPool(d,1.85)*xsPool(z-1.15,2.55);
        float path = xsPool(abs(p.y)-2.73,1.18)*xsPool(mod(p.x-21.21,4.)-2.,1.54);
        outgoingLight += xsNight*diffuseColor.rgb*vec3(1.82,1.39,.57)*(front+path*xsPool(z,2.2));
    }
`;function K(e){let o="";switch(e){case"Interior glass":o="outgoingLight -= totalEmissiveRadiance*.73*(1.-coat)*seal*xsNight;";break;case"Lobby glazing":o=$;break;case"Smoked balustrade":o=Z;break;case"Bronze blades":case"Crown uplight":o=q;break;case"Recessed lamps":case"Soffit splash":o="if (z>4.2) outgoingLight *= mix(1.,.035+.965*xsCircuits.x,xsNight);";break;case"Champagne bronze":o=C+`
                if (z>4.2 && z<46.2 && (p.x>13.9 || p.y>13.25)) {
                    float edge = p.y>13.25 ? abs(abs(p.x-5.46)-6.05) : abs(abs(p.y)-9.24);
                    outgoingLight += xsNight*xsCircuits.y*vec3(.51,.215,.071)*
                        xsPool(edge,.24)*(.06+.9*exp(-(z-4.2)*.103));
                }
            `;break;case"Ivory ceramic":o=`
                // Warm ambient bounce only on the sunset-facing tile.
                vec3 surface = normalize(cross(dFdx(xsPosition),dFdy(xsPosition)));
                float sunset = max(0.,dot(surface,vec3(.84170,0.,.53995)));
                outgoingLight += xsNight*xsCircuits.x*vec3(.134,.071,.038)*sunset*diffuseColor.rgb;
            `;break;case"Honed stone":o=C;break;case"Site asphalt":o=`
                float foot = xsPool(p.x-41.,4.7)*xsPool(p.y+1.,3.8);
                float drive = xsPool(p.x-14.,5.)*xsPool(p.y-24.,3.6);
                outgoingLight += xsNight*(vec3(.016,.021,.027)+vec3(.068,.042,.019)*(foot+drive));
            `;break;case"Basalt":o=`
                if (p.x>5.6 && p.y>5.3) outgoingLight += xsNight*vec3(.18,.115,.072)*
                    xsPool(p.x-10.,4.5)*xsPool(p.y-12.,4.2);
            `;break;case"Insulated glass":case"Graphite tile":case"Reveals":case"Aluminium":break;default:if(e!=="Bark"&&!/^(T\d+ |Planting )/.test(e))return"";o=H}return["Interior glass","Insulated glass","Graphite tile","Reveals","Aluminium"].includes(e)&&(o+=Y(e==="Aluminium")),`
    if (xsNight > 0.) {
        vec2 p = mat2(.84170,.53995,.53995,-.84170)*xsPosition.xz;
        float z = xsPosition.y-1.;
        ${o}
    }`}function J(e,o){const x=[],a=(r,p,s)=>x.push(.8417*r+.53995*p,s+1-.28,.53995*r-.8417*p);for(let r=1;r<=13;r++){const p=r<=9?4.2+3.2*r:33+(r-9)*3.3;for(const s of[-1,1])a(-14.825,-4.5+s*2.04,p),r>=2&&a(5.46+s*2.04,13.715,p),r>=3&&a(14.465,.155+s*.955,p)}const f=new e.BufferGeometry;f.setAttribute("position",new e.Float32BufferAttribute(x,3));const l=new e.ShaderMaterial({uniforms:{xsNight:o.xsNight,xsCircuits:o.xsCircuits,pixels:{value:1}},transparent:!0,depthWrite:!1,blending:e.AdditiveBlending,vertexShader:`
            uniform float pixels;
            void main() {
                mat4 vp = projectionMatrix*modelViewMatrix;
                gl_Position = vp*vec4(position,1.);
                float scale = length(vec3(vp[0].y,vp[1].y,vp[2].y));
                gl_PointSize = clamp(.47*pixels*scale/gl_Position.w, 5., 96.);
            }`,fragmentShader:`
            uniform float xsNight;
            uniform vec3 xsCircuits;
            void main() {
                vec2 p=gl_PointCoord-.5;
                float r=dot(p,p);
                vec3 glow=vec3(1.,.93,.81)*exp(-205.*r)+vec3(.48,.236,.086)*exp(-23.*r);
                gl_FragColor=vec4(glow,xsNight*xsCircuits.x);
            }`}),d=new e.Points(f,l),u=new e.Vector2;return d.onBeforeRender=r=>{l.uniforms.pixels.value=r.getDrawingBufferSize(u).y},d.visible=!1,d.renderOrder=2,d}const Q=`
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
`,ee=`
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
`,te=`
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
`,oe=`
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
`,se=`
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
`,ie=`
vec3 eyeRay=normalize(xsEye-xsPosition);
vec3 metalN=normalize(cross(dFdx(xsPosition),dFdy(xsPosition)));
vec3 refl=reflect(-eyeRay,metalN);
float edgeLight=pow(1.-abs(dot(eyeRay,metalN)),3.);
vec3 imageLight=environment(refl,xsPosition.y,3.0);
outgoingLight += imageLight*diffuseColor.rgb*(.31+.53*edgeLight);
`,ae=`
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
`;function ne(e,{atmosphere:o}){const x=E(),a={xsNoise:{value:x},xsEye:{value:new h},xsSun:{value:new h(74,65,-15).normalize()},xsTime:{value:0},xsNight:{value:0},xsCircuits:{value:new h}},f={};let l;const d=()=>({xsMirror:{value:null},xsMirrorMix:{value:0},xsProjection:{value:new F}}),u=d(),r={"Honed stone":.32,"Ivory ceramic":.19,"Graphite tile":.27,"Fluted spandrel":.26,"Granite promenade":.48,"Roof pavers":.35,Basalt:.47,"Garden rock":.72,"Standing stone":.64,"Garden stepping stones":.38,"Garden gravel":.48,Lawn:.31,Hedges:.29,Bark:.34,"Site masonry":.38,"Site asphalt":.12,"Site concrete":.19};e.traverse(s=>{if(!s.isMesh)return;const i=s.material,t=i.name;s.geometry.hasAttribute("normal")||s.geometry.computeVertexNormals(),s.receiveShadow=!0,s.castShadow=t!=="Garden pool"&&t!=="Site creek"&&t!=="Smoked balustrade",i.map&&(i.map.anisotropy=i.alphaTest?2:8),r[t]&&i.map&&(i.bumpMap=i.map,i.bumpScale=r[t]);const c=t==="Garden pool",n=t==="Site creek",g=t==="Lobby glazing",m=t==="Smoked balustrade",y=m||g||t==="Insulated glass"||t==="Interior glass",z=["Champagne bronze","Bronze blades","Crown uplight","Aluminium"].includes(t),b=t==="Rose gold entrance",v=K(t);if(!c&&!n&&!y&&!z&&!b&&!v)return;m&&(i.transparent=!0,i.depthWrite=!1,i.forceSinglePass=!0,s.renderOrder=1),b&&(l=s);const k=g||b?u:d();(c||g||n)&&(f[n?"creek":c?"pond":"front"]={mesh:s,...k});const S=n?se:b?ae:c?oe:z?ie:y?ee:"";i.customProgramCacheKey=()=>"water-sky-"+(i.alphaTest?"foliage":t),i.onBeforeCompile=P=>{Object.assign(P.uniforms,a,k,o.uniforms),P.vertexShader=`varying vec3 xsPosition;
`+P.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
xsPosition=position;`);const B=m?`#define XS_GUARD
`:g?`#define XS_LOBBY
`:"";P.fragmentShader=B+o.glsl+Q+(v?V:"")+(c||n?te:"")+P.fragmentShader.replace("#include <opaque_fragment>",S+`
`+v+`
#include <opaque_fragment>`)},i.needsUpdate=!0});const p=J(D,a);return e.add(p),{trim:l,mirrors:f,noise:x,sun(s){a.xsSun.value.copy(s).normalize()},theme(s,i=R()){a.xsCircuits.value.set(i.balcony,i.screen,i.crown),a.xsNight.value=Number(s),p.visible=s*i.balcony>.001},update(s,i){e.updateWorldMatrix(!0,!1),s.getWorldPosition(a.xsEye.value),e.worldToLocal(a.xsEye.value),a.xsTime.value=i}}}function re({sun:e,hemi:o,exterior:x},a){const{east:f,north:l,up:d,strength:u,dusk:r,warmth:p}=a,s=new h(f,d,-l);x.sun(s);const i=R(a.minute);return x.theme(r,i),e.position.copy(e.target.position).addScaledVector(s,200),e.intensity=u,e.color.set(16774112).lerp(new w(16750421),p),o.intensity=1.74-r*.76,o.color.set(16776703).lerp(new w(16768708),p*.36).lerp(new w(13293823),r),i}const fe="/assets/scene-hRM02nc3.glb",de={4:[15.22,.155],6:[-22.17,-3.97],7:[21.5,-.38],8:[4,8]},ge=.32,xe=[.415,.665],ue=[[78,0,157,27,21],[51,34,173,23,0],[246,16,155,26,0],[82,-3,71,36,2],[124.5,0,11.75,5.08,2.26],[69,28,86,46,0],[66,12,7,1.25,0],[126,2,16.9,2.45,0],[212.68,88,227,2.5,0]];function pe(e,o,x){e.fog=new A(15855338,145,360);const a={uniforms:{clouds:{value:null},dusk:{value:0},twilight:{value:1},sunlight:{value:new h},warmth:{value:0}},glsl:`
        uniform sampler2D clouds;
        uniform float dusk, warmth, twilight;
        uniform vec3 sunlight;

        float wisps(vec2 uv, float blur) {
            return texture2D(clouds, uv, blur).b * .63
                 + texture2D(clouds, uv * 2.67 + .73, blur).b * .26
                 + texture2D(clouds, uv * 6.7, blur).b * .11;
        }
        vec3 skyRadiance(vec3 d, float blur) {
            // Blend three projections so the wisps stay soft at every viewing angle.
            vec3 p = d * vec3(1.16, 2.18, 1.16);
            vec3 noise = vec3(wisps(p.zy, blur), wisps(p.xz, blur), wisps(p.xy, blur));
            float cloud = smoothstep(.565, .835, dot(noise, d*d));
            float altitude = smoothstep(-.24, .71, d.y);
            vec3 day = mix(vec3(.715,.869,.976), vec3(.086,.334,.725), altitude);
            day = mix(day, vec3(.99,.995,1.), cloud * .40);

            vec2 bearing = sunlight.xz / max(.01, length(sunlight.xz));
            float glow = pow(max(0., dot(d.xz, bearing)), 3.);
            float band = exp(-d.y*d.y*21.);
            float toward = max(0., dot(d, sunlight));
            day = mix(day, vec3(1.,.52,.25), warmth * band * (.22+.58*glow));
            day += vec3(1.,.81,.51) * smoothstep(0.,.035,sunlight.y) *
                   (.42*pow(toward,65.)+1.2*smoothstep(.99996,.99999,toward));

            vec3 night = mix(vec3(.016,.038,.085),vec3(.002,.005,.016),altitude);
            float afterglow = smoothstep(-.41, -.035, sunlight.y);
            night += (.11+.89*twilight) * band * (vec3(.05,.104,.23)
                   + vec3(.85,.415,.205) * (.12+glow) * band * band * afterglow);
            night += cloud * vec3(.043,.059,.088) * (.17+.83*twilight);
            return mix(day, night, dusk);
        }`},f=new N(new _(525,40,24),new G({depthWrite:!1,side:U,uniforms:a.uniforms,vertexShader:`
            varying vec3 ray;
            void main() {
                ray = position;
                gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.);
            }`,fragmentShader:`
            varying vec3 ray;
            ${a.glsl}
            void main() {
                gl_FragColor = vec4(skyRadiance(normalize(ray), 0.), 1.);
                #include <colorspace_fragment>
            }`}));f.frustumCulled=!1,f.renderOrder=-10,e.add(f);const l=new N(new T(2800,2800),new I({roughness:1,fog:!1}));l.rotation.x=-Math.PI/2,l.position.y=-.04,l.receiveShadow=!0,l.material.onBeforeCompile=t=>{Object.assign(t.uniforms,a.uniforms),t.fragmentShader=a.glsl+`
`+t.fragmentShader.replace("#include <opaque_fragment>",`
            vec3 offset = -vViewPosition * mat3(viewMatrix);
            vec2 groundXZ = cameraPosition.xz + offset.xz;
            float grain = texture2D(clouds, groundXZ * .13).b - .5;
            outgoingLight *= 1. + grain * .052;
            float mist = smoothstep(65., 450., length(groundXZ));
            outgoingLight = mix(outgoingLight, skyRadiance(normalize(offset), 3.), mist);
            #include <opaque_fragment>`)},e.add(l);const d=122.68*Math.PI/180,u=(t,c,n)=>new h(t*Math.sin(d)-c*Math.cos(d),n,-t*Math.cos(d)-c*Math.sin(d)),r=[[15.91,-1.985,4,4.5],[15.91,2.295,4,4.5],[-23.39,-5.71,2.1,7],[-20.5,-1.8,1.7,4],[23.6,-2.17,1.36,4.6]].map(([t,c,n,g])=>{const m=new O(16762246,0,8,2);return m.position.copy(u(t,c,n)),e.add(m),{lamp:m,power:g}}),p={creek:new L(new h(0,1,0),2.8),pond:new L(new h(0,1,0),-.825),front:new L(u(1,0,0),-15.18)};function s(t){if(t.scene.userData.creekBank){const n=new j([[-1400,-1400],[-1400,1400],[1400,1400],[1400,-1400]].map(([g,m])=>new M(g,m)));n.holes.push(new W(t.scene.userData.creekBank.map(([g,m])=>{const y=u(g,m,0);return new M(y.x,-y.z)}))),l.geometry.dispose(),l.geometry=new X(n)}e.add(t.scene);const c=ne(t.scene,{atmosphere:a});return a.uniforms.clouds.value=c.noise,e.traverse(n=>{var g;(n.isLight||n===c.mirrors.pond.mesh||n===((g=c.mirrors.creek)==null?void 0:g.mesh))&&n.layers.enable(1)}),c}function i(t,c){const{dusk:n,warmth:g,east:m,up:y,north:z}=c,b=re({sun:o,hemi:x,exterior:t},c),v=f.material.uniforms;v.sunlight.value.set(m,y,-z),v.warmth.value=g,v.dusk.value=n,v.twilight.value=b.sky;for(const{lamp:k,power:S}of r)k.intensity=S*n;e.fog.color.set(15594749).lerp(new w(16767411),g*.63).lerp(new w(2238772),n),l.material.color.set(12368564).lerp(new w(5594731),n)}return{sky:f,ground:l,plan:u,mirrorPlanes:p,build:s,lightScene:i}}export{pe as createScene,ge as minHeight,xe as portraitFit,ue as presets,de as targets,fe as url};
