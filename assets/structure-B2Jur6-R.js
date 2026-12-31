import{aq as Be,ar as Z,d as je,F as We,af as te,P as re,Q as $e,u as Oe,x as Ce,v as Ve,w as Ee,y as fe,m as he,i as ke,O as Re,ab as Xe,B as He}from"./meshopt_decoder.module-BUgYG1Hu.js";import{b as Me,h as de,c as Le}from"./dom-CAa_sm8Y.js";import{a as Qe,r as Ae}from"./tags-DK2M2JyY.js";import{s as De,w as Ue}from"./window-DNg1O2QP.js";const ze=`
    uniform vec3 quakeAbove, quakeBelow;
    uniform vec2 quakeSplit; // heights between which the bearings slide
    uniform float floorOf; // nothing is drawn lower than this
    varying vec3 vNormalW, vWorld;
    vec4 place(vec4 world) {
        world.y = max(world.y, floorOf);
        vWorld = world.xyz;
        world.xyz += mix(quakeBelow, quakeAbove, smoothstep(quakeSplit.x, quakeSplit.y, world.y));
        return world;
    }`,Je=`
    ${ze}
    void main() {
        mat4 model = modelMatrix;
        #ifdef USE_INSTANCING
            model = model * instanceMatrix;
        #endif
        vNormalW = mat3(model) * normal;
        gl_Position = projectionMatrix * viewMatrix * place(model * vec4(position, 1.));
    }`,Ke=`
    uniform vec3 color;
    uniform float alpha, shade, fadeFrom, fadeTo, dimBelow;
    varying vec3 vNormalW, vWorld;
    void main() {
        vec3 n = normalize(vNormalW);
        vec3 eye = normalize(cameraPosition - vWorld);
        // A soft key light from the upper left of the viewer gives the pieces their form.
        vec3 side = normalize(cross(vec3(0., 1., 0.), eye));
        float light = .5 + .5 * dot(n, normalize(eye - .7 * side + vec3(0., .9, 0.)));
        float fade = smoothstep(fadeTo, fadeFrom, vWorld.y);
        gl_FragColor = vec4(color * mix(1., light, shade), alpha * fade * (vWorld.y < dimBelow ? .34 : 1.));
        #include <colorspace_fragment>
    }`;function Ze(a){return{quakeAbove:{value:new Z},quakeBelow:{value:new Z},quakeSplit:{value:new Be(...a)}}}function ee(a,{color:p,alpha:v=1,shade:c=0,floor:u=-1e4,fade:o=[-1e4,-2e4],dim:A=-1e4,...h}){return new te({uniforms:{...a,color:{value:p},alpha:{value:v},shade:{value:c},floorOf:{value:u},fadeFrom:{value:o[0]},fadeTo:{value:o[1]},dimBelow:{value:A}},vertexShader:Je,fragmentShader:Ke,transparent:!0,...h})}function et(a,p,v,{color:c,order:u}){var E;const o=ee(p,{color:c,alpha:.14,depthWrite:!1,side:he}),A=ee(p,{color:c,side:he});A.colorWrite=!1;const h=new $e({visible:!1}),V=new Oe,b=[],S=new Map;for(const _ of v)(E=a.model.node(_))==null||E.traverse(i=>{i.isMesh&&(b.push({mesh:i,material:null}),!/^trim$|balustrade|frame/i.test(i.material.name)&&(S.has(i.geometry)||S.set(i.geometry,[]),S.get(i.geometry).push(i)))});for(const[_,i]of S)for(const[q,G]of[[A,0],[o,1]]){const f=new Ce(_,q,i.length);i.forEach((y,F)=>f.setMatrixAt(F,y.matrixWorld)),f.frustumCulled=!1,f.renderOrder=u+G,V.add(f)}function z(_){for(const i of b)_&&i.mesh.material!==h&&(i.material=i.mesh.material),i.material&&(i.mesh.material=_?h:i.material)}return{group:V,film:o,wear:z}}function qe(a,p,{color:v,order:c}){const u=new Ve;u.setAttribute("position",new We([0,-1,0,1,-1,0,1,1,0,0,1,0],3)),u.setIndex([0,1,2,0,2,3]);const o=new Ee(new Float32Array(p.flat()),8);u.setAttribute("from",new fe(o,3,0)),u.setAttribute("to",new fe(o,3,3)),u.setAttribute("outward",new fe(o,2,6)),u.instanceCount=p.length;const A=new te({uniforms:{...a,color:{value:v},alpha:{value:1},floorOf:{value:-1e4},screen:{value:new Be(1,1)},unit:{value:1}},vertexShader:`
            attribute vec3 from, to;
            attribute vec2 outward;
            uniform vec2 screen;
            uniform float unit;
            varying float vAlpha;
            ${ze}
            void main() {
                vec4 a = place(vec4(from, 1.));
                vec4 b = place(vec4(to, 1.));
                float front = smoothstep(-.06, .06, dot(outward, normalize(cameraPosition.xz - mix(a.xz, b.xz, .5))));
                vAlpha = mix(.25, .9, front);
                a = projectionMatrix * viewMatrix * a;
                b = projectionMatrix * viewMatrix * b;
                vec2 way = normalize((b.xy / b.w - a.xy / a.w) * screen + vec2(1e-5, 0.));
                vec4 at = mix(a, b, position.x);
                float width = mix(1., 2., front) * unit;
                // Half a pixel longer at both ends closes the joints.
                vec2 off = vec2(-way.y, way.x) * position.y * width + way * (position.x * 2. - 1.) * .5;
                at.xy += off / screen * at.w;
                gl_Position = at;
            }`,fragmentShader:`
            uniform vec3 color;
            uniform float alpha;
            varying float vAlpha;
            void main() {
                gl_FragColor = vec4(color, alpha * vAlpha);
                #include <colorspace_fragment>
            }`,transparent:!0,depthWrite:!1}),h=new re(u,A);return h.frustumCulled=!1,h.renderOrder=c,h}function tt({color:a,order:p}){const v=new je().setAttribute("position",new We([-1,-1,0,3,-1,0,-1,3,0],3)),c=new te({uniforms:{color:{value:a},alpha:{value:0}},vertexShader:"varying float vY; void main() { vY = position.y * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }",fragmentShader:`
            uniform vec3 color;
            uniform float alpha;
            varying float vY;
            void main() {
                gl_FragColor = vec4(color, alpha * mix(1., .9, smoothstep(.2, 1., vY)));
                #include <colorspace_fragment>
            }`,transparent:!0,depthTest:!1,depthWrite:!1}),u=new re(v,c);return u.frustumCulled=!1,u.renderOrder=p,u}const{cos:me,max:rt,PI:Fe,sin:j}=Math,$=2*Fe,Se=32,ot=31.55,K=[{id:"outrigger",node:"Structure_Outrigger",title:"屋頂外伸桁架",fact:"連結核心筒與巨柱"},{id:"core",node:"Structure_Core",title:"鋼構核心筒",fact:"半徑 10.3 m・不旋轉"},{id:"mega",node:"Structure_MegaColumns",title:"巨柱 2 支",fact:"每層轉 4.5°・距核心 31.55 m"},{id:"truss",node:"Structure_Vierendeel",title:"空腹桁架",fact:"兩層一組・單數層無邊柱"},{id:"force",title:"設計地震力 0.40 g",fact:"彈性設計"},{id:"isolators",node:"Structure_Isolators",title:"隔震器 48 組",fact:"最大直徑 2.845 m"},{id:"piles",title:"基樁 68 支",fact:"直徑 2.5 m・深約 50 m"}],_e=4.8,T={veil:-20,ground:-18,structure:-16,piles:-15,lines:-14,ghost:-12},ct={id:"structure",install(a){const{camera:p,model:v,modes:c,scene:u,state:o,ui:A,units:h,view:V}=a,{bounds:b,ground:S=0}=a.meta,z=De(a),E=h.floors.filter(e=>{var t;return(t=e.units)==null?void 0:t.length}),_=h.floors.filter(({n:e})=>e<0),i=_[0].y,q=i-2.7,G=b.radius-.5;o.define("xray",{initial:!1}),o.define("quake",{initial:!1,url:!1});let f=null,y=0,F=0,oe=!1,B=null,C=0,H=0;const ae=new Z,ve=Me("隔震示意",()=>o.set("quake",!o.get("quake")),{icon:"play",pressed:"false"}),ge=de("span",{class:"xray-remark"},"位移已放大"),we=Le([["all","全部"],["core","核心筒"],["mega","巨柱"],["truss","桁架"],["isolators","隔震"]],e=>R(e==="all"?null:e),{label:"結構系統"}),L=A.bar({id:"structure",label:"透視",content:[we.el,ve,ge,Me("",()=>o.set("xray",!1),{icon:"close",title:"結束透視"})]}),pe=A.dock.add({id:"structure",group:"building",label:"透視",order:2,onclick(){o.get("xray")&&!L.isOpen?L.open():o.set("xray",!o.get("xray"))}});function Ie(){var U;const e=a.color("--scene-shell"),t=a.color("--scene-core"),r=Ze([i-1.1,i-.78]),n={...r,quakeAbove:r.quakeBelow},l=new Oe;l.name="X-ray";const d=tt({color:a.color("--scene-label"),order:T.veil}),m=et(a,r,[...v.parts.keys()].filter(w=>/^(Floor_|Basement_|Core$|Roof$|Podium$)/.test(w)),{color:e,order:T.ghost}),s=new Map(K.map(({id:w,node:Y})=>{const O=w==="piles"?{fade:[q-6,q-24],dim:0}:{floor:q,dim:w==="isolators"?i-1.46:-1e4},J=ee(Y?r:n,{color:t,alpha:.85,shade:.62,...O});return[w,{id:w,material:J,meshes:[]}]}));for(const{id:w,node:Y}of K)(U=v.node(Y))==null||U.traverse(O=>{O.isMesh&&s.get(w).meshes.push({mesh:O,material:O.material,order:O.renderOrder})});const x=new Ce(new ke(1.25,1.25,50,16,1,!0).translate(0,q-25,0),s.get("piles").material,68),W=new Re;let X=0;for(const[w,Y]of[[24,33.6],[20,27.2],[12,20.9],[12,10.3]])for(let O=0;O<w;O++){const J=(O+.5)/w*$;x.setMatrixAt(X++,W.makeTranslation(me(J)*Y,0,j(J)*Y))}x.frustumCulled=!1,x.renderOrder=T.piles;const g=at(n,{color:e,inner:G,outer:b.radius*3.4,y:S});g.renderOrder=T.ground;const k=new re(new ke(G,G,S-q,96,1,!0).translate(0,(S+q)/2,0),ee(n,{color:e,alpha:.1,side:He,depthWrite:!1}));k.renderOrder=T.ground;const P=Pe(),M=qe(r,P.building,{color:a.color("--white"),order:T.lines}),N=qe(n,P.ground,{color:e,order:T.lines});return l.add(d,g,k,x,M,N,m.group),l.visible=!1,u.add(l),{group:l,veil:d,ghost:m,bones:s,plate:g,wall:k,lines:M,banks:N,quake:r}}function Pe(){const e=[],t=[],r=new Z;function n(m,s,x,W=()=>!0){const X=s.reduce((g,[k,P],M)=>g+k*s[(M+1)%s.length][1]-s[(M+1)%s.length][0]*P,0);s.forEach(([g,k],P)=>{const[M,N]=s[(P+1)%s.length];if(!W(g,k,M,N))return;const U=Math.hypot(M-g,N-k)||1,w=Math.sign(X)/U;m.push([g,x,k,M,x,N,(N-k)*w,(g-M)*w])})}const l=(m,s=72)=>Array.from({length:s},(x,W)=>[me(W/s*$)*m,j(W/s*$)*m]),d=11.6;for(const{n:m,y:s,kind:x}of h.floors)if(!(x!=="residential"&&x!=="roof"))for(const{polygon:W}of h.list){const X=W.map(g=>(h.toWorld(g,m,0,r),[r.x,r.z]));n(e,X,s,(g,k,P,M)=>Math.hypot(g,k)>d||Math.hypot(P,M)>d)}n(e,l(11.2),b.height);for(const{y:m}of _)n(e,l(b.radius*.93),m);for(const m of[S,q])n(t,l(G,96),m);return{building:e,ground:t}}const ne=Qe(a,{side:"right",thin:!1,onpick:e=>R(e===B?null:e),style:"xray-tags"}),ye=e=>Float32Array.from(e.flat()),Q=(e,t)=>ye(Array.from({length:32},(r,n)=>[me(n/32*$)*e,t,j(n/32*$)*e])),se=(e,t,r,n)=>ye([[e,t],[-e,-t],[e,-t],[-e,t]].map(l=>h.toWorld(l,r,n).toArray())),xe=e=>E[Math.round((E.length-1)*e)].n,Te=h.floors.at(-1),Ge={outrigger:()=>se(27,6.2,Te.n,2.6),core:()=>Q(10.3,b.height*.72),mega:()=>se(ot,0,xe(.5),1.8),truss:()=>se(21,8.3,xe(.2),1.6),force:()=>Q(G,S),isolators:()=>Q(33.6,i-.9),piles:()=>Q(33.6,q-7)};function ie(){const e=["force","isolators","piles"];ne.set(o.get("xray")?K.filter(({id:t})=>!o.get("quake")||e.includes(t)).map(({id:t,title:r,fact:n})=>({id:t,content:[de("b",{},r),t===B?de("em",{},n):""],points:Ge[t]()})):[]),ne.mark(B)}function R(e){B=e,we.set(e??"all"),ie(),be()}function be(){if(!f)return;const{bones:e,ghost:t,lines:r,banks:n,plate:l,wall:d,veil:m}=f,s=y*y*(3-2*y);m.material.uniforms.alpha.value=.86*s,t.film.uniforms.alpha.value=.9+(.14-.9)*s,r.material.uniforms.alpha.value=s*(B?.35:.6),n.material.uniforms.alpha.value=s*.8,l.material.uniforms.alpha.value=s,d.material.uniforms.alpha.value=.1*s;for(const{id:x,material:W}of e.values())W.uniforms.alpha.value=!B||B===x||B==="force"?.85:.2;a.draw()}function le({width:e,height:t}){const r=a.renderer.getPixelRatio();for(const{material:n}of[f.lines,f.banks])n.uniforms.screen.value.set(e*r,t*r),n.uniforms.unit.value=r*Math.min(12,rt(4,e*.003125))/4}function D(e){if(f.group.visible!==e){f.group.visible=e,f.ghost.wear(e);for(const{material:t,meshes:r}of f.bones.values())for(const{mesh:n,material:l,order:d}of r)n.material=e?t:l,n.renderOrder=e?T.structure:d;z.want("xray",e?{hide:["Site"],show:z.inner,dig:_.map(({n:t})=>t),bare:!0}:null)}}function Ne(e){y+=Math.sign(F-y)*Math.min(Math.abs(F-y),e/.6);const t=o.get("quake")?1:0;C+=Math.sign(t-C)*Math.min(Math.abs(t-C),e/.6),C&&(H=(H+e)%_e);const r=H/_e*$;return f.quake.quakeBelow.value.copy(ae).multiplyScalar(C*(1.25*j(4*r)+.55*j(7*r+.6))),f.quake.quakeAbove.value.copy(ae).multiplyScalar(C*.09*j(r)),be(),y!==F||C||t?!0:(oe=!1,H=0,F||D(!1),!1)}function ce(){oe||(oe=!0,a.animate(Ne))}function ue(e){const t=q-(e?14:16),r=e?b.height*.3:b.height,{width:n,height:l}=a.stage.size,d=n<l;A.reserve("structure",d?{right:ne.room()}:null);const m=Ue(a,Se),s=(d?1.05:1.17)*m.dist(b.radius*(e||d?2:2.4),r-t);Object.assign(V.limits,{low:-60,minY:-90,high:b.height+10}),V.flyTo({target:[0,(r+t)/2,0],el:e?7:9,dist:s,fov:Se},{duration:I?1300:0})}let I=!1;c.define("structure",{enter(){z.finish(),(I||!o.get("cam"))&&z.remember(),f??(f=Ie()),le(a.stage.size),D(!0),F=1,(!I||Ae.matches)&&(y=1),pe.setActive(!0),L.open(),o.set("xray",!0),R(null),(I||!o.get("cam"))&&ue(!1),ce()},exit(){o.set("quake",!1),o.set("xray",!1),pe.setActive(!1),L.close(),A.reserve("structure",null),B=null,ie(),F=0;const e=c.current;e||Ae.matches?(y=C=0,D(!1)):ce(),z.goBack(e&&!["floors","measure"].includes(e)?{duration:0}:{})},tap(e,t){let r=null;for(const{id:n,node:l}of K){const d=l&&v.node(l)&&a.pick(t.clientX,t.clientY,v.node(l));d&&(!r||d.distance<r.distance)&&(r={id:n,distance:d.distance})}R(r&&r.id!==B?r.id:null)}}),z.onFinish(()=>{c.current==="structure"||!f||!y||(y=C=0,D(!1))});function Ye(e){I&&(e?c.enter("structure"):c.exit("structure"))}o.watch("xray",Ye,{now:!1}),o.watch("quake",e=>{if(ve.setAttribute("aria-pressed",String(e)),ge.hidden=!e,!!I){if(!e)return ie();o.set("xray",!0),ae.setFromMatrixColumn(p.matrixWorld,0).setY(0).normalize(),R(null),ue(!0),ce()}}),a.on("pixels",()=>{f&&le(a.stage.size)}),a.on("resize",e=>{f&&le(e),I&&c.current==="structure"&&ue(o.get("quake"))}),a.on("ready",()=>{o.get("xray")&&c.enter("structure"),I=!0})}};function at(a,{color:p,inner:v,outer:c,y:u}){const o=new te({uniforms:{...a,color:{value:p},alpha:{value:1},outer:{value:c}},vertexShader:`
            uniform vec3 quakeBelow;
            varying vec2 vAt;
            void main() {
                vAt = position.xz;
                gl_Position = projectionMatrix * viewMatrix * vec4(position + quakeBelow, 1.);
            }`,fragmentShader:`
            uniform vec3 color;
            uniform float alpha, outer;
            varying vec2 vAt;
            void main() {
                vec2 cell = vAt / 10.;
                vec2 soft = fwidth(cell);
                vec2 near = abs(fract(cell - .5) - .5) / soft;
                // Lines closer than a few pixels blend into an even tone.
                float grid = (1. - min(min(near.x, near.y), 1.)) * (1. - smoothstep(.12, .5, max(soft.x, soft.y)));
                float fade = 1. - smoothstep(.45, 1., length(vAt) / outer);
                gl_FragColor = vec4(color, alpha * fade * (.1 + .32 * grid));
                #include <colorspace_fragment>
            }`,transparent:!0,depthWrite:!1,side:he});return new re(new Xe(v,c,96,1).rotateX(-Fe/2).translate(0,u,0),o)}export{ct as default};
