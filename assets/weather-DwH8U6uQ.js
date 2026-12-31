import{aq as Se,g as Ae,u as Ce,ar as te,af as ye,m as _e,v as Ie,F as H,I as qe,P as be,d as Be}from"./meshopt_decoder.module-BUgYG1Hu.js";import{c as xe,h as L}from"./dom-CAa_sm8Y.js";const se={clear:{cover:0,haze:0},cloudy:{cover:.72,haze:.1},rain:{cover:.92,haze:.3},fog:{cover:.95,haze:.89}},ne={winter:{from:55,label:"冬　東北季風",color:"--accent"},summer:{from:215,label:"夏　西南季風",color:"--scene-route"}},{PI:q,abs:We,cos:J,sin:K,hypot:oe,max:N,min:Q}=Math,Ye={id:"weather",install(e){const{state:o,ui:a,light:t}=e,f=n=>m=>m in n?m:void 0;o.define("weather",{initial:"clear",parse:f(se)}),o.define("wind",{initial:"",parse:f(ne)});const i=xe([["clear","晴"],["cloudy","多雲"],["rain","雨"],["fog","霧"]],n=>o.set("weather",n),{label:"天氣"}),r=xe([["","關"],["winter","冬"],["summer","夏"]],n=>o.set("wind",n),{label:"季風"}),c=(n,{el:m})=>L("div",{class:"weather-line"},L("span",{class:"name"},n),m),s=a.panel({id:"weather",title:"天氣",content:[c("天氣",i),c("季風示意",r)]});a.dock.add({id:"weather",group:"scene",label:"天氣",order:3,panel:s});const u=De(e),F=Ge(e);for(const n of e.model.materials.values())n.isMeshStandardMaterial&&(e.sky.haze(n,250,6e3),e.extendMaterial(n,"one sky",m=>{m.fragmentShader=e.sky.glsl+m.fragmentShader.replaceAll(e.sky.glsl,"")}));let v=null,G=!0;o.watch("weather",n=>{i.set(n),v==null||v(),v=null;const{cover:m,haze:d}=t.weather,l=se[n]??se.clear,x=G?0:parseFloat(e.token("--light"))||0;if(G=!1,!x)t.set(l);else{let w=0;v=e.animate(B=>{w=Q(1,w+B*1e3/x);const W=w*w*(3-2*w);return t.set({cover:m+(l.cover-m)*W,haze:d+(l.haze-d)*W}),w<1})}u.show(n==="rain")}),o.watch("wind",n=>{r.set(n),u.lean(ne[n]),F.show(n)})}};function pe(e,o,a){const t=matchMedia("(prefers-reduced-motion: reduce)").matches;let f=null;return o.visible=!1,i=>{i!==(o.visible&&a.shown.goal===1)&&(a.shown.goal=i?1:0,i&&(o.visible=!0),f==null||f(),f=e.animate(r=>{t||(a.time.value+=r);const{goal:c,value:s}=a.shown;return a.shown.value=N(0,Q(1,s+(c?r:-r)*2)),!i&&a.shown.value===0?(o.visible=!1,!1):!t||a.shown.value!==c}))}}function De(e){const a=matchMedia("(pointer: coarse)").matches&&Q(screen.width,screen.height)<600?3e3:7500;let t=null;const f=new Se(1.2,.6),i={...e.sky.uniforms,time:{value:0},shown:{value:0,goal:0},pixel:{value:0},wind:{value:f}};let r;function c(){const s=new Ie;s.setAttribute("position",new H([-1,0,0,1,0,0,-1,1,0,1,1,0],3)),s.setIndex([0,1,2,2,1,3]);const u=new Float32Array(a*4);for(let v=0;v<u.length;v++)u[v]=Math.random();s.setAttribute("seed",new qe(u,4)),s.instanceCount=a;const F=new ye({uniforms:i,transparent:!0,depthWrite:!1,vertexShader:`
                attribute vec4 seed;
                uniform float time, pixel;
                uniform vec2 wind;
                varying float strength;
                varying float across;
                void main() {
                    float size = seed.w < .4 ? 1. : seed.w < .72 ? 3. : 8.;
                    float box = 24. * size;
                    vec3 fall = vec3(wind.x, -9. - 2.5 * seed.x, wind.y);
                    vec3 ahead = vec3(-viewMatrix[0][2], -viewMatrix[1][2], -viewMatrix[2][2]);
                    vec3 middle = cameraPosition + ahead * box * .42;
                    vec3 p = seed.xyz * box + fall * time * (.75 + .25 * size);
                    p = mod(p - middle, box) - box * .5 + middle;
                    vec3 way = normalize(fall);
                    vec3 side = normalize(cross(way, p - cameraPosition));
                    float far = max(.1, dot(p - cameraPosition, ahead));
                    float wide = max(.0035 * size, far * pixel * .55);
                    // Thinner than a pixel means fainter.
                    strength = min(1., .0035 * size / (far * pixel * .55) + .25) * smoothstep(.6, 3., far) * (1. - smoothstep(box * .6, box * .92, far));
                    across = position.x;
                    gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * wide - way * position.y * .55 * size, 1.);
                }`,fragmentShader:`
                uniform vec3 skyFog, skyPhase;
                uniform float shown;
                varying float strength;
                varying float across;
                void main() {
                    vec3 tint = mix(skyFog, vec3(1.), .45 * skyPhase.x + .2 * skyPhase.y + .12);
                    gl_FragColor = vec4(tint, shown * strength * (1. - across * across) * (.5 - .22 * skyPhase.z));
                    #include <colorspace_fragment>
                }`});t=new be(s,F),t.name="Rain",t.frustumCulled=!1,t.renderOrder=8,t.userData.noPick=!0,r=pe(e,t,i),e.scene.add(t),e.on("frame",()=>{t.visible&&(i.pixel.value=2*Math.tan(e.camera.fov*q/360)/e.canvas.height)})}return{show(s){s&&!t&&c(),r==null||r(s)},lean(s){const u=((s==null?void 0:s.from)??60)*q/180;f.set(-K(u),J(u)).multiplyScalar(s?3:1.1)}}}function Ge(e){const{units:o,meta:a}=e,t=new Map,f={time:{value:0},shown:{value:0,goal:0},pixel:{value:0},ink:{value:new Ae},night:e.light.uniforms.towerEvening},i=new Ce;i.name="Wind";let r=null,c=null,s=0;const[u,F,v]=[new te,new te,new te],G=new ye({uniforms:f,transparent:!0,depthWrite:!1,side:_e,vertexShader:`
            attribute vec3 way;
            attribute vec4 run; // side, seconds along the line, offset, place 0–1
            uniform float pixel;
            varying vec4 at;
            void main() {
                vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
                vec3 side = normalize(cross(way, cameraPosition - p));
                float wide = max(.62, distance(p, cameraPosition) * pixel * 4.2);
                at = run;
                gl_Position = projectionMatrix * viewMatrix * vec4(p + side * run.x * wide, 1.);
            }`,fragmentShader:`
            uniform vec3 ink;
            uniform float time, shown, night;
            varying vec4 at;
            void main() {
                float f = fract((at.y - time) / 2.6 + at.z);
                float u = abs(at.x), soft = fwidth(at.x) * 1.2;
                float head = smoothstep(.84, .845, f) * (1. - smoothstep(-soft, soft, u - (1. - f) / .16));
                float tail = smoothstep(.2, .84, f) * (1. - step(.84, f)) * (1. - smoothstep(-soft, soft, u - .3));
                float thread = .16 * (1. - smoothstep(-soft, soft, u - .16));
                float ends = smoothstep(0., .14, at.w) * (1. - smoothstep(.8, 1., at.w));
                gl_FragColor = vec4(mix(ink, mix(ink, vec3(1.), .3), night), max(max(head, tail * .85), thread) * ends * shown * (1. - .3 * night));
                if (gl_FragColor.a < .004) discard;
                #include <colorspace_fragment>
            }`});function n(d){const l=d*q/180,[x,w]=[-K(l),J(l)],B=[],W=[],ae=[],ie=[],ze=a.bounds.height;[.09,.27,.45,.63,.81].map(E=>E*ze).forEach((E,re)=>{var me,de,ve;const le=o.floorAt(E),ke=(de=(me=o.floor(le))==null?void 0:me.units)==null?void 0:de.length,[U,X]=ke?[38.5,16]:[23,22.9],ce=(((ve=o.floor(le))==null?void 0:ve.twist)??0)*q/180,[O,V]=[J(ce),-K(ce)],fe=(g,p)=>[g*O+p*V,-g*V+p*O],Me=(g,p)=>[g*O-p*V,g*V+p*O],[Z,$]=fe(x,w),A=(U+X)/2,ee=(U*U-X*X)/4;function ue(g,p,S){const[z,P]=fe(g,p),[C,Y]=Re(z*z-P*P-4*ee,2*z*P);let[k,h]=[(z+C)/2,(P+Y)/2];k*k+h*h<A*A*.999&&([k,h]=[(z-C)/2,(P-Y)/2]);const y=k*k+h*h||1,[_,I]=[(k*k-h*h)/(y*y),-2*k*h/(y*y)],[b,we]=[Z-A*A*(Z*_-$*I),-$-A*A*(Z*I+$*_)],[T,j]=[1-ee*_,-ee*I],ge=T*T+j*j||1e-6,[Pe,Fe]=Me((b*T+we*j)/ge,-(we*T-b*j)/ge);S[0]=Pe,S[1]=Fe}const M=[0,0],he=10;for(let g=0;g<he;g++){const p=(g-(he-1)/2)*9.5+(re%2?2.4:-2.4);let S=-x*92-w*p,z=-w*92+x*p,P=0;const C=66,Y=B.length/3,k=(g*.618+re*.37)%1;for(let h=0;h<=C;h++){ue(S,z,M);let y=oe(...M)||.001;ue(S+M[0]/y*1.4,z+M[1]/y*1.4,M),y=oe(...M)||.001;const[_,I]=[M[0]/y,M[1]/y];for(const b of[-1,1])B.push(S,E,z),W.push(_,0,I),ae.push(b,P,k,h/C);if(h<C){const b=Y+h*2;ie.push(b,b+1,b+2,b+2,b+1,b+3)}S+=_*2.8,z+=I*2.8,P+=2.8/(15*N(.45,Q(1.7,y)))}}});const D=new Be;D.setAttribute("position",new H(B,3)),D.setAttribute("way",new H(W,3)),D.setAttribute("run",new H(ae,4)),D.setIndex(ie);const R=new be(D,G);return R.frustumCulled=!1,R.renderOrder=7,R.userData.noPick=!0,R}return{show(d){const l=ne[d];if(l){r||(r=pe(e,i,f),e.scene.add(i),e.on("frame",()=>{i.visible&&(f.pixel.value=2*Math.tan(e.camera.fov*q/360)/e.stage.size.height,m())})),t.has(d)||(t.set(d,n(l.from)),i.add(t.get(d)));for(const[x,w]of t)w.visible=x===d;f.ink.value.copy(e.color(l.color))}if(c==null||c.remove(),c=null,l){const x=l.from*q/180;v.set(K(x),0,-J(x)),c=e.ui.label(L("span",{},l.label,L("small",{class:"weather-note"},"示意")),m())}r==null||r(!!l)}};function m(){const{height:d}=a.bounds;if(e.camera.aspect<1)u.set(0,d+14,0);else{F.setFromMatrixColumn(e.camera.matrixWorld,0).setY(0).normalize();const l=F.dot(v);(We(l)>.12||!s)&&(s=l<0?-1:1),u.copy(F).multiplyScalar(s*62).setY(d*.66)}return c==null||c.position.copy(u),u}}function Re(e,o){const a=oe(e,o);return[Math.sqrt(N(0,(a+e)/2)),(o<0?-1:1)*Math.sqrt(N(0,(a-e)/2))]}export{Ye as default};
