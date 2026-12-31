import{ar as J,a8 as wt,N as yt,aq as Q,u as st,d as L,P as rt,af as lt,m as it,t as ct,J as ft,c as K,v as xt,I as tt,n as et,ai as pt,F as ot}from"./meshopt_decoder.module-BUgYG1Hu.js";const{degToRad:nt,lerp:Z}=yt,Y=.5,ut=(t,f)=>[t*Math.sin(nt(f)),-t*Math.cos(nt(f))];function bt(t){return t.flatMap(f=>{if(!f.arc)return[f];const[c,u,i]=f.arc,a=Math.max(1,Math.ceil(Math.abs(i-u)/4));return Array.from({length:a+1},(s,e)=>ut(c,Z(u,i,e/a)))})}function Mt({model:t,context:f}){const c=new wt,u=new J(0,-1,0),i=t.node("Site"),a=[];return(s,e)=>(c.set(c.ray.origin.set(s,1.4,e),u),a.length=0,i&&c.intersectObject(i,!0,a),a.length?a[0].point.y:f.heightAt(s,e))}function zt(t,f){if(!f)return t;const c=[t[0]],[u,i,a]=[new Q,new Q,new Q];for(let s=1;s<t.length-1;s++){u.fromArray(t[s-1]).sub(i.fromArray(t[s])),a.fromArray(t[s+1]).sub(i);const e=Math.min(f,u.length()/2,a.length()/2);u.setLength(e).add(i),a.setLength(e).add(i);for(let l=0;l<=6;l++){const n=l/6,v=1-n;c.push([v*v*u.x+2*v*n*i.x+n*n*a.x,v*v*u.y+2*v*n*i.y+n*n*a.y])}}return c.push(t.at(-1)),c}function At(t){const f=[t[0]];let c=Y;for(let u=1;u<t.length;u++){const[i,a]=t[u-1],[s,e]=t[u],l=Math.hypot(s-i,e-a);let n=c;for(;n<l;n+=Y)f.push([Z(i,s,n/l),Z(a,e,n/l)]);c=n-l}return f.push(t.at(-1)),f}function kt(t,f,c){const{units:u}=t,i=Mt(t),a=o=>{var w;const h=o==="home"?c.floor:o;return u.floor(h).y+(((w=t.model.floorState(h))==null?void 0:w.lift)??0)},s=[],e=[];let l=null;for(const o of f){const h=s.length,w=(m,F,b)=>{const U=s.at(-1);U&&Math.hypot(m-U.x,F-U.y,b-U.z)<.05||s.push({x:m,y:F,z:b,through:o.through??.3})},p=m=>At(zt(l?[l,...m]:m,o.round??0));if(o.lift){const[m,F]=o.lift.map(a),[b,U]=o.at,T=Math.ceil(Math.abs(F-m)/Y);for(let D=0;D<=T;D++)w(b,Z(m,F,D/T),U);l=o.at}else if(o.door){const m=u.outward(c.unitId,c.floor),F=a("home")+.03;for(const[b,U]of p([[m.x*o.door,m.z*o.door]]))w(b,F,U);l=[m.x*o.door,m.z*o.door]}else{const m=bt(o.points),F=p(m),[b,U]=[o.from??o.on,o.to??o.on];F.forEach(([T,D],H)=>{const B=o.on==="site"?i(T,D):Z(a(b),a(U),H/(F.length-1));w(T,B+.03,D)}),l=m.at(-1)}e.push({leg:o,start:h,end:s.length-1})}const n=s.map(({y:o})=>o);for(const{leg:o,start:h,end:w}of e)if(o.on==="site")for(let p=h+1;p<w;p++){const m=[n[p-1],n[p],n[p+1]].sort((F,b)=>F-b);s[p].y=m[1]}const v=s.length,_=new Float32Array(v*3),P=new Float32Array(v*3),A=new Float32Array(v),g=new Float32Array(v),k=new J;return s.forEach((o,h)=>{_.set([o.x,o.y,o.z],h*3),A[h]=o.through;const w=s[Math.max(0,h-1)],p=s[Math.min(v-1,h+1)];k.set(p.x-w.x,p.y-w.y,p.z-w.z).normalize(),P.set([k.x,k.y,k.z],h*3),h&&(g[h]=g[h-1]+Math.hypot(o.x-w.x,o.y-w.y,o.z-w.z))}),{points:_,tangents:P,through:A,dist:g,length:g[v-1],legs:e.map(({leg:o,start:h,end:w})=>({leg:o,start:h,end:w,length:g[w]-g[Math.max(0,h-1)]}))}}function Ft(t){const f=[...t,t[0]],c=f.length,u=new Float32Array(f.flatMap(e=>e.toArray())),i=new Float32Array(c*3),a=new Float32Array(c),s=new J;for(let e=0;e<c;e++){const l=e?f[e-1]:t.at(-1),n=e<c-1?f[e+1]:t[1];s.copy(n).sub(l).normalize().toArray(i,e*3),e&&(a[e]=a[e-1]+f[e].distanceTo(f[e-1]))}return{points:u,tangents:i,dist:a,through:new Float32Array(c).fill(.3),length:a[c-1]}}const ht=2.6,at=6,_t=32,X=()=>Math.min(12,Math.max(4,innerWidth*.003125)),gt=`
    uniform float viewHeight, least, half_;
    vec3 across, eye;
    float reach;
    void lay(vec3 at, vec3 along, float wide) {
        eye = cameraPosition - at;
        float far = length(eye);
        eye /= far;
        vec3 facing = normalize(cross(along, eye) + vec3(1e-5));
        across = abs(along.y) > .7 ? facing : normalize(vec3(-along.z, 0., along.x));
        float metres = 2. * max(.1, -(viewMatrix * vec4(at, 1.)).z) / (projectionMatrix[1][1] * viewHeight);
        reach = wide * max(half_, .5 * least * metres / max(.3, abs(dot(across, facing))));
    }
    void put(vec3 at, float lead) {
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
        vec4 nearer = projectionMatrix * viewMatrix * vec4(at + eye * (lead + .0012 * distance(cameraPosition, at)), 1.);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
    }`,Wt=`
    attribute vec3 along;
    attribute vec4 way; // metres from the start, side, opacity behind things, 1 in a lift
    varying vec4 vWay;
    ${gt}
    void main() {
        lay(position, along, 1. - .5 * way.w);
        vWay = way;
        put(position + across * way.y * reach * ${ht.toFixed(1)}, .12);
    }`,St=`
    uniform vec3 colour;
    uniform float shown, glow, flow, hidden, strength;
    varying vec4 vWay;
    void main() {
        if (vWay.x > shown) discard;
        float side = abs(vWay.y) * ${ht.toFixed(1)};
        float soft = fwidth(side);
        float line = 1. - smoothstep(1. - soft, 1. + soft, side);
        float halo = glow * (1. - vWay.w) * pow(max(0., 1. - abs(vWay.y)), 2.);
        float wave = .5 + .5 * cos((vWay.x - flow) * ${(2*Math.PI/24).toFixed(5)});
        float front = exp(-(shown - vWay.x) * .16) * step(shown, 1e5);
        vec3 light = colour * (1. + .22 * wave) + vec3(.5, .45, .4) * front;
        float alpha = max(line, halo * (.55 + .45 * wave));
        if (hidden > .5) {
            if (vWay.z < .5 && fract(vWay.x / 3.) > .56) discard;
            alpha = line * vWay.z + halo * step(.5, vWay.z) * .6;
        }
        gl_FragColor = vec4(light, alpha * strength * (1. - .35 * vWay.w));
        #include <colorspace_fragment>
    }`,Pt=`
    attribute vec4 at; // and how much of the arrow shows
    attribute vec4 along;
    varying vec2 vUv;
    varying float vThrough, vShown;
    ${gt}
    void main() {
        lay(at.xyz, along.xyz, 1.);
        vUv = position.xy;
        vThrough = along.w;
        vShown = at.w;
        put(at.xyz + (across * position.x + along.xyz * position.y) * reach, .2);
    }`,Ut=`
    uniform float hidden, strength;
    varying vec2 vUv;
    varying float vThrough, vShown;
    void main() {
        float d = abs(vUv.y + abs(vUv.x) * 1.05 - .42) - .27;
        d = max(d, abs(vUv.x) - .78);
        float soft = fwidth(d);
        float alpha = vShown * (1. - smoothstep(-soft, soft, d));
        if (alpha * strength < .01) discard;
        gl_FragColor = vec4(vec3(1.), alpha * strength * (hidden > .5 ? vThrough : 1.));
        #include <colorspace_fragment>
    }`;function Dt(t,{color:f="--scene-route",arrows:c=!0,half:u=.12,least:i=1,behind:a=0}={}){const{canvas:s,scene:e}=t,l=new st;l.name="Journey strip",l.userData.noPick=!0,l.visible=!1,e.add(l);const n={viewHeight:{value:1080},colour:{value:t.color(f)},shown:{value:1e6},glow:{value:.3},flow:{value:0},strength:{value:1}},v={...n,least:{value:4},half_:{value:u}},_={...n,least:{value:14},half_:{value:.55}},P=(r,d,z,y)=>new lt({uniforms:{...r,hidden:{value:Number(y)}},vertexShader:d,fragmentShader:z,transparent:!0,depthWrite:!1,depthFunc:y?ct:ft,side:it});let A=null,g=null,k=null,o=0,h=[],w=0;const p=(r,d,z)=>{const y=new rt(r,d);return y.frustumCulled=!1,y.renderOrder=z,y.userData.noPick=!0,l.add(y),y},m=[!0,!1].map((r,d)=>p(new L,P(v,Wt,St,r),8+d)),F=c?[!0,!1].map((r,d)=>p(new L,P(_,Pt,Ut,r),10+d)):[];function b(){const r=s.width/Math.max(1,t.stage.size.width);n.viewHeight.value=s.height,v.least.value=X()*r*i,_.least.value=X()*r*3.6}t.on("resize",b),t.on("pixels",b),b();function U(r){A==null||A.dispose(),g==null||g.dispose(),k=r;const d=r.reduce((x,{dist:E})=>x+E.length,0),z=new Float32Array(d*6),y=new Float32Array(d*6),I=new Float32Array(d*8);h=r.map(({length:x,legs:E=[],dist:$,side:O})=>{const V=E.filter(({leg:M})=>M.lift).map(({start:M,end:G})=>({from:$[Math.max(0,M-1)],to:$[G]})),q=V.reduce((M,{from:G,to:R})=>M-R+G,x),N=q/at;return{own:O?0:N<6?Math.max(1,2**Math.round(Math.log2(N))):Math.round(N/8)*8,length:q,lifts:V}});const W=[];let S=0;r.forEach(({points:x,tangents:E,dist:$,through:O,side:V},q)=>{const N=a*(V?.4:1);for(let M=0;M<$.length;M++){const G=h[q].lifts.some(({from:R,to:C})=>$[M]>R+.01&&$[M]<=C+.01);for(const R of[-1,1]){for(let C=0;C<3;C++)z[S*3+C]=x[M*3+C],y[S*3+C]=E[M*3+C];I.set([$[M],R,Math.max(N,O[M]),Number(G)],S*4),S++}M&&W.push(S-4,S-2,S-3,S-3,S-2,S-1)}}),A=new L,A.setAttribute("position",new K(z,3)),A.setAttribute("along",new K(y,3)),A.setAttribute("way",new K(I,4)),A.setIndex(W);for(const x of m)x.geometry=A;if(c){o=h.reduce((x,{own:E})=>x+E,0),g=new xt,g.setAttribute("position",new K(new Float32Array([-1,-1,0,1,-1,0,1,1,0,-1,1,0]),3)),g.setIndex([0,1,2,0,2,3]),g.setAttribute("at",new tt(new Float32Array(o*4),4).setUsage(et)),g.setAttribute("along",new tt(new Float32Array(o*4),4).setUsage(et)),g.instanceCount=o;for(const x of F)x.geometry=g}n.flow.value=0,H(),B(0)}const[T,D]=[new J,new J];function H(){const{camera:r,stage:d}=t;let z=0,y=0;for(const{points:W,dist:S}of k)for(let x=8;x<S.length;x+=8)T.fromArray(W,(x-8)*3).project(r),D.fromArray(W,x*3).project(r),!(T.z>1||D.z>1)&&(z+=S[x]-S[x-8],y+=Math.hypot((T.x-D.x)*d.size.width,(T.y-D.y)*d.size.height)/2);const I=at*y/(z||1);w=I?Math.max(0,Math.log2(_t/4*X()/I)):0}t.on("frame",()=>{l.visible&&g&&H()});function B(r){if(n.flow.value+=r,!g)return;const d=g.attributes.at.array,z=g.attributes.along.array;let y=0;for(let I=0;I<k.length;I++){const{points:W,tangents:S,dist:x,through:E}=k[I],{own:$,length:O,lifts:V}=h[I],q=O/$;for(let N=0;N<$;N++,y++){let M=(N*q+n.flow.value)%O;for(const{from:j,to:mt}of V)M>j&&(M+=mt-j);const G=N?Math.log2(N&-N):9;let R=0,C=x.length-1;for(;C-R>1;){const j=R+C>>1;x[j]<=M?R=j:C=j}const dt=(M-x[R])/Math.max(1e-6,x[C]-x[R]);for(let j=0;j<3;j++)d[y*4+j]=W[R*3+j]+(W[C*3+j]-W[R*3+j])*dt,z[y*4+j]=S[R*3+j];d[y*4+3]=M>n.shown.value?0:Math.min(1,Math.max(0,G+1-w)),z[y*4+3]=Math.max(a,E[R])}}g.attributes.at.needsUpdate=!0,g.attributes.along.needsUpdate=!0}return{group:l,set:U,flow:B,glow:r=>{n.glow.value=r},show:r=>{n.shown.value=r},fade:r=>{n.strength.value=r},get visible(){return l.visible},set visible(r){l.visible=r}}}const It=`
    attribute vec2 rise; // 0 at the foot to 1 at the top, 1 on level faces
    varying vec2 vRise;
    void main() {
        vRise = rise;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        gl_Position.z -= .00002 * gl_Position.w;
    }`,Rt=`
    uniform vec3 colour;
    uniform float strength, hidden;
    varying vec2 vRise;
    void main() {
        float wall = mix(.5, .05, sqrt(vRise.x));
        float level = mix(.4, .16, vRise.x);
        float alpha = mix(wall, level, vRise.y) * strength * mix(1., .38, hidden);
        gl_FragColor = vec4(colour, alpha);
        #include <colorspace_fragment>
    }`;function vt({circle:t,sector:f,polygon:c,hole:u}){const i=(a,s,e)=>{const l=Math.max(2,Math.ceil(Math.abs(e-s)/5));return Array.from({length:l+1},(n,v)=>ut(a,s+(e-s)*v/l))};if(t){const[a,s,e]=t;return{outer:i(e,0,360).slice(0,-1).map(([l,n])=>[a+l,s+n]),holes:[]}}if(f){const[a,s,e,l]=f;return Math.abs(l-e)>=360?{outer:i(s,0,360).slice(0,-1),holes:[i(a,0,360).slice(0,-1)]}:{outer:[...i(s,e,l),...i(a,l,e)],holes:[]}}return{outer:c,holes:u?[vt(u).outer]:[]}}function Bt(t,{color:f}){const c={colour:{value:t.color(f)},strength:{value:0}},u=new st;u.name="Journey zone",u.visible=!1,t.scene.add(u);const i=Dt(t,{color:f,arrows:!1,half:.1,least:.7}),a=[!0,!1].map((n,v)=>{const _=new rt(new L,new lt({uniforms:{...c,hidden:{value:Number(n)}},vertexShader:It,fragmentShader:Rt,transparent:!0,depthWrite:!1,depthFunc:n?ct:ft,side:it}));return _.frustumCulled=!1,_.renderOrder=6+v,_.userData.noPick=!0,u.add(_),_});function s(n){var o;const v=[],_=[],P=[],A=[],g=(h,w,p,m,F)=>(v.push(h,w,p),_.push(m,F),v.length/3-1);for(const h of n){const{y:w=0,h:p=3,floor:m}=h,b=(m===void 0?0:t.units.floor(m).y+(((o=t.model.floorState(m))==null?void 0:o.lift)??0))+w+.05,{outer:U,holes:T}=vt(h);for(const B of[U,...T]){for(let r=0;r<B.length;r++){const[d,z]=B[r],[y,I]=B[(r+1)%B.length],W=g(d,b,z,0,0);g(y,b,I,0,0),g(y,b+p,I,1,0),g(d,b+p,z,1,0),P.push(W,W+1,W+2,W,W+2,W+3)}A.push(Ft(B.map(([r,d])=>new J(r,b,d))))}const D=[U,...T].map(B=>B.map(([r,d])=>new Q(r,d))),H=pt.triangulateShape(D[0],D.slice(1));for(const[B,r]of[[b,0],[b+p,1]]){const d=v.length/3;for(const z of D.flat())g(z.x,B,z.y,r,1);for(const[z,y,I]of H)P.push(d+z,d+y,d+I)}}const k=new L;k.setAttribute("position",new ot(v,3)),k.setAttribute("rise",new ot(_,2)),k.setIndex(P),a[0].geometry.dispose();for(const h of a)h.geometry=k;i.set(A),i.glow(.5)}let e=null;function l(n){e==null||e();const v=c.strength.value,_=Number(n);let P=0;n&&(u.visible=i.visible=!0),e=t.animate(A=>(P=Math.min(1,P+A/.6),c.strength.value=v+(_-v)*P*(2-P),i.fade(c.strength.value),P<1?!0:(e=null,n||(u.visible=i.visible=!1),!1)))}return{set:s,light:l}}export{Bt as a,Dt as c,kt as t};
