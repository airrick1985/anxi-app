const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/amenities-D9haMLro.js","assets/dom-CAa_sm8Y.js","assets/borrow-A7mdpbd_.js","assets/zone-Dmv1Dkk7.js","assets/meshopt_decoder.module-BUgYG1Hu.js","assets/amenities-BM_BQXoP.css","assets/ar-Dh2Syhl6.js","assets/qr-CnKaMv0S.js","assets/browser-BgKfLM8-.js","assets/shims-BK3iYsae.js","assets/tower-BHjFYN5C.js","assets/tower-N1OgNsd8.css","assets/offer-CnPp4CD7.js","assets/offer-CDd_T9ea.css","assets/ar-B1uuvi-c.css","assets/compass-CmnzDST2.js","assets/compass-DHBxWtek.css","assets/floors-DAH_A9Cq.js","assets/tags-DK2M2JyY.js","assets/tags-Vdd04tNF.css","assets/window-DNg1O2QP.js","assets/floors-B7S_jk-C.css","assets/free-DkvLDf5J.js","assets/free-CPX8V_aH.css","assets/interior-BVCq1r9h.js","assets/shot-B33MctQD.js","assets/measure-CQyBAAxK.js","assets/measure-DChKjlaE.css","assets/outlook-D9fgfmAF.js","assets/survey-tvhkqv_Z.js","assets/outlook-tpxXwV1Y.css","assets/parking-f1wXHPJ7.js","assets/data-7Rp6l_p6.js","assets/parking-D2isu7Su.css","assets/photo-B4tfBA_g.js","assets/photo-kdzjztlI.css","assets/remote-BqPmTa6-.js","assets/layouts-BnOXeNZ4.js","assets/filter-E1anxoVG.js","assets/index-BHzPXEPI.js","assets/remote--TJAgqSi.css","assets/routes-DxP2lQ0B.js","assets/routes-Bqw97o3v.css","assets/seasons-Cimk6ISF.js","assets/files-DxdCPylg.js","assets/seasons-BJohGyga.css","assets/share-D3pPWuBO.js","assets/look-DLBZzCG5.js","assets/share-D8ruvx7V.css","assets/solar-BMXars91.js","assets/solar-yZlw_lSl.css","assets/status-BKapmjFV.js","assets/homes-sjrcUfBv.js","assets/status-DuGm0OO_.css","assets/structure-B2Jur6-R.js","assets/structure-DE6pBvXv.css","assets/sunhours-BiUh18s2.js","assets/sunhours-D1ymoVHf.css","assets/tour-CPvMx9sO.js","assets/tour-B9O94-GS.css","assets/units-Bba3jfu3.js","assets/units-CDDUNHfa.css","assets/weather-DwH8U6uQ.js","assets/weather-D8uNnXhA.css","assets/session-BnAuiyF4.js","assets/session-FtFmltBL.css"])))=>i.map(i=>d[i]);
var po=Object.defineProperty;var go=(t,e,n)=>e in t?po(t,e,{enumerable:!0,configurable:!0,writable:!0,value:n}):t[e]=n;var oe=(t,e,n)=>go(t,typeof e!="symbol"?e+"":e,n);import{h as Q,b as Nt,i as yo}from"./dom-CAa_sm8Y.js";import{ar as ut,j as ve,aa as vo,M as wo,K as re,g as kt,P as Jt,ak as xo,af as Ge,B as bo,N as vt,am as Ke,au as Mo,A as ko,_ as zo,ad as Ye,a1 as So,O as Fe,aq as Zt,as as we,at as _o,a9 as xe,k as Ao,z as Oo,Z as Lo,Q as Fo,m as Pe,X as ne,av as de,Y as Po,h as Ee,ai as Xe,i as Eo,d as be,F as pe,f as To,T as Qe,R as Do,a6 as Ro,c as Co,b as Je,aj as jo,s as Ze,ac as $o,l as Bo,H as Io,u as Te,G as Wo,U as Uo,a8 as qo,D as Vo}from"./meshopt_decoder.module-BUgYG1Hu.js";import{a as nt}from"./shims-BK3iYsae.js";import{a as to,b as De,l as No}from"./files-DxdCPylg.js";import{c as Ht,s as Ho}from"./tower-BHjFYN5C.js";function Go({stage:t,bus:e,host:n}){const o=Q("div",{class:"labels"});n.append(o);const h=new Set,i=new ut;function u(p,g,{class:c="",onclick:d,align:l="center"}={}){const a=Q(d?"button":"div",{class:`label ${c}`.trim(),onclick:d,type:d?"button":null},p),f={el:a,shift:{center:"-50%, -50%",start:"0, -50%",above:"-50%, -100%"}[l],align:l,position:Array.isArray(g)?new ut(...g):g.clone(),visible:!0,remove(){h.delete(f),a.remove()}};return h.add(f),o.append(a),t.draw(),f}return e.on("frame",()=>{if(!h.size)return;const{camera:p,size:g}=t;p.updateMatrixWorld();for(const{el:c,position:d,visible:l,shift:a,align:f}of h){i.copy(d).project(p);const r=l&&i.z<1&&Math.abs(i.x)<1.1&&Math.abs(i.y)<1.1;if(c.hidden=!r,!r)continue;const y=(i.x+1)*g.width/2,m=(1-i.y)*g.height/2,w=f==="start"?`min(${y.toFixed(1)}px, ${g.width}px - 100% - 8 * var(--u))`:`${y.toFixed(1)}px`;c.style.transform=`translate(${w}, ${m.toFixed(1)}px) translate(${a})`}}),u}const Ko=["scene","sales","building","show"];function Yo({stage:t,view:e,modes:n,bus:o,input:h,credit:i,host:u}){const p=Q("header",{class:"card header"}),g=Q("small",{class:"dark badge"},"示意資料"),c=Nt("",W,{icon:"hide",class:"dark eye",title:"隱藏介面（H）"}),d=Q("div",{class:"corner"},c,g),l=Nt("圖資",()=>l.setAttribute("aria-expanded",String(l.ariaExpanded!=="true")),{class:"dark credit-key",title:"圖資來源"});l.setAttribute("aria-expanded","false"),i.length&&d.append(l,Q("p",{class:"credit"},i.map(j=>Q("span",{},j))));const a=Q("div",{class:"side"}),f=Q("output",{class:"dark toast",hidden:!0}),r=Q("section",{class:"dark legend","aria-label":"圖例",hidden:!0}),y=Q("section",{class:"dark bar",hidden:!0}),m=Q("div",{class:"deck-row"},r,y,Q("div",{class:"deck-end"})),w=Q("nav",{class:"dark dock","aria-label":"功能"}),b=Q("div",{class:"deck"},f,m,a,w),E=Go({stage:t,bus:o,host:u});u.append(d,p,b);const A=new Map(Ko.map(j=>[j,Q("div",{class:"dock-group","data-group":j})]));w.append(...A.values());let S=!1,x=null,s=null,k;const F=new Map,$=j=>Math.max(0,...[...F.values()].map(q=>q[j]??0));function B(j,q){if(q)F.set(j,q);else if(!F.delete(j))return;O()}function z(j){const q={left:0,top:0,width:j.offsetWidth,height:j.offsetHeight};for(let V=j;V;V=V.offsetParent)q.left+=V.offsetLeft,q.top+=V.offsetTop;return q}function O(){const{width:j,height:q}=t.size,V={left:0,right:0,top:0,bottom:0};if(!S){V.left=$("left"),V.right=$("right");const Y=$("bottom");for(const Z of Y?[w]:[w,y]){const X=z(Z);X.height&&(V.bottom=Math.max(V.bottom,q-X.top))}if(V.bottom=Math.max(V.bottom,Y),j<721&&(V.top=p.offsetTop+p.offsetHeight),x){const Z=z(x.el);Z.width>j*.6?V.bottom=q-Z.top:V.right=Math.max(V.right,j-Z.left)}}e.setInset(V)}const T=new ResizeObserver(O);for(const j of[w,y,p])T.observe(j);function P({id:j,group:q,label:V,icon:Y=j,order:Z=0,panel:X,onclick:st,soon:tt}){const et=Nt(V,null,{icon:Y,class:"dock-key",pressed:"false"});et.dataset.feature=j,et.style.order=Z,et.classList.toggle("soon",!!tt),et.onclick=tt?()=>L(`${V}　即將推出`):st??(()=>X==null?void 0:X.toggle()),A.get(q).append(et);const rt={el:et,setActive:ot=>et.setAttribute("aria-pressed",String(ot)),setDisabled:ot=>{et.disabled=ot}};return X==null||X.link(rt),rt}function R({id:j,title:q,content:V=[],onopen:Y,onclose:Z}){const X=Q("h2",{},q),st=Q("div",{class:"panel-body"},V),tt=Q("article",{class:"card panel","data-panel":j,"aria-label":q,hidden:!0},Q("div",{class:"panel-head"},X,Nt("",()=>At(),{icon:"close",title:"關閉"})),st);a.append(tt);const et=[],rt={id:j,el:tt,body:st,open:ot,close:At,toggle:()=>x===rt?At():ot(),link:gt=>et.push(gt),setTitle:(...gt)=>X.replaceChildren(...gt),get isOpen(){return x===rt}};function ot(){if(x!==rt){x==null||x.close(),x=rt,tt.hidden=!1,document.body.classList.add("has-panel");for(const gt of et)gt.setActive(!0);Y==null||Y(),O(),o.emit("panel",j)}}function At(){if(x===rt){x=null,tt.hidden=!0,document.body.classList.remove("has-panel");for(const gt of et)gt.setActive(!1);Z==null||Z(),O(),o.emit("panel",null)}}return rt}function U({id:j,label:q,content:V=[],onopen:Y,onclose:Z}){const X=Q("div",{class:"bar-body","data-bar":j,role:"group","aria-label":q},V),st=[],tt={id:j,el:X,open:et,close:rt,toggle:()=>s===tt?rt():et(),link:ot=>st.push(ot),get isOpen(){return s===tt}};function et(){if(s!==tt){s==null||s.close(),s=tt,y.replaceChildren(X),y.hidden=!1;for(const ot of st)ot.setActive(!0);O(),Y==null||Y()}}function rt(){if(s===tt){s=null,y.hidden=!0;for(const ot of st)ot.setActive(!1);O(),Z==null||Z()}}return tt}let M=null;const _={set(j,q){M=j,r.replaceChildren(...q.map(({color:V,label:Y,shape:Z="circle",count:X,onclick:st,active:tt})=>Q(st?"button":"span",{class:"legend-item",type:st?"button":null,onclick:st,"aria-pressed":tt===void 0?null:String(tt)},Q("i",{class:Z,style:`--swatch: ${V}`}),Y,X===void 0?null:Q("b",{},String(X))))),r.hidden=!q.length},clear(j){j===M&&(M=null,r.hidden=!0)}};function L(j,{icon:q="check",duration:V=2400}={}){clearTimeout(k),f.replaceChildren(yo(q),Q("span",{},j)),f.hidden=!1,k=setTimeout(()=>{f.hidden=!0},V)}function W(){S=!S,document.body.classList.toggle("ui-hidden",S),c.title=S?"顯示介面（H）":"隱藏介面（H）",c.setAttribute("aria-label",c.title),O(),o.emit("ui",!S)}h.guard(()=>S?(W(),!0):!1),h.shortcut("KeyH",()=>W()),h.shortcut("Escape",()=>{if(S)W();else if(n.current)n.exit();else if(x)x.close();else if(s)s.close();else return!1});const G=e.presets.map(({id:j,label:q})=>Nt(q,()=>e.go(j),{pressed:"false"})),K=U({id:"views",label:"視角",content:Q("div",{class:"choice"},G)}),J=P({id:"view",group:"scene",label:"視角",order:-1,onclick(){for(;n.current;)n.exit();K.toggle()}});K.link(J);function it({view:j,cam:q}){e.presets.forEach((V,Y)=>G[Y].setAttribute("aria-pressed",String(!q&&V.id===j)))}return o.on("resize",O),o.on("mode",j=>{for(const[q,V]of[["mode",j],["tool",n.tool]])V?document.body.dataset[q]=V:delete document.body.dataset[q]}),{host:u,header:p,legend:_,toast:L,label:E,markView:it,layout:O,views:K,reserve:B,reserved:$,dock:{add:P},panel:R,bar:U,toggle:W,end:m.lastElementChild,get hidden(){return S},get openPanel(){return(x==null?void 0:x.id)??null}}}function Xo(){const t=new Map;function e(i,u){return t.has(i)||t.set(i,[]),t.get(i).push(u),()=>n(i,u)}function n(i,u){t.set(i,(t.get(i)??[]).filter(p=>p!==u))}function o(i,u){const p=t.get(i);if(p)for(let g=0;g<p.length;g++)p[g](u)}return{on:e,off:n,emit:o,has:i=>{var u;return!!((u=t.get(i))!=null&&u.length)}}}const eo={stone_white:{tone:"#f3efe6",roughness:.58,open:1},trim:{open:.45},facade_glass:{tone:"#3d5566",roughness:.16,opacity:.62,mirror:[.08,.65]},balustrade_glass:{tone:"#a9bfcc",roughness:.16,opacity:.2,mirror:[.05,.65]},core_glass:{roughness:.16,mirror:[.16,.65],glow:.14},pv_glass:{mirror:[.03,.3]}},ge=new WeakMap;function Ut(t,e,n){let o=ge.get(t);o||(o=new Map,ge.set(t,o),t.onBeforeCompile=h=>{for(const i of o.values())i(h)},t.customProgramCacheKey=()=>[...o.keys()].join("|")),o.set(e,n),t.needsUpdate=!0}function Qo(t,e){var n;(n=ge.get(t))!=null&&n.delete(e)&&(t.needsUpdate=!0)}function Jo(){const e=new Float32Array(65536);let n=873;const o=u=>u*u*(3-2*u);for(let u=4;u<=128;u*=2){const p=Float32Array.from({length:u*u},()=>(n=Math.imul(1664525,n)+1013904223>>>0,n/4294967296-.5)),g=(c,d)=>p[d%u*u+c%u];for(let c=0;c<e.length;c++){const d=c%256*u/256,l=Math.floor(c/256)*u/256,a=Math.floor(d),f=Math.floor(l),r=o(d-a),y=o(l-f);e[c]+=((1-y)*((1-r)*g(a,f)+r*g(a+1,f))+y*((1-r)*g(a,f+1)+r*g(a+1,f+1)))*Math.pow(4/u,.91)}}const h=new Uint8ClampedArray(e.length*4);for(let u=0;u<e.length;u++){const p=u&-256;h[u*4]=128+950*(e[p+(u+1&255)]-e[p+(u-1&255)]),h[u*4+1]=128+950*(e[u+256&65535]-e[u-256&65535]),h[u*4+2]=128+184*e[u],h[u*4+3]=255}const i=new ve(new Uint8Array(h.buffer),256,256);return i.wrapS=i.wrapT=vo,i.generateMipmaps=!0,i.minFilter=wo,i.magFilter=re,i.needsUpdate=!0,i}const Zo=getComputedStyle(document.documentElement),oo=t=>Zo.getPropertyValue(t).trim(),ft=t=>new kt(t.startsWith("--")?oo(t):t);function tn(t,e=1){const{r:n,g:o,b:h}=ft(t).convertLinearToSRGB();return[n,o,h,e]}const at={sky:{day:"#6ba6e8",dusk:"#86a7d3",after:"#5478b8",night:"#041127"},horizon:{day:"#d3e5f7",dusk:"#ffdcad",after:"#ffb98c",night:"#213854"},air:{day:"#bfd5ec",dusk:"#e8d5c7",after:"#b4bad2",night:"#182d46"},hazeFrom:{day:420,dusk:130,night:90},hazeTo:{day:3e3,dusk:1550,night:1200},sun:{day:"#fff2d9",dusk:"#ffd095",night:"#9ebfff"},sunlight:{day:3.2,dusk:2.1,night:.09},ambient:{day:"#e4efff",dusk:"#dce9ff",night:"#829ec5"},bounce:{day:"#c3c1bd",dusk:"#a39a96",night:"#4a5260"},skylight:{day:1.55,dusk:1.5,night:.9},fill:{day:.8,dusk:.24,night:0},leaves:{day:.7,dusk:.32,night:0},under:{day:"#4a4c4f",dusk:"#4a4644",night:"#1c2027"},exposure:{day:1,dusk:1.1,night:.86}},no={lit:{day:"#eeede7",dusk:"#ffe0b8",night:"#394d64"},shade:{day:"#b3bfcf",dusk:"#b3bfd2",night:"#202f45"},roof:{day:"#e2e6e9",dusk:"#e1cebc",night:"#35465e"},park:{day:"#9dba92",dusk:"#849a83",night:"#203b38"},water:{day:"#90b9cb",dusk:"#849fb6",night:"#23435b"},walk:{day:"#dce1e3",dusk:"#cfc7c1",night:"#33445a"},curb:{day:"#e8ebeb",dusk:"#dfd2c6",night:"#3d4f66"},road:{day:"#98a8b8",dusk:"#9297a1",night:"#26374b"},ground:{day:"#c6cfd7",dusk:"#b8b7b9",night:"#2b3b50"},hillLit:{day:"#8ba594",dusk:"#a89c86",night:"#1f323b"},hillShade:{day:"#5f7d7b",dusk:"#62737c",night:"#152430"},crownLit:{day:"#9cb580",dusk:"#b9a973",night:"#23382d"},crownShade:{day:"#4c6c50",dusk:"#475d51",night:"#11201c"},trunk:{day:"#968c7e",dusk:"#7a6d66",night:"#1c2530"}},Mt={after:"#d3def5",band:{day:.14,dusk:.12,night:.12},bandHome:{day:.42,dusk:.2,night:.12},bandNear:{day:.56,dusk:.28,night:.2},contact:.12,shadow:{day:.32,dusk:.18,night:0},windows:{day:0,dusk:.015,night:.04},warm:"#ffce94",cool:"#ffe5c5",street:"#ffd49c"},ae=`
uniform sampler2D skyNoise;
uniform vec3 skySun, skyFog, skyDayHigh, skyDayLow, skyDuskHigh, skyDuskLow, skyNightHigh, skyNightLow;
uniform vec3 skyPhase; // day, dusk, night
uniform vec3 skyRange; // metres at which the haze begins and is complete; how far dusk has turned to blue
uniform float skyCover, skyHaze;

// How much a level look in direction d faces the setting sun.
float skyWest(vec3 d) {
    float level = length(skySun.xz) * length(d.xz);
    float toward = level < 1e-4 ? 0. : max(0., dot(d.xz, skySun.xz) / level);
    return toward * toward * toward;
}
// The air over the city: the haze, and the lowest strip of the sky.
vec3 skyAir(vec3 d) {
    vec3 air = skyFog + vec3(.10, .015, -.10) * skyWest(d) * skyPhase.y;
    return mix(air, vec3(.62, .67, .72) * dot(skyPhase, vec3(1., .55, .05)), skyCover * .88);
}
vec3 skyClear(vec3 d) {
    float h = pow(smoothstep(-.06, .62, d.y), .62);
    vec3 day = mix(skyDayLow, skyDayHigh, h);
    vec3 dusk = mix(skyDuskLow, skyDuskHigh, smoothstep(-.02, .46, d.y));
    // Gold on the side of the sun, paler and cooler across from it
    dusk = mix(mix(dusk, skyDuskHigh, .16 * exp(-abs(d.y) * 7.) + .62 * skyRange.z * exp(-abs(d.y) * 2.)), dusk + vec3(.16, .02, -.07) * exp(-abs(d.y) * 6.), skyWest(d));
    vec3 night = mix(skyNightLow, skyNightHigh, h);
    vec3 clear = day * skyPhase.x + dusk * skyPhase.y + night * skyPhase.z;
    vec3 grey = mix(vec3(.62, .67, .72), vec3(.42, .47, .53), h) * dot(skyPhase, vec3(1., .55, .05));
    return mix(skyAir(d), mix(clear, grey, skyCover * .88), smoothstep(-.005, .055, d.y));
}
// What is left of a colour behind the air. ray: from the eye, in metres. deep stretches the way for
// what must show further, such as the hills. Counted from the site, so the building stays clear
// when it is seen from a distance.
float skyMist(vec3 ray, float deep) {
    float away = 1.4 * max(0., length(cameraPosition.xz) - 45.);
    vec2 range = mix(vec2(skyRange.x, skyRange.y * deep) + away, vec2(0., 420.), skyHaze);
    return clamp((length(ray) - range.x) / (range.y - range.x), 0., 1.);
}
vec3 skyVeil(vec3 rgb, vec3 ray, float deep) {
    return mix(rgb, skyAir(ray), skyMist(ray, deep));
}
vec3 skyRadiance(vec3 d, float blur) {
    vec3 sky = skyClear(d);
    if (d.y > .0) {
        vec2 uv = d.xz / (.23 + d.y) * .34 + vec2(.43, .33);
        float n = texture2D(skyNoise, uv, blur).b * .67
                + texture2D(skyNoise, uv * 3.13, blur).b * .23
                + texture2D(skyNoise, uv * 7.73, blur).b * .10;
        float veil = smoothstep(.62 - skyCover * .3, .87, n) * smoothstep(.015, .16, d.y);
        vec3 lit = vec3(1.) * skyPhase.x + vec3(1., .77, .56) * skyPhase.y + skyNightLow * 1.5 * skyPhase.z;
        sky = mix(sky, lit * (1. - skyCover * .4), veil * .5);
    }
    float sun = max(0., dot(d, skySun));
    float open = (1. - skyCover) * smoothstep(-.01, .036, skySun.y);
    return sky + open * vec3(1., .81, .51)
        * (.32 * pow(sun, 65.) + 1.2 * smoothstep(.99994, .99999, sun));
}
`;function Dt(t,[e,n,o],h){return t.setRGB(e.r*h.day+n.r*h.dusk+o.r*h.night,e.g*h.day+n.g*h.dusk+o.g*h.night,e.b*h.day+n.b*h.dusk+o.b*h.night)}const Pt=({day:t,dusk:e,night:n})=>[t,e,n].map(ft),ye=({elevation:t})=>vt.smoothstep(-t,-1.5,4),zt=({day:t,dusk:e,night:n},o)=>t*o.day+e*o.dusk+n*o.night;function en(t){const e={skyNoise:{value:Jo()},skySun:{value:new ut(0,1,0)},skyDayHigh:{value:ft(at.sky.day)},skyDayLow:{value:ft(at.horizon.day)},skyDuskHigh:{value:ft(at.sky.dusk)},skyDuskLow:{value:ft(at.horizon.dusk)},skyNightHigh:{value:ft(at.sky.night)},skyNightLow:{value:ft(at.horizon.night)},skyFog:{value:new kt},skyPhase:{value:new ut(1,0,0)},skyRange:{value:new ut(220,1850,0)},skyCover:{value:0},skyHaze:{value:0}},n=new Jt(new xo(1,40,24),new Ge({uniforms:e,side:bo,depthWrite:!1,vertexShader:`
                varying vec3 ray;
                void main() {
                    ray = position;
                    gl_Position = (projectionMatrix * viewMatrix * vec4(position, 0.)).xyww;
                }`,fragmentShader:`
                varying vec3 ray;
                ${ae}
                void main() {
                    gl_FragColor = vec4(skyRadiance(normalize(ray), 0.), 1.);
                    #include <colorspace_fragment>
                }`}));n.name="Sky",n.frustumCulled=!1,n.renderOrder=5,t.add(n);function o(c){return c.fog=!1,Ut(c,"haze",d=>{Object.assign(d.uniforms,e),d.fragmentShader=ae+d.fragmentShader.replace("#include <tonemapping_fragment>",`#include <tonemapping_fragment>
                    gl_FragColor.rgb = skyVeil(gl_FragColor.rgb, -vViewPosition * mat3(viewMatrix), 1.);`)}),c}function h(c,d=1){var f;const[l,a]=((f=eo[c.name])==null?void 0:f.mirror)??[.2,1];return Ut(c,`reflect ${d} ${l}`,r=>{Object.assign(r.uniforms,e),r.fragmentShader=ae+r.fragmentShader.replace("#include <opaque_fragment>",`
                    vec3 skyEye = normalize(vViewPosition);
                    vec3 skyBounce = reflect(-skyEye, normal) * mat3(viewMatrix);
                    float skyRim = pow(1. - saturate(dot(normal, skyEye)), 5.);
                    float skyMirror = ${d.toFixed(2)} * mix(${l.toFixed(3)}, ${a.toFixed(3)}, skyRim);
                    // Below the horizon the glass sees the darker city, not the sky.
                    float skyOpen = .34 + .66 * smoothstep(-.25, .1, skyBounce.y);
                    #ifdef USE_TOWER_LAMP
                        skyMirror *= 1. - .75 * towerLamp.a;
                    #endif
                    outgoingLight = mix(outgoingLight, skyRadiance(skyBounce, 2.) * skyOpen, skyMirror);
                    #include <opaque_fragment>`)}),c}const i=Pt(at.air),u=[["skyDuskHigh",at.sky],["skyDuskLow",at.horizon],[null,at.air]].map(([c,{dusk:d,after:l}])=>({into:c?e[c].value:i[1],dusk:ft(d),after:ft(l)})),p={sun:null,cover:0};function g(c,d,l){e.skySun.value.set(c.east,c.up,-c.north),e.skyPhase.value.set(c.day,c.dusk,c.night);for(const{into:a,dusk:f,after:r}of u)a.lerpColors(f,r,ye(c));Dt(e.skyFog.value,i,c),e.skyRange.value.set(zt(at.hazeFrom,c),zt(at.hazeTo,c),ye(c)),p.sun=c,p.cover=d,e.skyCover.value=d,e.skyHaze.value=l}return{dome:n,uniforms:e,glsl:ae,haze:o,reflect:h,update:g,moment:p}}const Gt=[1,.82,.66,.5],Re=20.5,on=160;function nn(t,e){const n=Gt.length-1;let o=0,h=0,i=0,u=0,p=0,g=0,c=0,d=0,l=0,a=0,f=0,r=0,y=2e4,m=!1,w=0,b=6e4,E=0;function A(x){h!==x&&(h=x,i=5,u=400,p=g=c=d=0,t(Gt[x]))}function S(x,s){if(x>Re){if(m&&(y=Math.min(y*2,6e5)),m=!1,r=0,o||(l=x,a=s),o===n){if(s<f)return;x<l*.85?(f=s+6e4,b=6e4):(o=0,s-a<5e3&&(w=s+b,b=Math.min(b*2,6e5)));return}const k=Gt[o]**2*Re*.8/x;do o++;while(o<n&&Gt[o]**2>k)}else if(o){if(m=!1,r+=g,r<y)return;r=0,m=!0,o--}}return{moving(x,s){if(clearTimeout(E),E=0,A(o),i>0||u>0)i--,u-=x;else if(x&&x<1e3){if(g+=x,p++,x>c?(d=c,c=x):x>d&&(d=x),p<8||p<24&&g<500)return;s>w&&S((g-c-d)/(p-2),s),p=g=c=d=0}},still(){!h||E||(E=setTimeout(()=>{E=0,A(0),e()},on))},full:()=>A(0),get scale(){return Gt[h]}}}const an=t=>t.match(/texture2DCompare\( shadowMap, shadowCoord\.xy[^;]*?shadowCoord\.z \)/g);function sn(t){const e=/shadow = \(\s*(texture2DCompare\( shadowMap[\s\S]*?)\) \* \( 1\.0 \/ 17\.0 \);/.exec(t),n=e&&an(e[1]);if((n==null?void 0:n.length)!==17)return t;const o=[0,2,8,14,16].map(i=>n[i]),h=n.filter(i=>!o.includes(i));return t.replace(e[0],`shadow = ${o.join(" + ")};
            if (shadow > .5 && shadow < 4.5) shadow = (shadow + ${h.join(" + ")}) / 17.;
            else shadow /= 5.;`)}const{ShaderChunk:ce}=Ke;ce.shadowmap_pars_fragment=sn(ce.shadowmap_pars_fragment);ce.lights_fragment_begin=ce.lights_fragment_begin.replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) (\? getShadow\( directionalShadowMap)/,`#ifdef STANDARD
        bool sunward = dot(geometryNormal, directLight.direction) > 0.;
        #else
        bool sunward = true;
        #endif
        directLight.color *= ( directLight.visible && receiveShadow && sunward ) $1`);const rn=new URLSearchParams(location.search),jt=matchMedia("(pointer: coarse)").matches,cn=jt&&Math.min(screen.width,screen.height)<600,ln=cn?26e5:jt?42e5:84e5;function fn(t,e){let n;try{n=new Mo({antialias:!0,powerPreference:"high-performance"})}catch(B){throw Object.assign(new Error("WebGL 2 is not available",{cause:B}),{code:"webgl"})}n.toneMapping=ko,n.shadowMap.enabled=!0,n.shadowMap.type=zo,n.shadowMap.autoUpdate=!1;const o=n.domElement;t.append(o);const h=new Ye,i=new So(32,1,.5,6e3),u={width:1,height:1},p=Number(rn.get("dpr"))||0;let g=!1,c=1;const d=nn(B=>{n.setPixelRatio(c*B),e.emit("pixels",c*B)},()=>b()),l=[];let a=!1,f=!1,r=!1,y=0;function m(){a||(a=!0,requestAnimationFrame(w))}function w(B){a=!1;const z=y?B-y:0,O=z?Math.min(.1,z/1e3):1/60;l.length&&(f=!0);for(let T=0;T<l.length;T++)l[T]&&l[T](O,B)===!1&&(l[T]=null);for(let T=l.length-1;T>=0;T--)l[T]||l.splice(T,1);f&&r&&(f=!1,l.length&&g&&d.moving(z,B),b()),y=l.length?B:0,l.length?m():d.still()}function b(){e.emit("frame"),n.render(h,i)}function E(){f=!0,m()}function A(B){return l.push(B),m(),()=>{const z=l.indexOf(B);z>=0&&(l[z]=null)}}function S(){n.shadowMap.needsUpdate=!0,E()}function x(){u.width=Math.max(1,t.clientWidth),u.height=Math.max(1,t.clientHeight);const B=Math.sqrt(ln/(u.width*u.height));c=p||Math.min(2,devicePixelRatio,B),n.setPixelRatio(c*d.scale),n.setSize(u.width,u.height),i.aspect=u.width/u.height,i.updateProjectionMatrix(),e.emit("resize",u),r&&b()}function s(B="image/png",z){d.full(),b();const{width:O,height:T}=o,P=Object.assign(document.createElement("canvas"),{width:O,height:T}),R=P.getContext("2d");R.drawImage(o,0,0);const U=Math.max(10,Math.round(Math.min(O/110,T/70)));return Object.assign(R,{font:`${U}px system-ui, "PingFang TC", sans-serif`,textAlign:"right",fillStyle:"#fff",shadowColor:"#000c",shadowBlur:U/2}),[...$.credit].reverse().forEach((M,_)=>R.fillText(M,O-U,T-U*(1+_*1.5),O-2*U)),new Promise((M,_)=>{P.toBlob(L=>L?M(L):_(new Error("Capture failed")),B,z)})}async function k(){await n.compileAsync(h,i),r=!0,b()}o.addEventListener("webglcontextlost",()=>{r=!1,e.emit("lost")}),o.addEventListener("webglcontextrestored",async()=>{e.emit("restore"),n.shadowMap.needsUpdate=!0,await k(),e.emit("restored")});const F=()=>new Promise(B=>{E(),requestAnimationFrame(()=>requestAnimationFrame(()=>{g=!p,B()}))});new ResizeObserver(x).observe(t),x();const $={renderer:n,scene:h,camera:i,canvas:o,size:u,draw:E,animate:A,refreshShadows:S,capture:s,start:k,settled:F,credit:[],get fullRatio(){return c},get scale(){return d.scale}};return $}const Qt=Object.keys(no),dn=Qt.length,ht=t=>`cityTint[${Qt.indexOf(t)}]`,It=`
#define saturate(a) clamp(a, 0., 1.)
uniform vec3 cityTint[${dn}];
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
`,un=`
vec3 cityAir(vec3 rgb, vec3 ray, float deep) {
    return skyVeil(rgb, ray, deep);
}
// The sky as windows and water show it: two colours of the hour, from the horizon up.
uniform vec3 cityLow, cityHigh;
vec3 cityMirror(float up) { return mix(cityLow, cityHigh, smoothstep(0., .6, up)); }
// The haze lies in the plain. Hills, and houses on them, rise out of it.
float cityDeep(float hill, float ground) { return 1. + 1.5 * hill * smoothstep(15., 110., ground); }
`,Kt=`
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
`,hn=(t,e)=>`
uniform float contextOpen;
// Highest point, over the street, that a block at home may have, and how strictly.
vec2 duckTo(vec2 home, float foot) {
    float eyeFar = max(length(cameraPosition.xz), .01);
    vec2 way = cameraPosition.xz / eyeFar;
    float along = dot(home, way);
    float aside = abs(dot(home, vec2(-way.y, way.x)));
    float reach = ${t.toFixed(1)} * saturate(1. - along / eyeFar) + 32.;
    float sight = .85 * (cameraPosition.y - (${e.toFixed(2)})) * saturate((along - ${t.toFixed(1)}) / max(1., eyeFar - ${t.toFixed(1)}));
    // A part that stands on a roof has its foot up there. It goes down with the block that carries it.
    float street = min(foot, ${(e+4).toFixed(2)});
    sight = mix(street - 2., max(sight, street - 2.), smoothstep(9., 20., sight - street));
    if (foot > street) sight = mix(street - 2., sight, smoothstep(foot - .5, foot + 1., sight));
    float inWay = contextOpen * smoothstep(-10., 15., along) * (1. - smoothstep(reach, reach + 34., aside));
    return vec2(sight, inWay);
}
float duck(float y, vec2 to) { return mix(y, min(y, to.x), to.y); }
`,mn=`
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
`,pn=`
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
        rgb = cityDim(${ht("roof")}, cityShadow(vAt, facing)) * tone;
    } else {
        // Full sun is reached well before a wall faces it squarely, as on chalk.
        float beam = cityBeam.x * saturate(dot(facing, citySun) * 1.35);
        // Walls without sun still differ, or corners would vanish: the sky is brighter on the side of the sun.
        vec3 dim = ${ht("shade")} * (1. + .055 * dot(facing.xz, normalize(citySun.xz + 1e-4)));
        vec3 bright = mix(dim, ${ht("lit")}, beam);
        rgb = bright;
        if (beam > .004) {
            float dark = cityShadow(vAt, facing);
            // Toward evening the whole sky on that side is warm, so that shadows are too.
            rgb = mix(dim, ${ht("lit")}, beam * (1. - dark * mix(1., .62, skyPhase.y)));
            rgb *= max(1., lightness(bright) * (1. - cityBeam.z * dark) / lightness(rgb));
        }
        if (facing.y < -.5) rgb *= .8;
        rgb *= tone;
        float up = vWall.z;
        rgb *= 1. - ${Mt.contact.toFixed(3)} * saturate(1. - up / 1.8);
        // The cap of the parapet takes the light of the sky and draws the edge of the roof.
        rgb = mix(rgb, max(rgb, ${ht("roof")} * (1. - .5 * cityBeam.z)), .7 * span(up, foot.y, vWall.w - .35, vWall.w + .05));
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
`,Ce=`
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
`,je=t=>`
varying vec3 vAt;
varying vec3 vOut;
varying float vKind;
varying float vGrain;
uniform vec3 cityStreet;
${Me(t)}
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
        rgb = ${ht("ground")};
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
            vec3 hill = mix(${ht("hillShade")}, ${ht("hillLit")}, lit) * (.93 + .14 * vGrain);
            rgb = mix(rgb, hill, vKind);
            deep = cityDeep(vKind, vAt.y);
        }
    #else
        int class_ = int(vKind + .5);
        rgb = class_ == 0 ? ${ht("park")} : class_ == 1 ? ${ht("water")} : class_ == 2 ? ${ht("walk")} : class_ == 3 ? ${ht("curb")} : ${ht("road")};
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
`,Me=t=>{if(!t)return"bool inPlot(vec2 p) { return false; }";const e=t.map(([h])=>h),n=t.map(([,h])=>h),o=t.map(([h,i])=>`vec2(${h.toFixed(2)}, ${i.toFixed(2)})`).join(", ");return`
    bool inPlot(vec2 p) {
        if (p.x < ${Math.min(...e).toFixed(2)} || p.y < ${Math.min(...n).toFixed(2)} || p.x > ${Math.max(...e).toFixed(2)} || p.y > ${Math.max(...n).toFixed(2)}) return false;
        vec2 corner[${t.length}] = vec2[](${o});
        bool inside = false;
        vec2 a = corner[${t.length-1}];
        for (int i = 0; i < ${t.length}; i++) {
            vec2 b = corner[i];
            if ((b.y > p.y) != (a.y > p.y) && p.x < (a.x - b.x) * (p.y - b.y) / (a.y - b.y) + b.x) inside = !inside;
            a = b;
        }
        return inside;
    }`},gn=`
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
`,yn=Array.from({length:11},(t,e)=>{if(!e)return[0,0,0,.62];const n=i=>i-Math.floor(i),o=-.66+e*.135,h=(.56+.14*n(e*.61))*Math.sqrt(Math.max(0,1-o*o*1.15));return[Math.cos(e*2.4)*h,o,Math.sin(e*2.4)*h,.27+.15*n(e*.37+.2)]}).map(t=>`leaves(vec4(${t.map(e=>e.toFixed(3)).join(", ")}));`).join(" "),vn=`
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
        rgb = ${ht("trunk")} * (.8 + .2 * vQuad.x);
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
        ${yn}
        vec3 facing = vRight * bulge.x + vUp * bulge.y + vEye * bulge.z;
        // Every ball also belongs to the round of the whole crown.
        facing = normalize(mix(facing, vRight * at.x + vUp * at.y + vEye * front, .5));
        cover = smoothstep(px, -px, gap);
        if (cover < .05) discard;
        facing = normalize(facing + (vRight * (leaf.x + fine.x) + vUp * (leaf.y + fine.y)) * 1.2 * detail);
        float lit = smoothstep(-.25, .95, dot(facing, citySun)) * mix(.45, 1., cityBeam.x) * (1. - .8 * vTree.z);
        float hollow = smoothstep(-.2, .85, front) * (.66 + .34 * smoothstep(-.9, .5, facing.y));
        rgb = mix(${ht("crownShade")}, ${ht("crownLit")}, lit) * mix(.62, 1.08, hollow) * (1. + (leaf.z * .4 + fine.z * .55) * detail) * (.9 + .2 * vTree.y);
    }
    gl_FragColor = vec4(cityAir(rgb, ray, 1.), cover);
    #include <colorspace_fragment>
    #include <dithering_fragment>
}
`,wn=`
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
`,xn=t=>`
varying vec3 vShape;
varying vec3 vAt;
varying float vSeen;
${Me(t)}
void main() {
    vec3 ray = vAt - cameraPosition;
    float clear = (1. - skyMist(ray, 1.)) * vSeen;
    float dark = 0.;
    vec3 light = vec3(0.);
    if (vShape.z < .5) {
        dark = ${Mt.contact.toFixed(3)} * vShape.y;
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
`;function bn({sky:t,units:e,meta:n}){const o=n.ground??0,h=n.siteOutline,i=Qt.map(R=>Pt(no[R])),[u,p,g,c]=[new kt(1,1,1),ft(Mt.after),new kt,new kt],d=Pt(at.horizon),l=Pt(at.sky),a={cityTint:{value:Qt.map(()=>new kt)},citySun:{value:new ut(0,1,0)},cityBeam:{value:new we(1,1,.24,0)},cityWarm:{value:ft(Mt.warm)},cityCool:{value:ft(Mt.cool)},cityStreet:{value:ft(Mt.street)},cityLit:{value:new Zt},cityBand:{value:new ut},cityLow:{value:new kt},cityHigh:{value:new kt},contextOpen:{value:1},cityShade:{value:null},cityShadeView:{value:new Fe},cityShadeSize:{value:new ut(1e3,1/2048,0)}},f={...t.uniforms,...a},r=t.glsl+It+un,y=hn(n.bounds.radius,o),m=(R,U,M,_={})=>{const L=new Ge({uniforms:f,vertexShader:U,fragmentShader:M,defines:jt?{}:{CITY_FINE:""},..._});return L.name=R,L.toneMapped=!1,L},w={polygonOffset:!0,polygonOffsetFactor:1,polygonOffsetUnits:4},b={city:m("City",It+y+mn,r+Kt+pn),terrain:m("Terrain",It+Ce,r+Kt+je(h),w),cover:m("Ground cover",It+Ce,r+Kt+je(h),{depthWrite:!1}),trees:m("City trees",It+Kt+gn,r+vn,{side:Pe,alphaToCoverage:!0,blending:Ee,blendSrc:ne,blendDst:de,blendSrcAlpha:de,blendDstAlpha:ne}),shade:m("Ground shade",It+Kt+y+wn,r+xn(h),{transparent:!0,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-1,polygonOffsetUnits:-4,blending:Ee,blendSrc:ne,blendDst:Po,blendSrcAlpha:de,blendDstAlpha:ne})};b.terrain.defines.CITY_LAND="";const E=jt?1536:3072,A=jt?900:1150,S=new _o(E,E,{format:xe,generateMipmaps:!1,stencilBuffer:!1});S.depthTexture=Object.assign(new Ao(E,E),{compareFunction:Oo,minFilter:re,magFilter:re}),a.cityShade.value=S.depthTexture,a.cityShadeSize.value.set(A,1/E,0);const x=new Lo(-A/2,A/2,A/2,-A/2,1,3e3),s=new Ye;s.matrixWorldAutoUpdate=!1;const k=new Fo({colorWrite:!1,side:Pe,polygonOffset:!0,polygonOffsetFactor:1.5,polygonOffsetUnits:4}),F=new Fe().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);let $=!0;const B=(R,U)=>{const M=new Jt(R,k);M.position.y=U,M.frustumCulled=!1,M.updateMatrixWorld(!0),s.add(M)};B(Mn(e),0);function z(R,U){const M=g.lerpColors(u,p,ye(R));Qt.forEach((it,j)=>{c.copy(i[j][1]).multiply(M),Dt(a.cityTint.value[j],[i[j][0],c,i[j][2]],R)}),Dt(a.cityLow.value,d,R),Dt(a.cityHigh.value,l,R);const _=vt.clamp(R.elevation/5,0,1),L=R.elevation>0,W=L?1-(1-_)**2:vt.clamp(-R.elevation/6,0,1),G=a.citySun.value;L?G.set(R.east,R.up,-R.north):G.set(-.45,.72,.53).normalize();const K=1-U*.93;a.cityBeam.value.set(W*K,L?vt.smoothstep(R.up,0,.3)*K:0,zt(Mt.shadow,R),vt.smoothstep(R.evening,.42,.78)),a.cityLit.value.set(zt(Mt.windows,R),vt.smoothstep(R.evening,.05,.5)),a.cityBand.value.set(zt(Mt.band,R),zt(Mt.bandHome,R),zt(Mt.bandNear,R));const J=L&&a.cityBeam.value.x>.01?1:0;a.cityShadeSize.value.z=J,J&&($=!0)}let O=!0;function T(R){if(!O&&(!$||!a.cityShadeSize.value.z))return;O=!1,$=!1,x.position.copy(a.citySun.value).multiplyScalar(1500),x.up.set(0,1,0),x.lookAt(0,0,0),x.updateMatrixWorld(),a.cityShadeView.value.multiplyMatrices(F,x.projectionMatrix).multiply(x.matrixWorldInverse);const U=R.getRenderTarget();R.setRenderTarget(S),R.render(s,x),R.setRenderTarget(U)}return{materials:b,uniforms:a,cast:B,update:z,drawShadows:T,renew:()=>{O=!0}}}function Mn(t){const e=[],n=[];for(const p of t.floors)if(!(p.n<2))for(const{id:g}of t.list){if(!t.has(g,p.n))continue;const c=t.outline(g,p.n),d=e.length/3;for(const{x:f,y:r,z:y}of c)e.push(f,r-t.slab,y,f,r+p.h-t.slab+.05,y);const l=c.length;for(let f=0;f<l;f++){const[r,y]=[d+f*2,d+(f+1)%l*2];n.push(r,r+1,y+1,r,y+1,y)}const a=c.map(({x:f,z:r})=>new Zt(f,r));for(const[f,r,y]of Xe.triangulateShape(a,[]))n.push(d+f*2+1,d+r*2+1,d+y*2+1)}const o=t.floors.at(-1),h=new Eo(9,9,o.y+4,24).toNonIndexed(),i=e.length/3;h.translate(0,(o.y+4)/2,0),e.push(...h.attributes.position.array);for(let p=0;p<h.attributes.position.count;p++)n.push(i+p);const u=new be;return u.setAttribute("position",new pe(e,3)),u.setIndex(n),u}const kn=Object.assign({"../taozhu/context.js":()=>nt(()=>import("./context-Bs1RKN4G.js"),[])});function zn(t,e){Ut(t,"plot",n=>{n.fragmentShader=`${Me(e)}
`+n.fragmentShader.replace("#include <clipping_planes_fragment>",`#include <clipping_planes_fragment>
            if (inPlot((cameraPosition - vViewPosition * mat3(viewMatrix)).xz)) discard;`)})}async function Sn(t){const[e]=Object.values(kn);if(!e)return null;try{const{loadContext:n}=await e();return await n(Ke,t)}catch(n){return console.error("Surroundings failed to load",n),null}}async function _n({stage:t,sky:e,bus:n,units:o,meta:h,ready:i}){const u=h.ground??0,p=new Jt(new To(4200,96).rotateX(-Math.PI/2),e.haze(new Qe({color:ft("--scene-ground"),roughness:.82})));p.name="Ground",p.position.y=u-.05,p.receiveShadow=!0,t.scene.add(p);const g=bn({sky:e,units:o,meta:h}),c=h.landmarks||"plain",d=await Sn({materials:g.materials,landmarks:c}),l=w=>d==null?void 0:d.group.getObjectByName(w),a=d?["Terrain","Ground cover","Ground shade","City trees"].map(l):[];if(d){d.group.position.y=u,["City","City trees","Terrain","Ground cover"].forEach((F,$)=>l(F).renderOrder=$+1),l("Ground shade").renderOrder=-1,l("City").castShadow=!0,l("City").customDepthMaterial=new Do({depthPacking:Ro}),g.cast(l("City").geometry,u);const{kind:w}=l("Ground cover").geometry.attributes,{r:b,g:E,b:A}=ft("--scene-park"),S=new Uint8Array(w.count*4);for(let F=0;F<w.count;F++)w.getX(F)===0&&S.set([b*255,E*255,A*255,255],F*4);l("Ground cover").geometry.setAttribute("color",new Co(S,4,!0)),t.scene.add(d.group);const{geometry:x,userData:s}=l("Ground shade"),k=()=>{g.update(e.moment.sun,e.moment.cover),x.setDrawRange(0,g.uniforms.cityBeam.value.w>0?1/0:s.day)};n.on("light",k),n.on("restore",g.renew),k(),g.drawShadows(t.renderer),n.on("frame",()=>{d.group.visible&&g.drawShadows(t.renderer)})}h.siteOutline&&zn(p.material,h.siteOutline);let f=!0;const r=await i;function y(){const w=o.floors.some(({n:E,kind:A})=>A==="basement"&&r.floorState(E).visible),b=f&&!!d;d&&(d.group.visible=b);for(const E of a)E.visible=!w;p.visible=!b&&!w,t.credit=b?d.attribution:[],t.refreshShadows()}n.on("floor",({floor:w})=>{w<0&&y()}),y();let m=null;return n.on("orbit",w=>{m==null||m(),m=t.animate(b=>{const E=g.uniforms.contextOpen;return E.value=vt.clamp(E.value+(w?b:-b)*2,0,1),E.value!==Number(w)})}),{ground:p,group:(d==null?void 0:d.group)??null,materials:d?{city:g.materials.city,terrain:g.materials.terrain,cover:g.materials.cover,trees:g.materials.trees}:{},landmarkStyle:c,landmarks:((d==null?void 0:d.landmarks)??[]).map(w=>({...w,position:[w.position[0],w.position[1]+u,w.position[2]]})),attribution:(d==null?void 0:d.attribution)??[],heightAt:(w,b)=>u+((d==null?void 0:d.heightAt(w,b))??0),setVisible(w){f=w,y()},get visible(){return f&&!!d}}}const An=new Je,On=Ze.prototype.intersectsObject;Ze.prototype.intersectsObject=function(t){if(!On.call(this,t))return!1;if(!t.userData.boxed)return!0;const{geometry:e}=t;return e.boundingBox||e.computeBoundingBox(),this.intersectsBox(An.copy(e.boundingBox).applyMatrix4(t.matrixWorld))};function Ln(t){t.traverse(e=>{e.isMesh&&!e.isInstancedMesh&&!e.isSkinnedMesh&&(e.userData.boxed=!0)})}function Fn(t,e){const{geometry:n,material:o}=t,{position:h}=n.attributes,{array:i}=n.index,u=i.length/3,p=[0,2].map(a=>Float32Array.from({length:u},(f,r)=>{let y=0;for(let m=0;m<3;m++)y+=h.getComponent(i[r*3+m],a);return y})),g=Uint32Array.from({length:u},(a,f)=>f),c=[];(function a(f,r,y){if(!y)return c.push([f,r]);const m=g.subarray(f,r),w=p.map(s=>{let k=1/0,F=-1/0;for(const $ of m)k=Math.min(k,s[$]),F=Math.max(F,s[$]);return F-k}),b=p[w[0]>w[1]?0:1],E=f+r>>1,A=Float32Array.from(m,s=>b[s]).sort()[E-f],S=[m.filter(s=>b[s]<A),m.filter(s=>b[s]===A),m.filter(s=>b[s]>A)];let x=0;for(const s of S)m.set(s,x),x+=s.length;a(f,E,y-1),a(E,r,y-1)})(0,u,e);const d=i.slice();g.forEach((a,f)=>{for(let r=0;r<3;r++)i[f*3+r]=d[a*3+r]}),n.index.needsUpdate=!0;const l=new ut;for(const[a,f]of c){const r=new be;r.setIndex(n.index);for(const[m,w]of Object.entries(n.attributes))r.setAttribute(m,w);r.setDrawRange(a*3,(f-a)*3),r.boundingBox=new Je;for(let m=a*3;m<f*3;m++)r.boundingBox.expandByPoint(l.fromBufferAttribute(h,i[m]));r.boundingSphere=r.boundingBox.getBoundingSphere(new jo);const y=new Jt(r,o);y.name=`${t.name} tile`;for(const m of["renderOrder","castShadow","receiveShadow","customDepthMaterial","onBeforeRender"])y[m]=t[m];y.userData.boxed=!0,t.add(y)}t.layers.set(31)}const Et=128,se=2;function Pn({list:t}){const n=t.flatMap(({polygon:c})=>c),[o,h]=[0,1].map(c=>n.map(d=>d[c])),i=new we(Math.min(...o)-1,Math.min(...h)-1);i.z=1/(Math.max(...o)+1-i.x),i.w=1/(Math.max(...h)+1-i.y);const u=t.flatMap(({polygon:c})=>c.map((d,l)=>{const a=c[(l+1)%c.length],[f,r]=[a[0]-d[0],a[1]-d[1]];return[d[0],d[1],f,r,1/(f*f+r*r||1)]})),p=new Uint8Array(Et*Et);for(let c=0;c<p.length;c++){const d=i.x+(c%Et+.5)/Et/i.z,l=i.y+(Math.floor(c/Et)+.5)/Et/i.w;let a=se*se;for(const[f,r,y,m,w]of u){const b=vt.clamp(((d-f)*y+(l-r)*m)*w,0,1);a=Math.min(a,(d-f-b*y)**2+(l-r-b*m)**2)}p[c]=Math.sqrt(a)/se*255}const g=new ve(p,Et,Et,xe);return g.minFilter=g.magFilter=re,g.unpackAlignment=1,g.needsUpdate=!0,{map:g,frame:i}}function En(t,{units:e,bus:n,moment:o}){const{map:h,frame:i}=Pn(e),u={finishRim:{value:h},finishFrame:{value:i},finishSky:{value:new kt},finishUnder:{value:new kt},finishWash:{value:new kt},finishSide:{value:new ut},finishNight:{value:0}};for(const[l,{tone:a,roughness:f,opacity:r,open:y=0,glow:m=0}]of Object.entries(eo)){const w=t.materials.get(l);if(w){if(a&&w.color.set(a),f!==void 0&&(w.roughness=f),r!==void 0){const b=w.opacity.toFixed(3);w.opacity=r,e.patchMaterial(w,"finish glass",{diffuse:`
                #ifdef USE_TOWER_LAMP
                    diffuseColor.a = mix(diffuseColor.a, max(diffuseColor.a, ${b}), towerLamp.a);
                #endif`})}l==="facade_glass"&&e.patchMaterial(w,"finish room",{emissive:"diffuseColor.a = mix(diffuseColor.a, .92, towerOpen);"}),m&&e.patchMaterial(w,`finish glow ${m}`,{uniforms:u,declare:`uniform float finishNight;
`,emissive:`totalEmissiveRadiance += diffuseColor.rgb * finishNight * ${m.toFixed(3)};`}),y&&e.patchMaterial(w,`finish ${y}`,{uniforms:u,declare:`uniform sampler2D finishRim; uniform vec4 finishFrame; uniform vec3 finishSky, finishUnder, finishWash, finishSide;
`,emissive:`
                float finishFace = dot(normal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz);
                float finishDown = smoothstep(.5, .9, -finishFace);
                // Only light colours reflect enough of the sky to count.
                float finishPale = smoothstep(.2, .6, dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)));
                // The sky is brighter on the side of the sun, so that a building in shade still has two sides.
                float finishToward = 1. + dot(normal, mat3(viewMatrix) * finishSide);
                totalEmissiveRadiance += diffuseColor.rgb * finishSky * (${y.toFixed(2)} * finishPale * finishToward * (1. - finishDown));
                if (finishDown > 0.) {
                    vec3 finishLow = finishUnder;
                    if (towerFloor >= 0 && towerUnit >= 0) {
                        float finishIn = textureLod(finishRim, (towerPlan - finishFrame.xy) * finishFrame.zw, 0.).r * ${se.toFixed(1)};
                        finishLow += finishWash * smoothstep(1.5, .1, finishIn);
                    }
                    totalEmissiveRadiance += finishLow * finishDown;
                }`})}}const p=Pt(at.ambient),g=Pt(at.under),c=ft("#ffbd7d");function d(){const{sun:l}=o;Dt(u.finishSky.value,p,l).multiplyScalar(zt(at.fill,l)),u.finishSide.value.set(l.east,0,-l.north).normalize().multiplyScalar(.16),Dt(u.finishUnder.value,g,l),u.finishNight.value=l.evening,u.finishWash.value.copy(c).multiplyScalar(.3*vt.smoothstep(l.evening,.3,.9))}n.on("light",d),d()}function Tn({stage:t,view:e,modes:n,bus:o,pick:h}){const{canvas:i,size:u}=t,p=new Map,g=new Map;let c=null,d=null,l=null,a={x:0,y:0,time:0};const f=(s,k)=>Math.hypot(s.clientX-k.clientX,s.clientY-k.clientY),r=()=>{var s;return(s=n.spec)==null?void 0:s.controls},y=()=>180/Math.min(u.width,u.height);i.addEventListener("pointerdown",s=>{var k,F;i.setPointerCapture(s.pointerId),p.set(s.pointerId,s),c=p.size===1&&s.button===0?s:null,a={x:0,y:0,time:0},(F=(k=r())==null?void 0:k.down)==null||F.call(k,s)}),i.addEventListener("pointermove",s=>{var $;c&&f(c,s)>(s.pointerType==="mouse"?5:10)&&(c=null);const k=p.get(s.pointerId);if(!k){s.pointerType==="mouse"&&o.has("hover")&&A(s);return}if(c)return;const F=r();F?($=F.move)==null||$.call(F,s):m(s,k),p.set(s.pointerId,s)});function m(s,k){const F=s.clientX-k.clientX,$=s.clientY-k.clientY;let B=null;for(const z of p.values())z!==k&&(B=z);if(B)e.zoom(Math.max(10,f(k,B))/Math.max(10,f(s,B)),26),e.pan(F/2,$/2);else if(s.shiftKey||s.buttons&6)e.pan(F,$);else{const z=y();e.rotate(F*z,$*z*.7);const O=Math.max(1,s.timeStamp-k.timeStamp);a={x:F*z/O,y:$*z*.7/O,time:s.timeStamp}}}function w(s){var k,F;if(p.delete(s.pointerId)){if((F=(k=r())==null?void 0:k.up)==null||F.call(k,s),s.type!=="pointerup"){c=null;return}c&&s.timeStamp-c.timeStamp<500?E(s):!r()&&!p.size&&s.timeStamp-a.time<40&&e.rotate(a.x*160,a.y*160,5),c=null}}i.addEventListener("pointerup",w),i.addEventListener("pointercancel",w);const b=[];function E(s){for(const z of b)if(z(s))return;const k=d&&s.timeStamp-d.timeStamp<350&&f(s,d)<24;d=k?null:s;const{spec:F}=n,B=(F==null?void 0:F.tap)||o.has("tap")||k?h(s.clientX,s.clientY):null;k?(!(F!=null&&F.controls)&&B&&e.focus(B.point),o.emit("doubletap",{event:s,hit:B})):F!=null&&F.tap?F.tap(B,s):o.emit("tap",{event:s,hit:B})}function A(s){l||requestAnimationFrame(()=>{const{clientX:k,clientY:F}=l,$=l;l=null,p.size||o.emit("hover",{event:$,hit:h(k,F)})}),l=s}i.addEventListener("pointerleave",s=>{p.size||o.emit("hover",{event:s,hit:null})}),i.addEventListener("wheel",s=>{var B;s.preventDefault();const k=r();if(k){(B=k.wheel)==null||B.call(k,s);return}const F=s.deltaMode===1?16:s.deltaMode===2?u.height:1,$=Math.max(-240,Math.min(240,s.deltaY*F));e.zoom(Math.exp($*(s.ctrlKey?.009:.0016)))},{passive:!1}),i.addEventListener("contextmenu",s=>s.preventDefault());function S(s,k){g.has(s)||g.set(s,[]),g.get(s).unshift(k)}window.addEventListener("keydown",s=>{var F,$,B,z;if(!(s.isComposing||s.ctrlKey||s.altKey||s.metaKey||($=(F=s.target).closest)!=null&&$.call(F,"input, textarea, select, [contenteditable]")&&s.code!=="Escape")){if(s.code!=="Escape"&&((z=(B=r())==null?void 0:B.key)!=null&&z.call(B,s))){s.preventDefault();return}for(const O of g.get(s.code)??[])if(O(s)!==!1){s.preventDefault();return}}});const x=s=>()=>r()?!1:void s();return S("ArrowLeft",x(()=>e.rotate(9,0,8))),S("ArrowRight",x(()=>e.rotate(-9,0,8))),S("ArrowUp",x(()=>e.rotate(0,6,8))),S("ArrowDown",x(()=>e.rotate(0,-6,8))),S("Equal",x(()=>e.zoom(.85))),S("Minus",x(()=>e.zoom(1/.85))),{shortcut:S,guard:s=>b.push(s)}}const Lt=5,Dn=[0,0,0,0,0];function Rn(t,{draw:e,animate:n}){const o=Math.max(1,t.list.length),h=o*t.floors.length,i=new Float32Array(h*Lt),u=new Float32Array(h*Lt),p=new Float32Array(h*Lt),g=new ve(new Uint8Array(h*8),o*2,t.floors.length);g.colorSpace=$o,g.needsUpdate=!0;const c={towerLamps:{value:g},towerLampLevel:{value:new Zt(.8,.55)}};let d=null;const l=(S,x)=>(t.indexOfFloor.get(x)*o+t.indexOfUnit.get(S))*Lt;function a(S){const{data:x}=g.image;for(let s=0;s<h;s++){const k=s*Lt;for(let $=0;$<Lt;$++)i[k+$]=u[k+$]+(p[k+$]-u[k+$])*S;const F=(Math.floor(s/o)*o*2+s%o)*4;for(let $=0;$<4;$++)x[F+$]=i[k+$]*255;x[F+o*4+3]=i[k+4]*127.5}g.needsUpdate=!0}function f(S){d==null||d(),d=null,u.set(i);for(let s=0;s<u.length;s+=Lt)if(u[s+3]){if(!p[s+3])for(let k=0;k<3;k++)p[s+k]=u[s+k]}else for(let k=0;k<3;k++)u[s+k]=p[s+k];if(!S){a(1),e();return}let x=0;d=n(s=>(x=Math.min(1,x+s*1e3/S),a(x*x*(3-2*x)),x<1))}function r(S,x,s){const k=l(S,x);p.set(s??Dn,k),s&&s.length<Lt&&(p[k+4]=1)}function y(S,x,s,{fade:k=0}={}){t.has(S,x)&&(r(S,x,s),f(k))}function m(S,{fade:x=0}={}){p.fill(0);for(const{n:s,units:k=[]}of t.floors)for(const F of k)t.has(F,s)&&r(F,s,S({unitId:F,floor:s}));f(x)}const w=S=>m(()=>null,S),b=(S,x)=>[...p.subarray(l(S,x),l(S,x)+Lt)];function E(S,{tint:x=1,glow:s=1}={}){t.patchMaterial(S,`lamp ${x} ${s}`,{uniforms:c,declare:`#define USE_TOWER_LAMP
uniform sampler2D towerLamps; uniform vec2 towerLampLevel;
`,diffuse:`
                vec4 towerLamp = vec4(0.);
                float towerGlow = 0.;
                if (towerUnit >= 0) {
                    towerLamp = texelFetch(towerLamps, ivec2(towerUnit, towerFloor), 0);
                    towerGlow = texelFetch(towerLamps, ivec2(towerUnit + ${o}, towerFloor), 0).a * 2.;
                }
                diffuseColor.rgb = mix(diffuseColor.rgb, towerLamp.rgb, towerLamp.a * towerLampLevel.x * ${x.toFixed(3)});`,emissive:`
                totalEmissiveRadiance *= 1. - towerLamp.a;
                totalEmissiveRadiance += towerLamp.rgb * towerLamp.a * towerGlow * towerLampLevel.y * ${s.toFixed(3)};`})}function A(S,x){c.towerLampLevel.value.set(S,x)}return{set:y,fill:m,clear:w,get:b,patchMaterial:E,setLevel:A}}const $e=864e5,_t=Math.PI/180,ue=t=>new Date(t).toISOString().slice(0,10),he=(t,e,n)=>Math.max(0,Math.min(1,(n-t)/(e-t)));function Cn({lat:t,lng:e,zone:n}){const o=new Intl.DateTimeFormat("en-US",{timeZone:n,hourCycle:"h23",year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric"}),h=new Map;function i(a){const f={};for(const{type:y,value:m}of o.formatToParts(a))f[y]=Number(m);const r=Date.UTC(f.year,f.month-1,f.day,f.hour,f.minute);return Math.round((r-a)/6e4)}function u(a,f){const r=a+Math.floor(f/60)*36e5;let y=h.get(r);return y===void 0&&(y=i(r-i(r)*6e4),h.set(r,y)),y}function p(a=Date.now()){const f=Math.floor(a/6e4)+i(a-a%6e4);return{date:Math.floor(f/1440)*$e,minute:(f%1440+1440)%1440}}function g(a,f){const r=(a/$e+f/1440-10957.5)/36525,y=(280.46646+r*(36000.76983+r*3032e-7))%360*_t,m=(357.52911+r*(35999.05029-r*1537e-7))*_t,w=.016708634-r*(42037e-9+1267e-10*r),b=(1.914602-r*(.004817+14e-6*r))*Math.sin(m)+(.019993-101e-6*r)*Math.sin(2*m)+289e-6*Math.sin(3*m),E=(125.04-1934.136*r)*_t,A=y+(b-.00569-.00478*Math.sin(E))*_t,S=(23+(26+(21.448-r*(46.815+r*(59e-5-.001813*r)))/60)/60+.00256*Math.cos(E))*_t,x=Math.asin(Math.sin(S)*Math.sin(A)),s=Math.tan(S/2)**2,k=4/_t*(s*Math.sin(2*y)-2*w*Math.sin(m)+4*w*s*Math.sin(m)*Math.cos(2*y)-.5*s*s*Math.sin(4*y)-1.25*w*w*Math.sin(2*m));return{decl:x,eq:k}}function c(a,f){const r=f-u(a,f),{decl:y,eq:m}=g(a,r),w=((r+m)/4+e-180)*_t,b=t*_t,E=Math.cos(y)*Math.cos(w),A=-Math.cos(y)*Math.sin(w),S=Math.cos(b)*Math.sin(y)-Math.sin(b)*E,x=Math.sin(b)*Math.sin(y)+Math.cos(b)*E,s=Math.atan2(x,Math.hypot(A,S))/_t,k=(Math.atan2(A,S)/_t+360)%360;return{east:A,north:S,up:x,elevation:s,azimuth:k}}function d(a){const f=720-4*e+u(a,720)-g(a,720).eq,r=m=>c(a,m).elevation>-.833;function y(m,w){if(r(m)||!r(w))return null;for(let b=0;b<16;b++){const E=(m+w)/2;r(E)?w=E:m=E}return Math.round(w)}return{rise:y(f-720,f),noon:Math.round(f),set:y(f+720,f)}}function l(a,f){const r=c(a,f);return r.day=he(5,25,r.elevation),r.night=he(5,-6,r.elevation),r.dusk=1-r.day-r.night,r.evening=he(8,-6,r.elevation),r}return{now:p,position:c,daylight:d,sunlight:l}}const{clamp:me,lerp:Be}=vt,Ie=t=>{const e=Math.round(t)%1440;return String(Math.floor(e/60)).padStart(2,"0")+":"+String(e%60).padStart(2,"0")},We=(t,e,n,o)=>zt({day:t,dusk:e,night:n},o);function jn({stage:t,sky:e,lamp:n,state:o,bus:h,meta:i}){const{scene:u,renderer:p}=t,{bounds:g}=i,c=Cn(i.site),d=g.height/2,l=Math.hypot(g.radius,d)*1.12,a=jt?2048:4096,f=new Bo;f.target.position.set(0,d,0),f.castShadow=!0,f.shadow.mapSize.set(a,a),Object.assign(f.shadow.camera,{left:-l,right:l,top:l,bottom:-l,near:1,far:2600}),f.shadow.bias=-12e-5,f.shadow.normalBias=.05;const r=new Io;u.add(f,f.target,r);const y=Pt(at.sun),m=Pt(at.ambient),w=Pt(at.bounce),b={towerEvening:{value:0}},E=new ut,A=new ut(-.45,.72,.53).normalize(),S={cover:0,haze:0},x=new Map;let s;o.define("date",{initial:ue(c.now().date),always:!0,parse:O=>Number.isFinite(Date.parse(O))?ue(Date.parse(O)):void 0}),o.define("time",{initial:600,always:!0,format:Ie,parse(O){const[T,P]=O.split(":").map(Number);return Number.isFinite(T+P)?me(T*60+P,0,1439):void 0}});function k(){const{cover:O,haze:T}=S;s=c.sunlight(Date.parse(o.get("date")),o.get("time"));const{elevation:P}=s,R=P>0,{day:U,dusk:M,night:_}=at.sunlight,L=R?Be(M,U,s.day)*(1-(1-me(P/5,0,1))**2)*(1-O*.93):_*me(-P/6,0,1);E.copy(R?e.uniforms.skySun.value.set(s.east,s.up,-s.north):A),f.position.copy(f.target.position).addScaledVector(E,1500),f.intensity=L,R?f.color.copy(y[1]).lerp(y[0],s.day):f.color.copy(y[2]),f.shadow.radius=We(2,3,4,s)*(jt?.5:1),r.intensity=zt(at.skylight,s)*(1+O*.55*(1-s.night)),Dt(r.color,m,s),Dt(r.groundColor,w,s),p.toneMappingExposure=zt(at.exposure,s),b.towerEvening.value=s.evening,n.setLevel(Be(.3,.8,s.day),We(.7,.65,.7,s)),e.update(s,O,T),document.documentElement.dataset.sky=s.night>.5?"night":"day",h.emit("light",s),t.refreshShadows()}function F({date:O,minute:T,cover:P,haze:R}){(P!==void 0||R!==void 0)&&(Object.assign(S,{cover:P??S.cover,haze:R??S.haze}),k()),O!==void 0&&o.set("date",O),T!==void 0&&o.set("time",(T%1440+1440)%1440)}function $(O=o.get("date")){return x.has(O)||x.set(O,c.daylight(Date.parse(O))),x.get(O)}function B(O,T,P=new ut){const{east:R,north:U,up:M,elevation:_,azimuth:L}=c.position(Date.parse(O),T);return{direction:P.set(R,M,-U),elevation:_,azimuth:L}}function z(){const{date:O,minute:T}=c.now();return{date:ue(O),minute:T}}return o.watch("date",k,{now:!1}),o.watch("time",k),{sun:f,ambient:r,uniforms:b,weather:S,set:F,daylight:$,sunAt:B,now:z,clock:Ie,get date(){return o.get("date")},get minute(){return o.get("time")},get current(){return s}}}const $n=t=>t.reduce((e,[n,o],h)=>e+n*t[(h+1)%t.length][1]-t[(h+1)%t.length][0]*o,0)/2,Xt=t=>$n(t)<0?[...t].reverse():t;function Rt(t,e,n=5){const o=[],h=t.length;for(let i=0;i<h;i++){const[u,p]=t[i],g=([l,a])=>{const f=Math.hypot(l-u,a-p),r=Math.min(e,f*.45);return[u+(l-u)/f*r,p+(a-p)/f*r]},c=g(t[(i+h-1)%h]),d=g(t[(i+1)%h]);for(let l=0;l<=n;l++){const a=l/n,f=1-a;o.push([f*f*c[0]+2*f*a*u+a*a*d[0],f*f*c[1]+2*f*a*p+a*a*d[1]])}}return o}function Ft(t,e){const n=Xt(t);return n.map(([o,h],i)=>{const[u,p]=n[(i+n.length-1)%n.length],[g,c]=n[(i+1)%n.length],[d,l]=[(o-u)/Math.hypot(o-u,h-p),(h-p)/Math.hypot(o-u,h-p)],[a,f]=[(g-o)/Math.hypot(g-o,c-h),(c-h)/Math.hypot(g-o,c-h)],r=e/Math.max(.3,1+d*a+l*f);return[o-(l+f)*r,h+(d+a)*r]})}const Wt=(t,e=48,[n,o]=[0,0])=>Array.from({length:e},(h,i)=>{const u=i/e*Math.PI*2;return[n+Math.cos(u)*t,o+Math.sin(u)*t]});class dt{constructor(){oe(this,"position",[]);oe(this,"normal",[]);oe(this,"index",[])}vertex(e,n,o,h,i,u){return this.position.push(e,n,o),this.normal.push(h,i,u),this.position.length/3-1}face(e,n,o){const h=Xt(e),i=this.position.length/3;for(const[u,p]of h)this.vertex(u,n,p,0,o?1:-1,0);for(const[u,p,g]of Xe.triangulateShape(h.map(([c,d])=>new Zt(c,d)),[]))this.index.push(...o?[i+u,i+g,i+p]:[i+u,i+p,i+g])}wall(e,n,o,h=!1){const i=Xt(e),u=h?-1:1,p=i.map(([c,d],l)=>{const[a,f]=i[(l+1)%i.length],r=Math.hypot(a-c,f-d)||1;return[(f-d)/r*u,-(a-c)/r*u]}),g=(c,d)=>{if(c[0]*d[0]+c[1]*d[1]<.86)return c;const l=Math.hypot(c[0]+d[0],c[1]+d[1]);return[(c[0]+d[0])/l,(c[1]+d[1])/l]};for(let c=0;c<i.length;c++){const d=(c+1)%i.length,l=g(p[c],p[(c+i.length-1)%i.length]),a=g(p[c],p[d]),f=this.vertex(i[c][0],n,i[c][1],l[0],0,l[1]),r=this.vertex(i[d][0],n,i[d][1],a[0],0,a[1]),y=this.vertex(i[d][0],o,i[d][1],a[0],0,a[1]),m=this.vertex(i[c][0],o,i[c][1],l[0],0,l[1]);this.index.push(...h?[f,r,y,f,y,m]:[f,y,r,f,m,y])}}prism(e,n,o){this.wall(e,n,o),this.face(e,o,!0),this.face(e,n,!1)}curb(e,n,o,h){const i=Xt(e),u=Ft(i,n);this.wall(i,o,h),this.wall(u,o,h,!0);for(let p=0;p<i.length;p++){const g=(p+1)%i.length,[c,d,l,a]=[i[p],i[g],u[g],u[p]].map(([f,r])=>this.vertex(f,h,r,0,1,0));this.index.push(c,l,d,c,a,l)}}posts(e,n,o,h,i){const u=Xt(e);for(let p=0;p<u.length;p++){const[g,c]=u[p],[d,l]=u[(p+1)%u.length],a=Math.hypot(d-g,l-c),f=Math.floor(a/n),[r,y]=[(d-g)/a,(l-c)/a];for(let m=0;m<f;m++){const w=(m+.5)/f*a,[b,E]=[g+r*w,c+y*w],A=o/2,S=(x,s)=>[b+r*A*x+y*A*s,E+y*A*x-r*A*s];this.wall([S(-1,-1),S(1,-1),S(1,1),S(-1,1)],h,i)}}}build(e=0){const n=new be;return n.setAttribute("position",new pe(this.position,3)),n.setAttribute("normal",new pe(this.normal,3)),n.setIndex(this.index),e?n.rotateY(vt.degToRad(e)):n}}const Bn=t=>String(t).padStart(2,"0");function In(t){const e=(T,P,R,U=0)=>Object.assign(new Qe({color:ft(P),roughness:R,metalness:U}),{name:T}),n=e("Pale stone","--scene-structure",.58),o=e("Planter stone","--scene-planter",.76),h=e("Soffit","#6d7277",.6),i=e("facade_glass","--scene-glass",.16),u=e("Window frame","#4d5a66",.45),p=e("Paving","--scene-ground",.82),g=e("Lawn","--scene-park",.95);i.color.multiplyScalar(.42);const c=new Te;c.name="Tower";function d(T,P,R=0){const U=new Te;U.name=T;for(const[M,_]of P){if(!_.index.length)continue;const L=new Jt(_.build(R),M);L.name=`${T} ${M.name}`,U.add(L)}return c.add(U),U}const l=t.slab??.35,a=new Map(t.units.map(T=>[T.id,T.polygon])),f=[[-6.5,-7],[6.5,-7],[6.5,7],[-6.5,7]];for(const{n:T,y:P,h:R,twist:U,kind:M,units:_=[]}of t.floors){if(M!=="residential")continue;const L=new dt,W=new dt,G=new dt,K=new dt,J=new dt,it=P+R-l;L.prism(f,P-l,P),K.wall(Ft(f,.7),P,it);for(const j of _.map(q=>a.get(q))){const q=Rt(j,3.4);L.wall(q,P-l,P+.02),L.face(q,P+.02,!0),W.face(q,P-l,!1),G.curb(Ft(q,.12),.75,P,P+.62);const V=Ft(Rt(j,2.2,3),2.7);K.wall(V,P,it),J.posts(V,1.7,.09,P,it)}d(`Floor_${Bn(T)}`,[[n,L],[h,W],[o,G],[i,K],[u,J]],U)}const r=t.floors.find(T=>T.kind==="roof"),y=[...a.values()];if(r){const T=new dt,P=new dt,R=new dt;T.prism(f,r.y-l,r.y);for(const U of y){const M=Rt(U,3.4);T.prism(M,r.y-l,r.y),P.curb(Ft(M,.12),.75,r.y,r.y+.62);const _=Ft(Rt(U,3),1.6);R.curb(_,.9,r.y+r.h-1.5,r.y+r.h-.9),R.posts(Ft(_,.45),6,.22,r.y,r.y+r.h-1.5)}d("Roof",[[n,T],[o,P],[u,R]],r.twist)}const m=t.floors.find(T=>T.kind==="lobby"),w=new dt,b=new dt,E=new dt,A=new dt,S=new dt;for(const T of y){const P=Ft(Rt(T,2.2,3),4.2);b.wall(P,.45,m.h-l),E.posts(P,2.6,.14,.45,m.h-l),A.prism(Ft(Rt(T,3.4),-2.2),.02,.45);for(const R of[[17,-7],[17,6]])S.wall(Wt(.95,24,T[0][0]>0?R:R.map(U=>-U)),0,m.h-l)}w.prism([[-6,-6.4],[6,-6.4],[6,6.4],[-6,6.4]],.46,.6),A.prism([[-7,-9],[7,-9],[7,9],[-7,9]],.02,.45),d("Floor_01",[[n,w],[i,b],[u,E]]),d("Podium",[[p,A]]),d("Structure_Columns",[[n,S]]);const x=new dt,s=new dt,k=new dt,F=t.bounds.height,$=Math.min(...t.floors.map(T=>T.y));x.wall(Wt(5.4),0,F-.6),s.prism(Wt(5.7),F-.6,F),k.posts(Wt(5.45,24),1.4,.16,0,F-.6),d("Core",[[i,x],[n,s],[u,k]]);for(const{n:T,y:P,h:R,kind:U}of t.floors){if(U!=="basement")continue;const M=[[-38,-30],[38,-30],[38,30],[-38,30]],_=new dt;_.prism(M,P-l,P),_.curb(M,.6,P,P+R-l);for(const L of[-24,-8,8,24])for(const W of[-15,15])_.wall([[L-.5,W-.5],[L+.5,W-.5],[L+.5,W+.5],[L-.5,W+.5]],P,P+R-l);P===$&&_.wall(Wt(5.4),P,0),d(`Basement_B${-T}`,[[n,_]])}const B=new dt,z=new dt,O=Rt([[-52,-44],[52,-44],[52,44],[-52,44]],8);B.face(O,.012,!0),B.curb(O,.5,0,.8);for(const[T,P,R,U]of[[-32,28,14,9],[32,29,14,8],[-34,-28,12,10],[33,-28,13,10],[0,-34,12,5]])z.prism(Wt(1,40).map(([M,_])=>[T+M*R,P+_*U]),.012,.16);return d("Site",[[p,B],[g,z]]),c}async function Wn(t,e){const n=t.model&&to(t.model);if(!n)return In(t);const o=new Wo().setMeshoptDecoder(Uo),{scene:h}=await o.loadAsync(n,({loaded:i})=>e(1-Math.exp(-i/26e5)));return h}async function Un({meta:t,stage:e,bus:n,units:o,lamp:h,light:i,sky:u,progress:p}){var B;const g=await Wn(t,p);g.updateMatrixWorld(!0);const c=new Map,d=new Map,l=new Map,a=/^(Floor_\d\d|Podium|Core|Structure_\w+|Roof|Basement_B\d+|Site)$/,f=z=>{for(let O=z;O;O=O.parent)if(c.has(O.name)&&c.get(O.name)===O)return O.name;return null};g.traverse(z=>{if(a.test(z.name)&&!f(z.parent)&&(c.set(z.name,z),l.set(z.name,z.position.y)),!!z.isMesh)for(const O of[z.material].flat())d.set(O.name,O),O.forceSinglePass=!0});for(const[z,O]of c)/^(Basement|Structure)_/.test(z)&&(O.visible=!1);const r=(B=o.floors.find(z=>z.kind==="roof"))==null?void 0:B.n,y=z=>z<0?`Basement_B${-z}`:z===r?"Roof":`Floor_${String(z).padStart(2,"0")}`,m=new Map(o.floors.map(z=>[y(z.n),z.n])),w={uniforms:{...i.uniforms,towerWindow:{value:ft("--scene-window")}},declare:`uniform vec3 towerWindow; uniform float towerEvening;
            float towerHash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
`,emissive:`
            float towerRoom = towerHash(vec3(floor(towerPlan / 5.2), float(towerFloor)));
            float towerOpen = towerRoom > .85 ? min(1., towerEvening * 2.)
                : towerRoom > .65 ? max(0., towerEvening * 2. - 1.) : 0.;
            totalEmissiveRadiance += towerWindow * towerOpen * (.55 + .45 * towerHash(vec3(towerRoom)));`},b=z=>/glass/i.test(z.name),E=z=>/facade_glass/i.test(z.name);for(const z of d.values())(b(z)||/water/i.test(z.name))&&u.reflect(z);const A=new Set;for(const[z,O]of c){const T=z.startsWith("Floor_");O.traverse(P=>{P.isMesh&&(P.castShadow=!(b(P.material)&&P.material.transparent),P.receiveShadow=!0,!(!T||A.has(P.material))&&(A.add(P.material),E(P.material)&&(o.patchMaterial(P.material,"windows",w),h.patchMaterial(P.material))))})}e.scene.add(g);const S=z=>c.get(z)??null,x=z=>S(y(z)),s=new Map(o.floors.map(z=>{var O;return[z.n,{floor:z.n,lift:0,visible:((O=x(z.n))==null?void 0:O.visible)??!1}]}));function k(z,O){const T=s.get(z);if(!T||T.lift===O)return;T.lift=O,o.setLift(z,O);const P=x(z);P&&(P.position.y=l.get(P.name)+O,P.updateMatrixWorld(!0)),$(T)}function F(z,O){const T=s.get(z);if(!T||T.visible===O)return;T.visible=O;const P=x(z);P&&(P.visible=O),$(T)}function $(z){n.emit("floor",z),e.refreshShadows()}return{root:g,parts:c,materials:d,node:S,floor:x,partOf:f,setLift:k,setVisible:F,floorState:z=>s.get(z),floorOf:z=>m.get(z)??null}}function qn(t){const e=new Map;let n=null,o=null;function h(a,f){if(e.has(a))throw new Error(`Mode "${a}" is already defined`);e.set(a,{id:a,...f})}const i=()=>{var a;return((a=n??o)==null?void 0:a.id)??null};function u(){var f;const a=o;o=null,(f=a==null?void 0:a.exit)==null||f.call(a)}function p(){var f;const a=n;n=null,(f=a==null?void 0:a.exit)==null||f.call(a)}function g(a,f){var y,m,w;const r=e.get(a);if(!r)throw new Error(`Mode "${a}" is not defined`);if(!(r===n||r===o)){if(r.over){const b=o,E=n&&!r.over.includes(n.id)?n:null;o=r,(y=b==null?void 0:b.exit)==null||y.call(b),E&&n===E&&p()}else{const b=n,E=o&&!o.over.includes(a);n=r,E&&u(),(m=b==null?void 0:b.exit)==null||m.call(b)}(w=r.enter)==null||w.call(r,f),t.emit("mode",i())}}function c(a=(f=>(f=o??n)==null?void 0:f.id)()){!a||(o==null?void 0:o.id)!==a&&(n==null?void 0:n.id)!==a||((o==null?void 0:o.id)===a?u():p(),t.emit("mode",i()))}const d=a=>(n==null?void 0:n.id)===a||(o==null?void 0:o.id)===a;return{define:h,enter:g,exit:c,toggle:(a,f)=>d(a)?c(a):g(a,f),isOn:d,get current(){return i()},get tool(){return(o==null?void 0:o.id)??null},get spec(){return o??n}}}function Vn({stage:t,model:e,units:n}){const o=new qo,h=new Zt,i=[];function u(g){for(let c=g;c;c=c.parent)if(!c.visible)return!1;return!0}function p(g,c,d=e.root){const l=t.canvas.getBoundingClientRect();h.set((g-l.left)/l.width*2-1,1-(c-l.top)/l.height*2),o.setFromCamera(h,t.camera),o.near=t.camera.near,i.length=0,o.intersectObject(d,!0,i);for(const{point:a,distance:f,object:r,face:y}of i){if(r.userData.noPick||!u(r))continue;const m=e.partOf(r),w=n.at(a),b=e.floorOf(m)??w.floor;return{point:a,normal:y?y.normal.clone().transformDirection(r.matrixWorld):new ut(0,1,0),distance:f,object:r,node:m,floor:b,unitId:b===null?null:n.unitAt(a.x,a.z,b)}}return null}return p}const Nn={number:{parse:Number,format:String,valid:Number.isFinite},boolean:{parse:t=>t==="1",format:t=>t?"1":"0"},string:{parse:String,format:String},object:{parse:JSON.parse,format:JSON.stringify}};function Hn(t,e=location.search){const n=new Map,o=new Map,h=new URLSearchParams(e),i=new Map;let u=!1,p;function g(m,w={}){if(n.has(m))throw new Error(`State key "${m}" is already defined`);const{initial:b=null,url:E=m,always:A=!1}=w,S=Nn[b===null?"string":typeof b],x={initial:b,url:E,always:A,valid:S.valid,parse:w.parse??S.parse,format:w.format??S.format};return n.set(m,x),o.set(m,i.has(m)?i.get(m):c(x,h)),i.delete(m),t.emit("state:"+m,o.get(m)),o.get(m)}function c({url:m,parse:w,valid:b,initial:E},A){if(!m||!A.has(m))return E;try{const S=w(A.get(m));return S===void 0||b&&!b(S)?E:S}catch{return E}}function d(m){return o.get(m)}function l(m,w){if(!n.has(m)){i.set(m,w),u&&console.warn(`State key "${m}" is not defined`);return}const b=o.get(m);Object.is(b,w)||(o.set(m,w),t.emit("state:"+m,w),t.emit("state",{key:m,value:w,old:b}),clearTimeout(p),p=setTimeout(()=>history.replaceState(history.state,"",f()),400))}function a(m,w,{now:b=!0}={}){return b&&n.has(m)&&w(o.get(m)),t.on("state:"+m,()=>w(o.get(m)))}function f(){const m=new URLSearchParams(location.search);for(const[b,{initial:E,url:A,always:S,format:x}]of n){if(!A)continue;const s=o.get(b);s===null||!S&&Object.is(s,E)?m.delete(A):m.set(A,x(s))}const w=m.toString().replaceAll("%2C",",").replaceAll("%3A",":");return location.origin+location.pathname+(w?"?"+w:"")+location.hash}const r=()=>Object.fromEntries(o);function y(m){for(const[w,b]of Object.entries(m))n.has(w)&&l(w,b)}return t.on("ready",()=>{u=!0;for(const m of i.keys())console.warn(`State key "${m}" is not defined`)}),{define:g,get:d,set:l,watch:a,url:f,snapshot:r,apply:y}}const Ue=Math.PI/180,Gn=["北","東北","東","東南","南","西南","西","西北"],mt=512,qe=.8;function Kn(t,e,n){let o=!1;for(let h=0,i=t.length-1;h<t.length;i=h++){const[u,p]=t[h],[g,c]=t[i];p>n!=c>n&&e<(g-u)*(n-p)/(c-p)+u&&(o=!o)}return o}function Yn(t,e,n){let o=1/0;for(let h=0,i=t.length-1;h<t.length;i=h++){const[u,p]=t[i],g=t[h][0]-u,c=t[h][1]-p,d=vt.clamp(((e-u)*g+(n-p)*c)/(g*g+c*c||1),0,1);o=Math.min(o,Math.hypot(e-u-d*g,n-p-d*c))}return o}function Xn(t){let e=0,n=0,o=0;for(let h=0,i=t.length-1;h<t.length;i=h++){const u=t[i][0]*t[h][1]-t[h][0]*t[i][1];e+=u,n+=(t[i][0]+t[h][0])*u,o+=(t[i][1]+t[h][1])*u}return[n/(3*e),o/(3*e)]}function Qn(t){const e=[...t.floors].sort((M,_)=>M.y-_.y),n=t.units,o=t.slab??.35,h=new Map(e.map((M,_)=>[M.n,_])),i=new Map(n.map((M,_)=>[M.id,_])),u=n.map(M=>Xn(M.polygon)),p=new Float32Array(e.length),g=new Float32Array(e.length*4),c=new Float32Array(e.length),d=[];e.forEach((M,_)=>{const L=(M.units??[]).filter(G=>i.has(G)).join();c[_]=L?d.includes(L)?d.indexOf(L):d.push(L)-1:-1;const W=(M.twist??0)*Ue;g.set([M.y-o,M.y+M.h-o,Math.cos(W),Math.sin(W)],_*4)});const l=new we(0,0,1,1),a=f();function f(){const M=n.flatMap(V=>V.polygon.map(Y=>Y[0])),_=n.flatMap(V=>V.polygon.map(Y=>Y[1])),L=qe+.5,[W,G]=M.length?[Math.min(...M)-L,Math.max(...M)+L]:[0,1],[K,J]=_.length?[Math.min(..._)-L,Math.max(..._)+L]:[0,1];l.set(W,K,1/(G-W),1/(J-K));const it=Math.max(1,d.length),j=new Uint8Array(mt*mt*it);d.forEach((V,Y)=>{const Z=V.split(",").map(X=>i.get(X));for(let X=0;X<mt;X++){const st=K+(X+.5)/mt*(J-K);for(let tt=0;tt<mt;tt++){const et=W+(tt+.5)/mt*(G-W);let rt=Z.find(ot=>Kn(n[ot].polygon,et,st));if(rt===void 0){let ot=qe;for(const At of Z){const gt=Yn(n[At].polygon,et,st);gt<ot&&([ot,rt]=[gt,At])}}j[(Y*mt+X)*mt+tt]=rt===void 0?0:rt+1}}});const q=new Vo(j,mt,mt,it);return q.format=xe,q.unpackAlignment=1,q.needsUpdate=!0,q}const r=M=>e[h.get(M)],y=M=>n[i.get(M)],m=(M,_)=>{var L,W;return!!((W=(L=r(_))==null?void 0:L.units)!=null&&W.includes(M))&&i.has(M)};function w(M){for(let _=e.length-1;_>=0;_--)if(M>=g[_*4])return M<g[_*4+1]?e[_].n:null;return null}function b(M,_,L){const W=h.get(L);if(W===void 0||c[W]<0)return null;const G=g[W*4+2],K=g[W*4+3],J=(M*G-_*K-l.x)*l.z,it=(M*K+_*G-l.y)*l.w;if(J<0||J>=1||it<0||it>=1)return null;const j=c[W]*mt+Math.floor(it*mt),q=a.image.data[j*mt+Math.floor(J*mt)];return q?n[q-1].id:null}function E(M){const _=w(M.y);return{floor:_,unitId:_===null?null:b(M.x,M.z,_)}}function A([M,_],L,W=0,G=new ut){const K=h.get(L),J=g[K*4+2],it=g[K*4+3];return G.set(M*J+_*it,e[K].y+p[K]+W,-M*it+_*J)}const S=(M,_,L=0)=>y(M).polygon.map(W=>A(W,_,L));function x(M,_){return A(u[i.get(M)],_,(r(_).h-o)/2)}function s(M,_){const L=A(u[i.get(M)],_);return L.y=0,L.normalize()}function k(M,_){const{x:L,z:W}=s(M,_);return(Math.atan2(L,-W)/Ue+360)%360}const F=(M,_)=>Gn[Math.round(k(M,_)/45)%8];function $(M,_){const L=h.get(M),{y:W,h:G}=e[L];p[L]=_,g[L*4]=W+_-o,g[L*4+1]=W+_+G-o}function B(M){const _=r(M);return _!=null&&_.label?_.label:(_==null?void 0:_.kind)==="roof"?"RF":M<0?"B"+-M:M+"F"}const z={towerFloors:{value:g},towerPlans:{value:c},towerMask:{value:a},towerFrame:{value:l}},O=e.length,T=`
        varying vec3 vTower;
        uniform vec4 towerFloors[${O}];
        uniform float towerPlans[${O}];
        uniform mediump sampler2DArray towerMask;
        uniform vec4 towerFrame;

        int towerFloorAt(float y) {
            int low = 0, high = ${O-1};
            for (int i = 0; i < ${Math.ceil(Math.log2(Math.max(2,O)))}; i++) {
                int middle = (low + high + 1) / 2;
                if (y >= towerFloors[middle].x) low = middle;
                else high = middle - 1;
            }
            return y >= towerFloors[low].x && y < towerFloors[low].y ? low : -1;
        }
        int towerUnitAt(int row, vec2 plan) {
            if (towerPlans[row] < 0.) return -1;
            vec2 uv = (plan - towerFrame.xy) * towerFrame.zw;
            if (uv != clamp(uv, 0., 1.)) return -1;
            return int(textureLod(towerMask, vec3(uv, towerPlans[row]), 0.).r * 255. + .5) - 1;
        }
        `,P=`
        int towerFloor = towerFloorAt(vTower.y); // row in units.floors, -1 between floors
        int towerUnit = -1; // index in units.list, -1 for none
        vec2 towerPlan = vTower.xz; // metres in the unrotated floor frame
        if (towerFloor >= 0) {
            vec4 row = towerFloors[towerFloor];
            towerPlan = vec2(vTower.x * row.z - vTower.z * row.w, vTower.x * row.w + vTower.z * row.z);
            towerUnit = towerUnitAt(towerFloor, towerPlan);
        }`;function R(M){Object.assign(M.uniforms,z),M.vertexShader=`varying vec3 vTower;
`+M.vertexShader.replace("#include <project_vertex>",`#include <project_vertex>
                vec4 towerPoint = vec4(transformed, 1.);
                #ifdef USE_INSTANCING
                    towerPoint = instanceMatrix * towerPoint;
                #endif
                vTower = (modelMatrix * towerPoint).xyz;`),M.fragmentShader=T+M.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
${P}
// tower diffuse`).replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
// tower emissive`)}function U(M,_,{declare:L="",diffuse:W="",emissive:G="",uniforms:K={}}){Ut(M,"tower",R),Ut(M,"tower "+_,J=>{Object.assign(J.uniforms,K),J.fragmentShader=L+J.fragmentShader.replace("// tower diffuse",`${W}
// tower diffuse`).replace("// tower emissive",`${G}
// tower emissive`)})}return{list:n,floors:e,slab:o,floor:r,unit:y,has:m,at:E,floorAt:w,unitAt:b,toWorld:A,outline:S,center:x,outward:s,bearing:k,facing:F,setLift:$,floorLabel:B,patchMaterial:U,indexOfFloor:h,indexOfUnit:i}}const{clamp:Ct,degToRad:pt,lerp:Ve,radToDeg:ie,smoothstep:Jn}=vt,Ne=matchMedia("(prefers-reduced-motion: reduce)"),Yt=["x","y","z","az","el","dist","fov"],Tt=(t,e)=>Number(t.toFixed(e));function Zn({stage:t,state:e,bus:n,meta:o,units:h}){const{camera:i,size:u,draw:p,animate:g}=t,{bounds:c,ground:d=0}=o,l={x:0,y:0,z:0,az:0,el:0,dist:100,fov:32},a={...l},f=new ut,r=new ut,y={},m={left:0,right:0,top:0,bottom:0},w={...m};let b=!0,E=null,A=null,S=12,x=null,s=!1,k=!1,F=null,$=!1;function B(){Object.assign(y,{minDist:4,maxDist:c.height*6,minEl:-40,maxEl:89,minY:d+1.3,low:d,high:c.height+10,radius:c.radius*2})}B();function z(v,D=a){var I,H,N,ct;const C={...D};if(v.target&&([C.x,C.y,C.z]=((H=(I=v.target).toArray)==null?void 0:H.call(I))??v.target),v.position){const[lt,St,xt]=((ct=(N=v.position).toArray)==null?void 0:ct.call(N))??v.position,wt=lt-C.x,Ot=St-C.y,bt=xt-C.z;C.dist=Math.max(.01,Math.hypot(wt,Ot,bt)),C.el=ie(Math.asin(Ot/C.dist)),Math.hypot(wt,bt)>.001&&(C.az=ie(Math.atan2(wt,-bt)))}for(const lt of["az","el","dist","fov"])v[lt]!==void 0&&(C[lt]=v[lt]);return C}function O(v){const D=pt(v.el),C=pt(v.az),I=v.dist*Math.cos(D);return{position:[Tt(v.x+I*Math.sin(C),2),Tt(v.y+v.dist*Math.sin(D),2),Tt(v.z-I*Math.cos(C),2)],target:[Tt(v.x,2),Tt(v.y,2),Tt(v.z,2)],fov:Tt(v.fov,1)}}const T=()=>O(l),P=v=>Yt.map(D=>Tt(v[D],D==="fov"?1:2));function R(){const v=(A==null?void 0:A.to)??a;return{pose:O(v),cam:s?P(v):e.get("cam")}}function U(v){v.el=Ct(v.el,y.minEl,y.maxEl),v.dist=Ct(v.dist,y.minDist,y.maxDist),v.y=Ct(v.y,y.low,y.high);const D=Math.hypot(v.x,v.z);D>y.radius&&(v.x*=y.radius/D,v.z*=y.radius/D)}function M(v){const{width:D,height:C}=u,I={width:Math.max(D*.3,D-v.left-v.right),height:Math.max(C*.3,C-v.top-v.bottom)};return I.fit=Math.max(C/I.height,.74*C/I.width,1),I}const _=(v,D)=>ie(Math.asin(Ct((y.minY-v.y)/D,-1,1))),L=v=>v*Jn(Math.abs(ie(v)),10,22);function W(v,D,C,{height:I},H=v.length){const N=pt(Math.max(D.el,_(D,C))),ct=pt(D.az),lt=L(N),[St,xt,wt,Ot]=[Math.sin(ct),Math.cos(ct),Math.sin(lt),Math.cos(lt)],bt=[D.x+C*St*Math.cos(N),D.y+C*Math.sin(N),D.z-C*xt*Math.cos(N)],$t=I/2/Math.tan(pt(D.fov/2)),te=-Math.tan(N-lt)*$t,yt={left:1/0,right:-1/0,low:1/0,high:-1/0};return v.forEach(({x:Bt,y:qt,z:ee},fe)=>{const[Vt,ze,Se]=[Bt-bt[0],qt-bt[1],ee-bt[2]],_e=-St*Vt+xt*Se,Ae=Math.max(.5,_e*Ot-ze*wt),Oe=(_e*wt+ze*Ot)/Ae*$t-te;if(yt.low=Math.min(yt.low,Oe),yt.high=Math.max(yt.high,Oe),fe>=H)return;const Le=(-xt*Vt-St*Se)/Ae*$t;yt.left=Math.min(yt.left,Le),yt.right=Math.max(yt.right,Le)}),yt}const G=({x:v,y:D,z:C,az:I,el:H,dist:N,fov:ct})=>({target:[v,D,C],az:I,el:H,dist:N,fov:ct});function K(v,D,{snug:C=.9,steady:I=!1,wide:H}={}){const N=z(D),ct=M(w),{height:lt}=u,St=lt/2/Math.tan(pt(N.fov/2));for(let xt=0;xt<12;xt++){const wt=N.dist*ct.fit,{left:Ot,right:bt,low:$t,high:te}=W(v,N,wt,u,H),[yt,Bt]=[pt(N.el),pt(N.az)],qt=($t+te)/2*wt/St,ee=(Ot+bt)/2*wt/St;if(I)N.y+=qt/Math.cos(yt);else{const Vt=qt*Math.sin(L(yt));N.x+=-Math.cos(Bt)*ee-Math.sin(Bt)*Vt,N.y+=qt*Math.cos(L(yt)),N.z+=-Math.sin(Bt)*ee+Math.cos(Bt)*Vt}const fe=I?2*Math.max(-Ot,bt):bt-Ot;N.dist*=Math.max((te-$t)/ct.height,fe/ct.width)/C}return G(N)}const J={width:1920,height:1080},it=h.floors.filter(({units:v},D)=>(v==null?void 0:v.length)&&D%3===0).flatMap(({n:v,units:D})=>D.flatMap(C=>h.outline(C,v))),j=h.floors.findLast(({units:v})=>v==null?void 0:v.length);j&&it.push(...j.units.flatMap(v=>h.outline(v,j.n,c.height-j.y)));const q=(o.siteOutline??[]).map(([v,D])=>({x:v,y:d,z:D}));function V(v,D=0){const C=z(v);if(!it.length||Math.hypot(C.x,C.z)>5||Math.abs(C.y-c.height/2)>12)return G(C);const{left:I,right:H,low:N,high:ct}=W(it,C,C.dist,J);if(Math.max(-I,H)>J.width/2||Math.max(-N,ct)>J.height/2)return G(C);const lt=K([...it,...q],G(C),{snug:.94,steady:!0,wide:it.length});return lt.dist<C.dist*D?{...G(C),dist:C.dist*D}:lt}function Y(){if(!b)return;const{width:v,height:D}=u,C=l.dist*M(m).fit;f.set(l.x,l.y,l.z);const I=pt(Math.max(l.el,_(l,C))),H=pt(l.az);i.position.set(Math.sin(H)*Math.cos(I),Math.sin(I),-Math.cos(H)*Math.cos(I)),i.position.multiplyScalar(C).add(f);const N=L(I);r.set(-Math.sin(H)*Math.cos(N),-Math.sin(N),Math.cos(H)*Math.cos(N)),i.lookAt(r.add(i.position)),i.fov=x??l.fov;const ct=Math.tan(I-N)/Math.tan(pt(i.fov/2))*(D/2);i.near=Ct((C-c.radius)*.05,.1,2),i.setViewOffset(v,D,(m.right-m.left)/2,(m.bottom-m.top)/2+ct,v,D)}function Z(v){const{resolve:D}=A;A=null,D(v)}function X(v){let D=!1;if(A){A.t=Math.min(1,A.t+v/A.duration);const I=A.t,H=I*I*I*(I*(6*I-15)+10);for(const N of Yt)l[N]=Ve(A.from[N],A.to[N],H);l.dist=Math.exp(Ve(Math.log(A.from.dist),Math.log(A.to.dist),H)),l.dist*=1+A.swing*Math.sin(Math.PI*H),Object.assign(a,l),I===1?(Object.assign(l,A.to),Object.assign(a,A.to),Z(!0)):D=!0}else{const I=1-Math.exp(-v*S);for(const H of Yt){const N=a[H]-l[H];Math.abs(N)>.001?(l[H]+=N*I,D=!0):l[H]=a[H]}}const C=1-Math.exp(-v*10);for(const I in m){const H=w[I]-m[I];Math.abs(H)>.5?(m[I]+=H*C,D=!0):m[I]=w[I]}return Y(),n.emit("camera"),D?!0:(E=null,s&&tt(),!1)}function st(){E||(E=g(X))}function tt(){s=!1,k=!0,e.set("cam",P(a)),k=!1}function et(v,{duration:D,keep:C=!0}={}){A&&Z(!1),F=null;const I=!v.position&&e.get("tour")?z(V(v,.75)):z(v),H={...l};I.az=H.az+((I.az-H.az)%360+540)%360-180;const N=Math.abs(I.az-H.az),ct=Math.hypot(I.x-H.x,I.y-H.y,I.z-H.z),lt=Math.abs(Math.log(I.dist/H.dist)),St=Ct(700+N*7+ct*6+lt*260,900,2600),xt=D??St;return s=C,xt<=0||Ne.matches||!b?(Object.assign(l,I),Object.assign(a,I),st(),Promise.resolve(!0)):new Promise(wt=>{A={from:H,to:I,t:0,duration:xt/1e3,swing:N>60?(N-60)/600:0,resolve:wt},st()})}const rt=o.views,ot=v=>rt.find(D=>D.id===v);function At(v,D){e.set("cam",null);const C=et(V(ot(v)),{...D,keep:!1});return F=v,C}let gt=Promise.resolve(!0);function ao(v,D){return ot(v)?e.get("view")===v?At(v,D):(e.set("view",v),gt):Promise.resolve(!1)}function le(v){A&&Z(!1),F=null,S=v,s=!0,st()}function io(v,D,C=26){a.az+=v,a.el+=D,le(C),U(a)}function so(v,D=12){a.dist*=v,le(D),U(a)}function ro(v,D,C=26){const I=2*a.dist*Math.tan(pt((x??l.fov)/2))/u.height,H=pt(l.az),N=pt(l.el),ct=-v*I,lt=D*I;a.x+=-Math.cos(H)*ct-Math.sin(H)*Math.sin(N)*lt,a.y+=Math.cos(N)*lt,a.z+=-Math.sin(H)*ct+Math.cos(H)*Math.sin(N)*lt,le(C),U(a)}const co=v=>et({target:v,dist:Ct(a.dist*.45,14,a.dist)});function lo(){A&&Z(!1),b=!1,i.clearViewOffset(),i.aspect=u.width/u.height,i.updateProjectionMatrix(),n.emit("orbit",!1)}function fo({fly:v=!1}={}){if(b)return Promise.resolve(!0);b=!0,n.emit("orbit",!0);const D={...a};if(!v)return Object.assign(l,D),st(),Promise.resolve(!0);i.getWorldDirection(r);const C=Math.max(4,Math.hypot(i.position.x,i.position.z)),I=z({position:i.position,target:r.multiplyScalar(C).add(i.position),fov:i.fov},l);return Object.assign(l,I),et(D,{keep:!1})}function uo(v){if(Object.assign(w,v),F){const{target:[,D],dist:C}=V(ot(F));Object.assign((A==null?void 0:A.to)??a,{y:D,dist:C})}$||(Object.assign(l,a),Object.assign(m,w),$=!0),st()}function ho(v){x=v,Y(),p()}e.define("view",{initial:rt[0].id,parse:v=>ot(v)?v:void 0}),e.define("cam",{format:v=>v.join(","),parse(v){const D=v.split(",").map(Number);return D.length===Yt.length&&D.every(Number.isFinite)?D:void 0}});const ke=v=>Object.fromEntries(Yt.map((D,C)=>[D,v[C]])),mo=({x:v,y:D,z:C,...I})=>({target:[v,D,C],...I});return Object.assign(a,z(ot(e.get("view")))),e.get("cam")?Object.assign(a,ke(e.get("cam"))):F=e.get("view"),Object.assign(l,a),e.watch("view",v=>{gt=At(v)},{now:!1}),e.watch("cam",v=>{v&&!k&&et(mo(ke(v)),{keep:!1})},{now:!1}),n.on("resize",()=>{Y(),p()}),Ne.addEventListener("change",st),Y(),{presets:rt,limits:y,resetLimits:B,pose:T,heading:R,frame:K,flyTo:et,go:ao,rotate:io,zoom:so,pan:ro,focus:co,release:lo,resume:fo,setInset:uo,setLens:ho,get active(){return b},get flying(){return!!A},get lens(){return x},get room(){return M(w)},get azimuth(){return(l.az%360+360)%360},get elevation(){return l.el},get distance(){return l.dist}}}async function ta({host:t,progress:e,features:n}){var _;const o=Xo(),h={model:.66,city:.1,scene:.12,plants:.12},i={model:0,city:0,scene:0,plants:0};function u(L,W){i[L]=Math.min(1,Math.max(i[L],W));let G=0;for(const K in h)G+=h[K]*i[K];e(G)}const p=new Promise(L=>o.on("seasons:ready",L)),g=await De("meta.json"),c=Hn(o),d=fn(t,o),l=Qn(g),a=Rn(l,d),f=en(d.scene),r=jn({stage:d,sky:f,lamp:a,state:c,bus:o,meta:g}),y=Zn({stage:d,state:c,bus:o,meta:g,units:l}),m=qn(o),w=Un({meta:g,stage:d,bus:o,units:l,lamp:a,light:r,sky:f,progress:L=>u("model",L)}),[b,E]=await Promise.all([w,_n({stage:d,sky:f,bus:o,units:l,meta:g,ready:w})]);u("model",1),u("city",1),En(b,{units:l,bus:o,moment:f.moment}),Ln(b.root);for(const[L,W]of[["City",4],["Terrain",3],["Ground cover",2]]){const G=(_=E.group)==null?void 0:_.getObjectByName(L);G&&Fn(G,W)}const A=Vn({stage:d,model:b,units:l}),S=Tn({stage:d,view:y,modes:m,bus:o,pick:A}),x=Yo({stage:d,view:y,modes:m,bus:o,input:S,credit:E.attribution,host:document.body}),{draw:s,animate:k,refreshShadows:F,capture:$,renderer:B,scene:z,camera:O,canvas:T}=d;let P=!1;function R(L,W){return L==="ready"&&P&&queueMicrotask(W),o.on(L,W)}const U={meta:g,units:l,model:b,context:E,sky:f,light:r,lamp:a,view:y,modes:m,state:c,ui:x,stage:d,renderer:B,scene:z,camera:O,canvas:T,draw:s,animate:k,refreshShadows:F,capture:$,pick:A,on:R,emit:o.emit,shortcut:S.shortcut,asset:to,loadJson:De,color:ft,rgba:tn,token:oo,extendMaterial:Ut,restoreMaterial:Qo};for(const{id:L,install:W}of await n)try{W(U)}catch(G){console.error(`Feature "${L}" failed`,G)}const M=()=>x.markView({view:c.get("view"),cam:c.get("cam")});return c.watch("view",M),c.watch("cam",M),x.layout(),await d.start(),P=!0,o.emit("ready"),u("scene",1),U.complete=Promise.race([p,new Promise(L=>setTimeout(L,8e3))]).then(()=>(u("plants",1),d.settled())),o.on("restore",()=>o.emit("light",r.current)),U}const He=["compass","solar","seasons","weather","status","units","outlook","interior","sunhours","amenities","floors","structure","routes","parking","measure","tour","free","photo","share","ar","remote"],ea=Object.assign({"./amenities.js":()=>nt(()=>import("./amenities-D9haMLro.js"),__vite__mapDeps([0,1,2,3,4,5])),"./ar.js":()=>nt(()=>import("./ar-Dh2Syhl6.js"),__vite__mapDeps([6,1,7,8,9,10,11,12,13,14])),"./compass.js":()=>nt(()=>import("./compass-CmnzDST2.js"),__vite__mapDeps([15,16])),"./floors.js":()=>nt(()=>import("./floors-DAH_A9Cq.js"),__vite__mapDeps([17,1,18,4,19,20,21])),"./free.js":()=>nt(()=>import("./free-DkvLDf5J.js"),__vite__mapDeps([22,4,1,23])),"./interior.js":()=>nt(()=>import("./interior-BVCq1r9h.js"),__vite__mapDeps([24,9,2,25,4])),"./measure.js":()=>nt(()=>import("./measure-CQyBAAxK.js"),__vite__mapDeps([26,4,1,20,27])),"./outlook.js":()=>nt(()=>import("./outlook-D9fgfmAF.js"),__vite__mapDeps([28,4,1,2,25,29,30])),"./parking.js":()=>nt(()=>import("./parking-f1wXHPJ7.js"),__vite__mapDeps([31,4,1,32,33])),"./photo.js":()=>nt(()=>import("./photo-B4tfBA_g.js"),__vite__mapDeps([34,1,35])),"./remote.js":()=>nt(()=>import("./remote-BqPmTa6-.js"),__vite__mapDeps([36,10,9,11,1,7,8,37,32,38,39,40])),"./routes.js":()=>nt(()=>import("./routes-DxP2lQ0B.js"),__vite__mapDeps([41,4,1,2,3,42])),"./seasons.js":()=>nt(()=>import("./seasons-Cimk6ISF.js"),__vite__mapDeps([43,1,4,9,44,10,11,45])),"./share.js":()=>nt(()=>import("./share-D3pPWuBO.js"),__vite__mapDeps([46,8,9,1,47,48])),"./solar.js":()=>nt(()=>import("./solar-BMXars91.js"),__vite__mapDeps([49,1,50])),"./status.js":()=>nt(()=>import("./status-BKapmjFV.js"),__vite__mapDeps([51,1,47,38,4,52,53])),"./structure.js":()=>nt(()=>import("./structure-B2Jur6-R.js"),__vite__mapDeps([54,4,1,18,19,20,55])),"./sunhours.js":()=>nt(()=>import("./sunhours-BiUh18s2.js"),__vite__mapDeps([56,1,4,57])),"./tour.js":()=>nt(()=>import("./tour-CPvMx9sO.js"),__vite__mapDeps([58,10,9,11,1,59])),"./units.js":()=>nt(()=>import("./units-Bba3jfu3.js"),__vite__mapDeps([60,4,1,38,52,47,61])),"./weather.js":()=>nt(()=>import("./weather-DwH8U6uQ.js"),__vite__mapDeps([62,4,1,63]))}),oa=Object.assign({"./interior/session.js":()=>nt(()=>import("./session-BnAuiyF4.js"),__vite__mapDeps([64,4,29,25,37,1,65]))}),na=()=>Promise.allSettled(Object.values(oa).map(t=>t()));async function aa(){return(await Promise.allSettled(He.map(e=>ea[`./${e}.js`]()))).flatMap(({value:e,reason:n},o)=>e?e.default:(console.error(`Feature "${He[o]}" could not be loaded`,n),[]))}async function ia(){const t=await ta({host:document.querySelector("#stage"),progress:Ht.progress,features:aa()});let e=0;return t.on("lost",()=>{Ht.busy("正在恢復畫面"),e=setTimeout(()=>Ht.fail("畫面中斷"),12e3)}),t.on("restored",()=>{clearTimeout(e),Ht.done()}),t.complete.then(()=>{Ht.done(),Ho.kiosk&&(t.stocked=Promise.all([No(),na()]))}),t}const ua=Object.freeze(Object.defineProperty({__proto__:null,start:ia},Symbol.toStringTag,{value:"Module"}));export{zt as a,Dt as b,at as h,Pt as t,ua as v};
