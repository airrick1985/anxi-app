import{c as Se,h as Ne}from"./dom-CAa_sm8Y.js";import{D as rt,a7 as lt,M as He,K as Ye,N as st,v as _e,ar as ze,F as Xe,aq as Fe,af as it,m as ke,ad as ct,C as dt,I as pe,P as de,g as ue,at as ft,W as ut,u as Je,n as Ze,O as De,s as ht,aj as pt,as as Ge,S as mt,Y as vt,al as wt,L as bt,o as gt,X as Oe,av as Ve,h as yt,ae as Re,R as xt,a6 as St}from"./meshopt_decoder.module-BUgYG1Hu.js";import{t as Pt,h as Ue,b as At,a as Mt}from"./viewer-CyU134jR.js";import"./shims-BK3iYsae.js";import"./files-DxdCPylg.js";import"./tower-BHjFYN5C.js";function xe(e){let t=e>>>0;const a=()=>{t=t+1831565813>>>0;let n=Math.imul(t^t>>>15,t|1);return n^=n+Math.imul(n^n>>>7,n|61),((n^n>>>14)>>>0)/4294967296};return Object.assign(a,{between:(n,r)=>n+(r-n)*a()})}const q={broad:0,airy:1,needle:2,cedar:3,cherry:4,small:5,palm:6,ivy:7},{PI:ve,cos:ee,sin:X,round:Lt,min:we,max:Ct,hypot:Qe}=Math,U=512;function zt(e){const t=Object.keys(q).length,a=new Uint8Array(e*e*4*t),n=[0,1,2].map(()=>{const o=document.createElement("canvas");o.width=o.height=e;const l=o.getContext("2d",{willReadFrequently:!0});return l.scale(e/U,e/U),l.lineCap="round",l});for(const[o,l]of Object.entries(q)){for(const h of n)h.fillStyle="#000",h.fillRect(0,0,U,U);const[s,i,d]=n;kt[o]({leaf:s,twig:i,bloom:d,rnd:xe(71+l*13)});const[c,f,p]=n.map(h=>h.getImageData(0,0,e,e).data);for(let h=0;h<e;h++)for(let v=0;v<e;v++){const g=(h*e+v)*4,S=(((l+1)*e-1-h)*e+v)*4,F=c[g+1];a[S]=F?we(255,c[g]*255/F):150,a[S+1]=f[g],a[S+2]=p[g],a[S+3]=F}}const r=new rt(a,e,e,t);return r.format=lt,r.minFilter=He,r.magFilter=Ye,r.generateMipmaps=!0,r.anisotropy=4,r.needsUpdate=!0,r}const Ft=e=>`rgb(${Lt(Ct(0,we(1,e))*255)},255,0)`;function ne(e,t,a,n,r,o,l,s=.45){const[i,d]=[X(n),-ee(n)],c=(f,p)=>[t+i*f*r-d*p*o,a+d*f*r+i*p*o];for(const f of[-1,1])e.fillStyle=Ft(l*(f<0?.86:1.06)),e.beginPath(),e.moveTo(...c(0,0)),e.bezierCurveTo(...c(s*.5,f*.62),...c(s+.3,f*.5),...c(1,0)),e.lineTo(...c(0,f*.04)),e.fill()}function me(e,t,a){e.strokeStyle="#fff",e.lineWidth=a,e.beginPath(),e.moveTo(...t[0]),t.length===3?e.quadraticCurveTo(...t[1],...t[2]):e.lineTo(...t[1]),e.stroke()}function We(e,t,a,n,r,o,l){e.fillStyle="#fff";for(let s=0;s<r;s++){const i=t()*2*ve,d=Math.sqrt(t())*o,c=l*t.between(.7,1.2);for(let f=0;f<5;f++){const p=i+f*2*ve/5;e.beginPath(),e.arc(a+ee(i)*d+ee(p)*c*.6,n+X(i)*d+X(p)*c*.6,c*.55,0,7),e.fill()}}}function ce({twig:e,rnd:t},{side:a=9,open:n=.95,wide:r=205,high:o=455,step:l=21,thick:s=7},i){const d=[U/2,U-6],c=t.between(-26,26),f=v=>[d[0]+X(v*ve)*c,d[1]-v*o*.86];me(e,[f(0),f(.5),f(1)],s);const p=[],h=(v,g,S,F)=>{const y=t.between(-.5,.5)*S*.35,m=[v[0]+X(g)*S,v[1]-ee(g)*S],w=[(v[0]+m[0])/2+ee(g)*y,(v[1]+m[1])/2+X(g)*y];me(e,[v,w,m],F);for(let P=l*.8;P<=S;P+=l){const M=P/S,C=1-M;p.push([C*C*v[0]+2*C*M*w[0]+M*M*m[0],C*C*v[1]+2*C*M*w[1]+M*M*m[1],g,M])}return m};for(let v=0;v<a;v++)for(const g of[-1,1]){const S=.1+.86*(v+t.between(.1,.9))/a,F=r*Math.pow(X(ve*we(1,.2+S*.78)),.75)*t.between(.72,1.12),y=g*(n-S*.42+t.between(-.16,.16)),m=h(f(S),y,F,s*.5);F>90&&h([(f(S)[0]+m[0])/2,(f(S)[1]+m[1])/2],y-g*t.between(.5,.8),F*.5,s*.35)}h(f(1),t.between(-.2,.2),o*.13,s*.4),p.sort(()=>t()-.5),p.forEach(([v,g,S,F],y)=>{Qe(v-U/2,g-U/2)<U*.47&&i(v,g,S,F,y/p.length)})}const ae=(e,t,a=.6)=>.12+.34*t+.4*a+e.between(-.1,.16),kt={broad(e){const{leaf:t,rnd:a}=e;ce(e,{side:8,step:22,wide:235},(n,r,o,l,s)=>{for(const i of[-1,1])ne(t,n,r,o+i*a.between(.45,1.15),a.between(34,52),a.between(19,27),ae(a,s,l))})},airy(e){const{leaf:t,rnd:a}=e;ce(e,{side:7,step:27,open:1,wide:236},(n,r,o,l,s)=>{const i=o+a.between(-1.1,1.1),d=ae(a,s,l);for(const c of[-.75,.75,0])ne(t,n,r,i+c,a.between(27,40),18,d*(1-Math.abs(c)*.12),.4)})},needle(e){const{leaf:t,twig:a,rnd:n}=e;ce(e,{side:6,step:25,open:1.1,wide:212,high:430,thick:9},(r,o,l,s,i)=>{const d=l*.62+n.between(-.25,.25),c=ae(n,i,s);me(a,[[r,o],[r+X(d)*18,o-ee(d)*18]],4);for(let f=0;f<17;f++){const p=d+n.between(-1.25,1.25),h=n.between(0,18);ne(t,r+X(d)*h,o-ee(d)*h,p,n.between(26,42),6.4,c*n.between(.8,1.2))}})},cedar(e){const{leaf:t,rnd:a}=e;ce(e,{side:10,step:21,open:.66,wide:215,high:470},(n,r,o,l,s)=>{const i=ae(a,s,l);for(const d of[-1,0,1]){const c=o+d*a.between(.4,.75);for(let f=0;f<4;f++)ne(t,n+X(c)*f*9,r-ee(c)*f*9,c+(f%2?.35:-.35),17,9,i*a.between(.85,1.15))}})},cherry(e){const{leaf:t,bloom:a,rnd:n}=e;ce(e,{side:8,step:22,open:.95,wide:232},(r,o,l,s,i)=>{ne(t,r,o,l+n.between(-1.2,1.2),n.between(34,48),n.between(15,19),ae(n,i,s)),n()<.72&&We(a,n,r,o,3,19,9)})},small(e){const{leaf:t,bloom:a,rnd:n}=e;ce(e,{side:8,step:19,open:1.02,wide:236},(r,o,l,s,i)=>{for(const d of[-1,0,1])ne(t,r,o,l+d*n.between(.6,1.2),n.between(24,34),n.between(13,17),ae(n,i,s),.55);s>.35&&n()<.42&&We(a,n,r,o,2,20,12)})},palm(e){const{leaf:t,twig:a,rnd:n}=e,r=[];for(let o=0;o<40;o++){const l=n.between(-1.25,1.25),s=Math.sqrt(n())*400+40,i=U/2+X(l)*s*.62,d=U-10-ee(l)*s;Qe(i-U/2,d-U/2)<U*.42&&r.push([i,d,l])}r.forEach(([o,l,s],i)=>{me(a,[[U/2,U-8],[U/2+(o-U/2)*.35,l+(U-l)*.4],[o,l]],4);const d=ae(n,i/r.length);for(let c=0;c<7;c++)ne(t,o,l,s+(c-3)*.62+n.between(-.1,.1),n.between(40,56),18,d*n.between(.9,1.1),.6)})},ivy({leaf:e,twig:t,rnd:a}){for(let n=0;n<9;n++){const r=60+n*49+a.between(-20,20);me(t,[[r,500],[r+a.between(-70,70),260],[r+a.between(-60,60),a.between(20,150)]],4)}for(let n=0;n<420;n++){const r=a.between(34,478),o=a.between(24,494);if(we(1,we(r-20,492-r,o-10)/90)-a()*.55<0)continue;const s=ve+a.between(-.9,.9),i=ae(a,n/420);for(const d of[-.7,.7,0])ne(e,r,o,s+d,a.between(22,32),17,i*(1-Math.abs(d)*.1),.35)}}},Tt=[[/肖楠|柏|杉/,{form:"conifer"}],[/羅漢松/,{form:"pine",fresh:.3,other:{form:"broad",layer:q.needle}}],[/松/,{form:"pine"}],[/櫻|梅|桃/,{form:"spread",turn:1,bloom:[1,0,0,.05]}],[/桂|茶/,{form:"broad",layer:q.small,fresh:.12,bloom:[.05,.04,.4,.12]}],[/欒/,{form:"airy",turn:1,fresh:.3,bloom:[0,0,.25,0]}],[/楓|櫸|欅|梣|白蠟/,{form:"airy",turn:1,fresh:.2}],[/樟|榕樹/,{form:"broad",fresh:.25}],[/杜鵑/,{form:"shrub",bloom:[.75,.05,.02,.05],some:.35}],[/黃金/,{form:"shrub",fresh:.75}],[/鵝掌/,{form:"shrub",fresh:.15,layer:q.palm}]],Ke={evergreen:{form:"broad"},deciduous:{form:"airy",turn:1},flowering:{form:"spread",bloom:[.9,.05,.05,.1]}},et={turn:0,bloom:[0,0,0,0],fresh:.1};function _t({zh:e="",kind:t,form:a}){var o;const n=((o=Tt.find(([l])=>l.test(e)))==null?void 0:o[1])??{...Ke[t]},r={...et,...n};return a==="climber"||a==="shrub"||a==="conifer"?r.form=a:a==="tree"&&r.form==="shrub"&&(r.form=Ke[t].form),r}function Et(e,t){const a=xe(5),n=[{id:0,zh:"羅漢松",kind:"evergreen",form:"tree"},{id:1,zh:"楓香",kind:"deciduous",form:"tree"},{id:2,zh:"桂花",kind:"flowering",form:"tree"},{id:3,zh:"鵝掌藤",kind:"evergreen",form:"shrub"},{id:4,zh:"樟樹",kind:"evergreen",form:"tree"}],r=[];for(const{n:o,units:l=[]}of e.floors)for(const s of l){const i=e.unit(s).polygon,[d,c]=i.reduce(([p,h],v)=>[p+v[0]/i.length,h+v[1]/i.length],[0,0]),f=i.flatMap((p,h)=>{const v=i[(h+1)%i.length],g=Math.max(1,Math.round(Math.hypot(v[0]-p[0],v[1]-p[1])));return Array.from({length:g},(S,F)=>[p[0]+(v[0]-p[0])*F/g,p[1]+(v[1]-p[1])*F/g])}).filter(([p,h])=>Math.hypot(p,h)>14.5);f.forEach(([p,h],v)=>{const g=v%Math.max(1,Math.floor(f.length/7))===0,S=e.toWorld([p+(d-p)*.08,h+(c-h)*.08],o,.4);g?r.push([S.x,S.y,S.z,a.between(1.9,2.35),a.between(1.5,2.2),Math.floor(a()*3),o]):a()<.6&&r.push([S.x,S.y,S.z,a.between(.4,.8),a.between(.6,1),3,o])})}for(let o=0;o<90;o++){const l=o*2.4,s=40+o/90*14,i=a.between(5,10);r.push([Math.cos(l)*s,t.ground??0,Math.sin(l)*s,i,i*.6,o%3?4:1,0])}return{species:n,items:r}}function Nt(e,t,a){let n=!1;for(let r=0,o=e.length-1;r<e.length;o=r++){const[[l,s],[i,d]]=[e[r],e[o]];s>a!=d>a&&t<(i-l)*(a-s)/(d-s)+l&&(n=!n)}return n}function Dt(e,t){const{units:a,meta:n}=t,{species:r,items:o}=e??Et(a,n),l=new Map(r.map(m=>[m.id,_t(m)])),s=xe(11),i=[],d=n.siteOutline,c=([m,,w,,P])=>!d||[[1,0],[-1,0],[0,1],[0,-1]].every(([M,C])=>Nt(d,m+M*(P/2+.4),w+C*(P/2+.4)));for(const m of o){let w=l.get(m[5]);if(!w||m[6]===0&&w.form==="shrub"&&!c(m))continue;w.other&&m[6]>1&&s()<.55&&(w={...w,...w.other});const P=!w.some||s()<w.some;i.push([m,P?w:{...w,bloom:et.bloom}])}const f=Array.from({length:12},(m,w)=>[Math.cos(w*Math.PI/6),Math.sin(w*Math.PI/6)]);function p([m,w,P,M,,,C]){var G;const k=a.floor(C+1);if(!((G=k==null?void 0:k.units)!=null&&G.length)||!a.unitAt(m,P,C+1))return{room:1e3,dx:0,dz:0};let E=0,N=0;for(const[x,A]of f)a.unitAt(m+x*2.6,P+A*2.6,C+1)||(E+=x,N+=A);const L=Math.hypot(E,N)||1;return{room:Math.max(M,k.y-a.slab-w-.05),dx:E/L,dz:N/L}}function h(m,w,P,M){var L;const[C,k]=[a.floor(M),a.floor(M+1)];if(!C||!((L=k==null?void 0:k.units)!=null&&L.length))return[0,0];const E=(k.twist-C.twist)*Math.PI/180,N=P/C.h;return[(m*Math.cos(E)+w*Math.sin(E)-m)*N,(-m*Math.sin(E)+w*Math.cos(E)-w)*N]}const v=new Map,g=[];function S({form:m,layer:w=-1,turn:P,bloom:M},C,k){const E=[m,w,P,M].join();v.has(E)||(v.set(E,g.length),g.push({form:m,layer:w,turn:P,bloom:M,width:0,count:0}));const N=g[v.get(E)];return N.count++,N.width+=(C/k-N.width)/N.count,v.get(E)}function F(m){const w=m.length,[P,M,C,k,E]=Array.from({length:5},()=>new Float32Array(w*4)),N=new Float32Array(w);return m.forEach(([L,G],x)=>{const{form:A}=G,[T,_,D,,,,K]=L,B=L[3]*(A==="shrub"?1.25:1),H=L[4]*(A==="shrub"?1.22:1),z=A!=="shrub"&&A!=="climber",{room:O,dx:W,dz:I}=z&&K>0?p(L):{room:1e3,dx:0,dz:0},[b,V]=A==="climber"?h(T,D,B,K):[W*B*.16,I*B*.16];A!=="climber"&&(N[x]=S(G,H,Math.min(B,O))),P.set([T,_,D,A==="climber"?Math.atan2(T,D):0],x*4),M.set([B,H,O,K>0?a.indexOfFloor.get(K)+1:0],x*4),C.set([b,V,s(),s()*2-1],x*4),k.set(G.bloom,x*4);const R=z?K>0?s()<.7?.6:.3:s()<.5?1:.34:s()<.4?.5:.26;E.set([G.turn,R,G.fresh,G.layer??-1],x*4)}),{count:w,kind:N,plantAt:P,plantSize:M,plantLean:C,plantBloom:k,plantLook:E}}const y=([,m])=>m.form==="climber";return{kinds:g,plants:F(i.filter(m=>!y(m))),creepers:F(i.filter(y))}}const{PI:se,cos:J,sin:Z,max:Te,min:re,sqrt:Ee}=Math,u=(e,t,a)=>new ze(e,t,a),Be=u(0,1,0),ye=se*(3-Ee(5));class le{constructor(t,a){this.rnd=xe(t),this.sides=a,this.position=[],this.normal=[],this.anchor=[],this.uv=[],this.card=[],this.index=[]}get next(){return this.position.length/3}vertex(t,a,n,r,o,l,s,i,d){this.position.push(t.x,t.y,t.z),this.normal.push(a.x,a.y,a.z),this.anchor.push(n.x,n.y,n.z),this.uv.push(r,o),this.card.push(l,s,i,d)}tube(t,a,n=this.sides){const r=this.next;t.forEach((o,l)=>{const s=u().subVectors(t[re(l+1,t.length-1)],t[Te(l-1,0)]).normalize(),i=u().crossVectors(s,Math.abs(s.y)>.9?u(1,0,0):Be).normalize(),d=u().crossVectors(s,i);for(let c=0;c<=n;c++){const f=c/n*2*se,p=u().addScaledVector(i,J(f)).addScaledVector(d,Z(f));this.vertex(u().copy(o).addScaledVector(p,a[l]),p,o,c/n,o.y*6,0,0,.62+.3*o.y,0)}});for(let o=0;o<t.length-1;o++)for(let l=0;l<n;l++){const s=r+o*(n+1)+l;this.index.push(s,s+n+1,s+1,s+1,s+n+1,s+n+2)}}leaf(t,a,n,r,o,l,s,i=0){const{rnd:d}=this,c=u().copy(a).normalize(),f=d()*2*se,p=u().crossVectors(c,Math.abs(c.y)>.95?u(1,0,0):Be).normalize(),h=u().copy(p).multiplyScalar(J(f)).addScaledVector(u().crossVectors(c,p),Z(f));this.quad(t,c,h,n,r,o,l,s,i)}quad(t,a,n,r,o,l,s,i,d=0){const c=this.next,f=this.rnd(),p=this.rnd.between(.74,1.18);for(const[h,v]of[[0,0],[1,0],[0,1],[1,1]]){const g=u().copy(t).addScaledVector(a,v*r).addScaledVector(n,(h-.5)*o);g.y-=d*v*r,this.vertex(g,i(g),t,h,v,l,f,re(1,s(g)*(.62+.42*v)*p),1)}this.index.push(c,c+1,c+2,c+2,c+1,c+3)}clump(t,a,n,r,o,{flat:l=1,length:s=1.5,lift:i=.15,droop:d=.05,width:c=.95}={}){const{rnd:f}=this,p=u().subVectors(t,o.center).divide(o.size),h=p.length();h>0&&p.divideScalar(h);const v=f()*2*se;for(let g=0;g<n;g++){const S=1-2*(g+.5)/n,F=Ee(1-S*S),y=v+g*ye,m=u(J(y)*F,S*l+i,Z(y)*F).addScaledVector(p,.55*re(1,h));m.x+=f.between(-.25,.25),m.z+=f.between(-.25,.25),m.normalize();const w=u().copy(t).addScaledVector(m,-a*.3),P=a*s*f.between(.85,1.15);this.leaf(w,m,P,P*c,r,o.shade,M=>o.normal(M,t,a),d)}}static crown(t,a,n=.34){const r=u();return{center:t,size:a,shade(o){r.subVectors(o,t).divide(a);const l=re(1,r.length()),s=st.clamp(r.y*.5+.5,0,1);return re(1,n+(1-n)*(.42*l*l+.58*s))},normal(o,l,s){const i=u().subVectors(o,t).divide(a).multiplyScalar(.75);return i.addScaledVector(u().subVectors(o,l).divideScalar(s),.45),i.y+=.28,i.normalize()}}}finish(t){for(let r=0;r<this.position.length;r+=3){for(const l of[this.position,this.anchor])l[r]/=t,l[r+2]/=t;const o=u(this.normal[r]*t,this.normal[r+1],this.normal[r+2]*t).normalize();this.normal[r]=o.x,this.normal[r+1]=o.y,this.normal[r+2]=o.z}const a=new _e,n=(r,o,l)=>a.setAttribute(r,new Xe(o,l));return n("position",this.position,3),n("normal",this.normal,3),n("plantAnchor",this.anchor,3),n("plantUv",this.uv,2),n("plantCard",this.card,4),a.setIndex(this.index),a}}const $=(e,t,a)=>u(J(t)*e,a,Z(t)*e);function Pe(e,t,a,n,r,o){const l=u().lerpVectors(t,a,.5);l.y-=t.distanceTo(a)*.09,l.x+=e.rnd.between(-.02,.02),l.z+=e.rnd.between(-.02,.02),e.tube([t,l,a],[n,n*.7,r],o)}const tt={broad:{ratio:.68,cards:118,sides:5,build(e,t){const a=le.crown(u(0,.63,0),u(.34,.37,.34),.32),n=u(.014,.26,-.01);e.tube([u(0,-.02,0),u(-.008,.12,.008),n],[.032,.022,.018]);const r=[u(.02,.88,-.01)];for(let o=0;o<5;o++)r.push($(e.rnd.between(.13,.18),o*1.257+.3+e.rnd.between(-.2,.2),e.rnd.between(.73,.83)));for(let o=0;o<7;o++)r.push($(e.rnd.between(.2,.25),o*.898+e.rnd.between(-.2,.2),e.rnd.between(.5,.67)));for(let o=0;o<4;o++)r.push($(e.rnd.between(.12,.2),o*1.57+1,e.rnd.between(.4,.48)));r.forEach((o,l)=>{l%3===0&&Pe(e,n,u().lerpVectors(n,o,.9),.012,.003,3),e.clump(o,e.rnd.between(.095,.13),Math.round(t/r.length),q.broad,a,{length:1.4,lift:.5,flat:.8,droop:0})})}},airy:{ratio:.52,cards:124,sides:5,build(e,t){const a=le.crown(u(0,.58,0),u(.27,.44,.27),.4);e.tube([u(0,-.02,0),u(.008,.3,.004),u(-.008,.62,-.006),u(.004,.94,0)],[.018,.0135,.008,.002]);const n=24,r=t/(n+1);for(let o=0;o<n;o++){const l=(o+.5)/n,s=.2+l*.66,i=.235*Math.pow(1-l,.55)*(.68+.45*re(1,l*3.5))+.03,d=o*ye+e.rnd.between(-.35,.35),c=$(i*(o%3===0?.6:1)*e.rnd.between(.85,1.08),d,s+i*.5);o%2===0&&Pe(e,u(0,s-.03,0),c,.0055,.0015,3),e.clump(c,e.rnd.between(.075,.105),Math.round(r),q.airy,a,{lift:.3,length:1.55,width:1.05})}e.clump(u(0,.9,0),.07,Math.round(r),q.airy,a,{lift:.6,length:1.5})}},spread:{ratio:.72,cards:66,sides:5,build(e,t){const a=le.crown(u(0,.62,0),u(.38,.4,.38),.4),n=4,r=[];for(let o=0;o<n;o++){const l=o/n*2*se+e.rnd.between(-.3,.3),s=$(.05+.03*e.rnd(),l,.24+e.rnd.between(-.03,.05)),i=$(.14*e.rnd.between(.8,1.2),l+.2,.52+e.rnd.between(-.04,.05));e.tube([$(.014,l,-.02),s,i],[.017,.012,.007]);for(const[d,c,f]of[[-.42,.26,.6],[.45,.25,.68],[.05,.13,.84]]){const p=$(c*e.rnd.between(.9,1.08),l+d,f+e.rnd.between(-.05,.05));Pe(e,i,p,.006,.002,3),r.push(p)}}r.push(u(0,.88,0));for(const o of r)e.clump(o,e.rnd.between(.1,.125),Math.round(t/r.length),q.cherry,a,{flat:.7,lift:.25})}},pine:{ratio:.8,cards:100,sides:5,build(e,t){const a=[u(0,-.02,0),u(.055,.2,.012),u(.03,.4,-.035),u(-.055,.6,.012),u(-.012,.78,.03),u(.012,.9,0)];e.tube(a,[.036,.029,.022,.016,.01,.005]);const n=l=>{const s=a.findIndex(c=>c.y>l),[i,d]=[a[s-1],a[s]];return u().lerpVectors(i,d,(l-i.y)/(d.y-i.y))},r=[[.37,.27,.2,.165],[.44,.27,2.3,.165],[.5,.24,4.3,.155],[.6,.22,1.2,.15],[.68,.19,3.4,.145],[.75,.15,5.4,.13],[.9,0,0,.16]],o=r.reduce((l,[,,,s])=>l+s*s,0);for(const[l,s,i,d]of r){const c=$(s,i+e.rnd.between(-.25,.25),l),f=n(s?l-.07:.85);c.x+=f.x,c.z+=f.z,s&&e.tube([f,u().lerpVectors(f,c,.55).setY(l-.03),u(c.x,l-.015,c.z)],[.012,.008,.004],4),Gt(e,c,d,Te(4,Math.round(t*d*d/o)))}}},conifer:{ratio:.33,cards:96,sides:5,build(e,t){const a=le.crown(u(0,.5,0),u(.17,.52,.17),.36);e.tube([u(0,-.02,0),u(0,.5,0),u(0,.9,0)],[.018,.012,.003]);for(let n=0;n<t;n++){const r=Math.pow((n+.5)/t,.86),o=.07+r*.8,l=.135*Math.pow(1-r,.62)*(.78+.5*re(1,r*5)),s=n*ye,i=.1+.075*(1-r),d=$(l*.42,s,o),c=u(J(s)*.62,1.05+r,Z(s)*.62).normalize(),f=u(-Z(s),0,J(s)).applyAxisAngle(c,e.rnd.between(-.7,.7));e.quad(d,c,f,i*1.5,i*1.1,q.cedar,a.shade,p=>a.normal(p,u(0,p.y-.04,0),.14))}}},shrub:{ratio:1.2,cards:9,sides:0,build(e,t){const a=le.crown(u(0,.25,0),u(.66,.8,.66),.3),n=Te(2,Math.round(t*.35));for(let r=0;r<t;r++){const o=r<n,l=o?r/n*se+.4:(r-n)/(t-n)*2*se+e.rnd.between(-.3,.3),s=o?.18:e.rnd.between(.7,1.15),i=u(J(l)*s,.9,Z(l)*s).normalize(),d=u(-Z(l),0,J(l)).applyAxisAngle(i,o?0:e.rnd.between(-.8,.8)),c=o?1.06:e.rnd.between(.76,.94);e.quad($(o?.02:.08,l,-.06),i,d,c,c*1.1,q.small,a.shade,f=>a.normal(f,a.center,.7))}}},climber:{ratio:.42,cards:20,sides:0,build(e,t){const a=Math.ceil(t/2);for(let n=0;n<t;n++){const r=.04+Math.floor(n/2)/a*.9,o=(n%2?.09:-.09)+e.rnd.between(-.05,.05),l=u(o,r-.06,e.rnd.between(0,.035)),s=u(e.rnd.between(-.25,.25),1,e.rnd.between(0,.3)).normalize(),i=u(1,0,e.rnd.between(-.55,.55)).normalize(),d=e.rnd.between(.17,.25),c=.7+.3*e.rnd();e.quad(l,s,i,d,d,q.ivy,()=>c,f=>u((f.x-l.x)*2.5,.35,.8).normalize())}}}};function Gt(e,t,a,n){const r=le.crown(u(t.x,t.y+a*.1,t.z),u(a*1.2,a*.8,a*1.2),.25),o=Math.round(n*.42);for(let l=0;l<n;l++){const s=l>=o,i=l*ye+e.rnd.between(-.2,.2),d=s?Ee((l-o+.5)/(n-o)):1,c=s?u(J(i)*d*.75,.75,Z(i)*d*.75):u(J(i),e.rnd.between(.02,.34),Z(i));c.normalize();const f=u(-Z(i),0,J(i)).applyAxisAngle(c,e.rnd.between(-.7,.7)),p=a*(s?.78:1.05)*e.rnd.between(.85,1.15),h=u().copy(t).add($(s?a*.62*d:a*.12,i,s?-.02:0));e.quad(h,c,f,p,p,q.needle,r.shade,v=>r.normal(v,t,a))}}function je(e,t){const{ratio:a,cards:n,sides:r,build:o}=tt[e],l=new le(e.length*101+n,t<.7?Math.max(3,r-2):r),s=Math.max(4,Math.round(n*t)),i=Math.min(1.45,Math.pow(n/s,s<n?.5:.3)),d=l.quad;return l.quad=(c,f,p,h,v,...g)=>d.call(l,c,f,p,h*(.5+.5*i),v*i,...g),o(l,s),l.finish(a)}const be=[.4,2.5,4.6],Ae=[0,30,60].map(e=>e*Math.PI/180),Me=8,Ot=`
attribute vec3 plantAnchor;
attribute vec2 plantUv;
attribute vec4 plantCard;
attribute vec4 atlasCell;  // cell, turn, rise, variant
attribute vec4 atlasKind;  // turns in autumn, own layer or -1, width, radius, all to one metre of height
attribute vec4 atlasBloom; // share in flower for the four seasons
attribute float atlasTop;
uniform vec2 plantGrid;
varying vec2 vPlantUv, vCell;
varying vec4 vPlantCard;
varying float vPlantLeaf;
varying vec3 vSide, vPoint;
PLANT_COVER
vec3 turned(vec3 p) {
    float c = cos(atlasCell.y), s = sin(atlasCell.y);
    return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
}
void main() {
    vec3 scale = vec3(atlasKind.z, 1., atlasKind.z);
    float rank = plantRank(plantCard.y, atlasCell.w);
    vec3 p = turned(mix(plantAnchor, position, plantOpen(rank, plantCard.w)) * scale);
    vSide = turned(normal / scale);
    vPlantUv = plantUv;
    vPlantCard = plantCover(rank, atlasKind.x, dot(atlasBloom, plantSeason), atlasKind.y < 0. ? plantCard.x : atlasKind.y, plantCard.z);
    vPlantLeaf = plantCard.w;
    float s = sin(atlasCell.z), c = cos(atlasCell.z);
    vPoint = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
    vCell = vec2(vPoint.x / (2. * atlasKind.w) + .5, (vPoint.y + atlasKind.w * s) / (atlasTop * c + 2. * atlasKind.w * s));
    vec2 cell = vec2(mod(atlasCell.x, plantGrid.x), floor(atlasCell.x / plantGrid.x));
    vec2 at = (cell + mix(vec2(PLANT_EDGE), vec2(1. - PLANT_EDGE), vCell)) / plantGrid;
    gl_Position = vec4(at * 2. - 1., -vPoint.z * .3, 1.);
}`,Vt=`
uniform float side; // 0 skin, 1 normals
varying vec2 vCell;
varying vec3 vSide, vPoint;
PLANT_SPRAY
void main() {
    if (any(greaterThan(abs(vCell - .5), vec2(.5)))) discard;
    vec4 skin;
    if (vPlantLeaf < .5) {
        skin = vec4(plantGrain() * vPlantCard.w / 1.5, 1., 0., 1.);
    } else {
        vec4 spray = plantSpray();
        float facet = abs(normalize(cross(dFdx(vPoint), dFdy(vPoint))).z);
        float whole = max(max(spray.a, spray.g), max(spray.b, .01));
        if (whole * smoothstep(.06, .26, facet) < .5) discard;
        float leaf = smoothstep(.3, .8, spray.a / whole), bloom = saturate(spray.b / whole);
        float bright = mix(mix(1., mix(.42, 1.34, spray.r), leaf), .72 + .36 * spray.r, bloom);
        skin = vec4(bright * mix(.27, 1., vPlantCard.w) / 1.5, (1. - leaf) * (1. - bloom), bloom, 1.);
    }
    gl_FragColor = side < .5 ? skin : vec4(normalize(vSide) * .5 + .5, 1.);
}`;function Rt({renderer:e},{kinds:t,shape:a,cell:n,uniforms:r,cover:o,spray:l}){const s=be.length*Ae.length,i=Math.ceil(t.length*s/Me),d=()=>{const w=new ft(Me*n,i*n,{generateMipmaps:!0,minFilter:He,magFilter:Ye,stencilBuffer:!1});return w.texture.colorSpace=ut,w},c=[d(),d()],f=(4/n).toFixed(5),p=w=>w.replaceAll("PLANT_EDGE",f).replace("PLANT_COVER",o).replace("PLANT_SPRAY",l),h=new Fe(Me,i),v=new it({uniforms:{...r,plantGrid:{value:h},side:{value:0}},vertexShader:p(`#include <common>
`+Ot),fragmentShader:p(`#include <common>
`+Vt),side:ke}),g=new ct,S=new dt,F=t.map(({form:w})=>{const{array:P}=a(w).attributes.position;let M=0,C=0;for(let k=0;k<P.length;k+=3)M=Math.max(M,Math.hypot(P[k],P[k+2])),C=Math.max(C,P[k+1]);return[M*.92,C*.97]});for(const w of new Set(t.map(P=>P.form))){const P=new _e,{index:M,attributes:C}=a(w);P.setIndex(M);for(const[N,L]of Object.entries(C))P.setAttribute(N,L);const k={atlasCell:[],atlasKind:[],atlasBloom:[],atlasTop:[]};t.forEach((N,L)=>{N.form===w&&be.forEach((G,x)=>Ae.forEach((A,T)=>{k.atlasCell.push(L*s+x*Ae.length+T,G,A,x),k.atlasKind.push(N.turn,N.layer,N.width,F[L][0]*N.width),k.atlasBloom.push(...N.bloom),k.atlasTop.push(F[L][1])}))});for(const[N,L]of Object.entries(k))P.setAttribute(N,new pe(new Float32Array(L),N==="atlasTop"?1:4));P.instanceCount=k.atlasTop.length;const E=new de(P,v);E.frustumCulled=!1,g.add(E)}const y=new ue;function m(){const w=e.getRenderTarget(),P=e.getClearAlpha();e.getClearColor(y),e.setClearColor(0,0),c.forEach((M,C)=>{v.uniforms.side.value=C,e.setRenderTarget(M),e.clear(),e.render(g,S)}),e.setClearColor(y,P),e.setRenderTarget(w)}return{bake:m,bounds:F,edge:f,ready:()=>e.compileAsync(g,S),uniforms:{plantAtlas:{value:c[0].texture},plantAtlasSide:{value:c[1].texture},plantGrid:{value:h}}}}function nt(e,t){e.renderOrder=-2,t.renderOrder=-1}const Le=["plantAt","plantSize","plantLean","plantBloom","plantLook"];function Ut(e,{plants:t,kinds:a,shape:n,materials:r,mark:o,sharp:l,budget:s,uniforms:i}){const{camera:d}=e,{count:c,kind:f,plantAt:p,plantSize:h}=t,v=new Je,g=new Map;for(const L of new Set(a.map(G=>G.form))){const G=n(L),x=G.index.count/3,A=Math.min(Math.floor(s/x),a.reduce((D,K)=>D+(K.form===L?K.count:0),0));for(const D of Le)G.setAttribute(D,new pe(new Float32Array(A*4),4).setUsage(Ze));G.instanceCount=0;const[T,_]=[r.shade,r.cut].map(D=>new de(G,D));T.name=`Plants ${L}`,_.name=`Plants ${L} cut`,nt(_,T);for(const D of[T,_])D.frustumCulled=!1,D.receiveShadow=!0,D.visible=!1,D.userData.noPick=!0,v.add(D);g.set(L,{mesh:T,cut:_,geometry:G,triangles:x,room:A,used:0})}const S=a.map(({form:L})=>({bed:g.get(L),limit:tt[L].sides?l.tree:l.shrub})),F=new Float32Array(c),y=new Uint8Array(c),m=new Float32Array(c),w=new De,P=new De,M=new ht,C=new pt;let k=!0,E=0;function N(){d.updateMatrixWorld(),w.multiplyMatrices(d.projectionMatrix,d.matrixWorldInverse);const L=Math.round(e.stage.size.height*e.stage.fullRatio);if(!k&&E===L&&w.equals(P))return;k=!1,E=L,P.copy(w),M.setFromProjectionMatrix(w);const G=i.plantFloors.value,x=i.plantGrowth.value,A=d.matrixWorld.elements,[T,_,D]=[A[12],A[13],A[14]],K=d.projectionMatrix.elements[5]*L/2;for(let z=0;z<c;z++){const O=z*4,W=G[h[O+3]];if(F[z]=0,W.y<.5)continue;const I=Math.min(h[O]*x.x,h[O+2]),b=p[O],V=p[O+1]+W.x+I/2,R=p[O+2],Q=Math.hypot(b-T,V-_,R-D),j=K*I/Q/S[f[z]].limit*(y[z]?1.18:1);j<1||(C.center.set(b,V,R),C.radius=Math.max(I,h[O+1]*x.y)*.75,M.intersectsSphere(C)&&(F[z]=j))}let B=1;for(let z=0;z<40;z++,B*=1.12){let O=0;for(let W=0;W<c;W++)F[W]>=B&&(O+=S[f[W]].bed.triangles);if(O<=s)break}let H=!1;for(let z=0;z<c;z++){const O=F[z]>=B?1:0;O!==y[z]&&(y[z]=O,H=!0,O&&(m[z]=be[Math.floor(t.plantLean[z*4+2]*be.length)]+Math.atan2(T-p[z*4],D-p[z*4+2])))}if(H){for(const z of g.values())z.used=0;for(let z=0;z<c;z++){o.array[z]=0;const{bed:O}=S[f[z]];if(!(!y[z]||O.used===O.room)){o.array[z]=1;for(const W of Le){const I=t[W],{array:b}=O.geometry.attributes[W];for(let V=0;V<4;V++)b[O.used*4+V]=I[z*4+V]}O.geometry.attributes.plantAt.array[O.used*4+3]=m[z],O.used++}}o.needsUpdate=!0;for(const{mesh:z,cut:O,geometry:W,used:I}of g.values())if(z.visible=O.visible=I>0,W.instanceCount=I,I)for(const b of Le)W.attributes[b].needsUpdate=!0}}return{group:v,update:N,touch:()=>{k=!0}}}const Wt=["spring","summer","autumn","winter"],Kt={high:{leaf:512,cell:256,budget:44e3,detail:1.7,sharp:{tree:300,shrub:100}},low:{leaf:256,cell:128,budget:16e3,detail:.9,sharp:{tree:170,shrub:90}}},at=`
uniform vec4 plantSeason;
uniform vec3 plantGrowth;  // height, width, share of the sprays
uniform float plantKeep;   // leaves left on the plants that turn
float plantRank(float own, float variant) { return fract(own + variant * .377); }
float plantOpen(float rank, float leaf) { return leaf < .5 ? 1. : saturate((plantGrowth.z - rank) * 8. + 1.); }
vec4 plantCover(float rank, float turns, float bloom, float layer, float shade) {
    float keep = mix(1., plantKeep, turns) * (1. - .75 * turns * bloom);
    return vec4(layer, saturate((keep * 1.12 - fract(rank * 5.7)) * 9.), saturate((bloom * 1.12 - fract(rank * 3.3)) * 9.), shade);
}
`,Ce=`
uniform mediump sampler2DArray plantLeaves;
varying vec2 vPlantUv;
varying vec4 vPlantCard;
varying float vPlantLeaf;
float plantGrain() {
    return .75 + .4 * fract(sin(floor(vPlantUv.x * 9.) * 91.7 + floor(vPlantUv.y * 5.) * 47.1) * 437.5);
}
// red shade, green twigs, blue blossom, alpha leaves, all as they stand on this spray. Small
// copies of a cut-out lose their thin parts, so coverage rises with distance.
vec4 plantSpray() {
    vec4 t = texture(plantLeaves, vec3(vPlantUv, floor(vPlantCard.x + .5)));
    vec2 across = dFdx(vPlantUv) * PLANT_TEXELS, along = dFdy(vPlantUv) * PLANT_TEXELS;
    float level = max(0., .5 * log2(max(dot(across, across), dot(along, along)) + 1e-6));
    float bold = 1. + level * .1;
    t.a *= vPlantCard.y * bold;
    t.b *= vPlantCard.z * bold;
    t.g *= 1. + level * .55;
    return t;
}
`,ot=`
attribute vec4 plantAt;    // x, y, z, turn
attribute vec4 plantSize;  // height, width, room to the slab above, floor row
attribute vec4 plantLean;  // level shift of the top, seed, tone
attribute vec4 plantLook;  // turns in autumn, lit at night, freshness, own layer or -1
uniform vec2 plantFloors[PLANT_FLOORS]; // lift, shown
uniform vec4 plantWind;    // level direction, strength, time
float plantTall() { return min(plantSize.x * plantGrowth.x, plantSize.z); }
float plantWide() { return plantSize.y * plantGrowth.y; }
float plantVariant() { return floor(plantLean.z * PLANT_TURNS); }
// Level shift at a height from 0 to 1 by the lean of the plant and the wind.
vec2 plantShift(float at, float flutter) {
    vec2 shift = plantLean.xy * at * plantTall() / plantSize.x;
    if (plantWind.z > 0.) {
        float beat = plantWind.w * 1.7 + dot(plantAt.xz, plantWind.xy) * -.12 + plantLean.z * 1.5;
        float bend = (.6 + .4 * sin(beat)) * .05 * at * at + .012 * sin(beat * 3.1 + flutter * 6.3) * flutter;
        shift += plantWind.xy * plantWind.z * bend * plantTall();
    }
    return shift;
}
`,qe=at+`
attribute vec3 plantAnchor;
attribute vec2 plantUv;
attribute vec4 plantCard;  // layer, rank, shade, 0 bark or 1 leaf
attribute vec4 plantBloom; // share in flower for the four seasons
varying vec2 vPlantUv;
varying vec4 vPlantCard;
varying float vPlantLeaf;
`+ot+`
vec3 plantScale() { return vec3(plantWide(), plantTall(), plantWide()); }
vec3 plantTurn(vec3 p) {
    float c = cos(plantAt.w), s = sin(plantAt.w);
    return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
}
vec3 plantPoint() {
    vec2 storey = plantFloors[int(plantSize.w + .5)];
    if (storey.y < .5) return vec3(0., -9e3, 0.);
    float rank = plantRank(plantCard.y, plantVariant());
    vec3 p = plantTurn(mix(plantAnchor, position, plantOpen(rank, plantCard.w)) * plantScale());
    p.xz += plantShift(position.y, plantCard.w * plantUv.y * (.4 + .6 * rank));
    vPlantUv = plantUv;
    vPlantCard = plantCover(rank, plantLook.x, dot(plantBloom, plantSeason), plantLook.w < 0. ? plantCard.x : plantLook.w, plantCard.z);
    vPlantLeaf = plantCard.w;
    return p + plantAt.xyz + vec3(0., storey.x, 0.);
}
`,Ie=`
uniform vec3 plantGrowth;
attribute float plantKind, plantNear;
uniform vec2 plantKinds[PLANT_KINDS]; // radius to the width, top of the crown to the height
varying vec4 vFarAt;   // across, up in the lower and in the higher picture, share of the higher
varying vec4 vFarCell; // cells of the two pictures, level direction to the right
varying vec3 vFarLamp; // light, height in metres, 1 in the garden
`+ot+`
vec3 farEye;
float farRadius;
vec3 plantBoard() {
    vec2 storey = plantFloors[int(plantSize.w + .5)];
    #ifndef PLANT_SHADOW
        if (plantNear > .5) storey.y = 0.;
    #endif
    if (storey.y < .5) return vec3(0., -9e3, 0.);
    int kind = int(plantKind + .5);
    float tall = plantTall() * plantKinds[kind].y;
    farRadius = plantWide() * plantKinds[kind].x;
    vec3 root = plantAt.xyz + vec3(0., storey.x, 0.);
    #ifdef PLANT_SHADOW
        farEye = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    #else
        farEye = normalize(cameraPosition - root - vec3(0., tall * .5, 0.));
    #endif
    // Seen from below the quad stays upright.
    vec3 eye = normalize(vec3(farEye.x, max(farEye.y, 0.), farEye.z) + vec3(1e-4, 0., 0.));
    vec3 right = normalize(vec3(eye.z, 0., -eye.x));
    vec3 up = cross(eye, right);
    float rise = asin(min(eye.y, 1.));
    // Two neighbours of the pictures at 0, 30 and 60 degrees, both stretched to the height that
    // the plant has from here, with their roots on one point.
    float step = min(rise / .5236, 1.999);
    vec2 angles = (floor(step) + vec2(0., 1.)) * .5236;
    float top = tall * cos(rise) + farRadius * sin(rise);
    vec2 low = farRadius * sin(angles) * top / (tall * cos(angles) + farRadius * sin(angles));
    float down = max(low.x, low.y);
    float y = mix(-down, top, position.y);
    vec2 at = (y + low) / (top + low);
    vFarAt = vec4(position.x * .5 + .5, at, smoothstep(.43, .57, fract(step)));
    float cell = plantKind * 3. * PLANT_TURNS + plantVariant() * 3. + floor(step);
    vFarCell = vec4(cell, cell + 1., right.xz);
    vFarLamp = vec3(plantLook.y, max(0., y) / max(.3, cos(rise)), plantSize.w < .5 ? 1. : 0.);
    vec3 p = root + right * position.x * farRadius + up * y;
    p.xz += plantShift(saturate(y / top), 0.);
    return p;
}
`,$e=`
uniform sampler2D plantAtlas, plantAtlasSide;
uniform vec2 plantGrid;
varying vec4 vFarAt;
varying vec4 vFarCell;
varying vec3 vFarLamp;
vec4 farCell(sampler2D sheet, vec2 at, float cell, float level) {
    if (at.y < 0. || at.y > 1.) return vec4(0.);
    cell = floor(cell + .5);
    vec2 corner = vec2(mod(cell, plantGrid.x), floor(cell / plantGrid.x));
    return textureLod(sheet, (corner + mix(vec2(PLANT_EDGE), vec2(1. - PLANT_EDGE), at)) / plantGrid, level);
}
float farLevel() {
    vec2 across = dFdx(vFarAt.xy) * PLANT_CELL, along = dFdy(vFarAt.xy) * PLANT_CELL;
    return clamp(.5 * log2(max(dot(across, across), dot(along, along)) + 1e-6), 0., 4.5);
}
vec4 farSample(sampler2D sheet, float level) {
    vec4 one = vFarAt.w < .999 ? farCell(sheet, vFarAt.xy, vFarCell.x, level) : vec4(0.);
    vec4 two = vFarAt.w > .001 ? farCell(sheet, vFarAt.xz, vFarCell.y, level) : vec4(0.);
    return mix(one, two, vFarAt.w);
}
`,Bt=`
uniform vec3 plantEvergreen, plantDeciduous, plantFlower, plantFresh;
uniform float plantLate, plantSummer, towerEvening;
uniform vec3 plantBalconyLight, plantGardenLight, plantSky;
varying vec4 vPlantSkin; // tone, turns, freshness, seed
vec3 plantColour(float leaf, float wood, float bloom, float bright) {
    float phase = saturate(vPlantSkin.w * 1.3 - .1);
    vec3 green = mix(plantEvergreen, plantFresh, .3 + vPlantSkin.z * .38 + .05 * vPlantSkin.x);
    // Not every tree turns on the same day.
    vec3 turning = mix(plantDeciduous, plantFresh, .55 * phase * plantLate);
    turning = mix(turning, plantEvergreen, .3 * plantSummer);
    vec3 own = mix(green, turning, vPlantSkin.y) * (1. + .06 * vPlantSkin.x);
    vec3 all = (own * leaf + vec3(.19, .155, .125) * wood + plantFlower * bloom) * bright;
    // The tone mapping drives bright greens toward neon.
    return mix(vec3(dot(all, vec3(.3, .6, .1))), all, .88);
}
// By day light comes into a crown from the whole sky and from leaf to leaf, far more than reaches one
// side of a wall. After dark garden spots at the foot of a tree and a faint wash from the balcony
// ceiling.
vec3 plantGlow(float lamp, float height, float garden, float up, float shade) {
    return plantSky * (.82 + .18 * up) + towerEvening * lamp * (garden > .5
        ? plantGardenLight * (.55 - .45 * up) * 3.4 / (1. + height * height * .1)
        : plantBalconyLight * (.34 + .3 * shade));
}
`;function jt(e,t,{tier:a="high"}={}){const{leaf:n,cell:r,budget:o,detail:l,sharp:s}=Kt[a],{kinds:i,plants:d,creepers:c}=Dt(t,e),f=Object.fromEntries(["evergreen","deciduous","flower"].map(b=>[b,Wt.map(V=>e.color(`--scene-${V}-${b}`))])),p=e.units.floors.length+1,h={plantLeaves:{value:zt(n)},plantFloors:{value:Array.from({length:p},()=>new Fe(0,1))},plantSeason:{value:new Ge(0,1,0,0)},plantGrowth:{value:new ze(1,1,1)},plantKeep:{value:1},plantLate:{value:0},plantSummer:{value:1},plantWind:{value:new Ge(0,0,0,0)},plantSun:{value:new ze(0,1,0)},plantEvergreen:{value:new ue},plantDeciduous:{value:new ue},plantFlower:{value:new ue},plantFresh:{value:e.color("--scene-summer-deciduous")},plantBalconyLight:{value:e.color("--scene-balcony")},plantGardenLight:{value:e.color("--scene-garden")},plantSky:{value:new ue},towerEvening:e.light.uniforms.towerEvening},v=new Map,g=b=>v.get(b)??v.set(b,je(b,l)).get(b),S=Rt(e,{kinds:i,shape:g,cell:r,uniforms:h,cover:at,spray:Ce.replaceAll("PLANT_TEXELS",n.toFixed(1))});Object.assign(h,S.uniforms,{plantKinds:{value:S.bounds.map(b=>new Fe(...b))}});const F=b=>b.replaceAll("PLANT_FLOORS",p).replaceAll("PLANT_KINDS",i.length).replaceAll("PLANT_TURNS",be.length.toFixed(1)).replaceAll("PLANT_TEXELS",n.toFixed(1)).replaceAll("PLANT_CELL",r.toFixed(1)).replaceAll("PLANT_EDGE",S.edge),y={blending:yt,blendSrc:Oe,blendDst:Ve,blendSrcAlpha:Ve,blendDstAlpha:Oe},m={cut:{alphaTest:.5,alphaToCoverage:!0,colorWrite:!1},shade:{depthFunc:gt,depthWrite:!1},body:{},edge:{depthFunc:bt,depthWrite:!1,blendSrc:wt,blendDst:vt}};function w(b,{vertex:V,begin:R,fragment:Q,colour:j,normal:te,glow:oe},fe){const ie=new mt({side:ke,...y,...m[fe]});return ie.name=b,e.extendMaterial(ie,fe?`${b} ${fe}`:b,Y=>{Object.assign(Y.uniforms,h),Y.vertexShader=`invariant gl_Position;
`+Y.vertexShader.replace("#include <common>",F(`#include <common>
uniform vec3 plantSun;
varying vec4 vPlantSkin;
`+V)).replace("#include <beginnormal_vertex>",R.normal).replace("#include <begin_vertex>",R.point+`
vPlantSkin = vec4(plantLean.w, plantLook.x, plantLook.z, plantLean.z);`).replace("#include <project_vertex>",`#include <project_vertex>
`+(R.project??"")).replace("#include <shadowmap_vertex>",`#ifdef USE_SHADOWMAP
worldPosition.xyz += plantSun * ${R.reach};
#endif
#include <shadowmap_vertex>`),Y.fragmentShader=Y.fragmentShader.replace("#include <common>",F(`#include <common>
`+Bt+Q+`float plantThin = 0.;
vec3 plantSide;
`)).replace("#include <map_fragment>",j).replace("#include <normal_fragment_begin>",te+`
vec3 nonPerturbedNormal = normal;`).replace("#include <emissivemap_fragment>",`totalEmissiveRadiance += diffuseColor.rgb * ${oe};`).replace("#include <shadowmap_pars_fragment>",Re.shadowmap_pars_fragment.replaceAll("SHADOWMAP_TYPE_PCF","SHADOWMAP_TYPE_NONE")).replace("#include <lights_lambert_pars_fragment>",Re.lights_lambert_pars_fragment.replace("float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",`
                        float facing = dot(geometryNormal, directLight.direction);
                        float against = saturate(-dot(geometryViewDir, directLight.direction));
                        float dotNL = saturate((facing + .35) / 1.35) + plantThin * (.08 + .8 * against * against * against) * saturate(.6 - facing * .5);`))}),fe==="cut"?e.extendMaterial(ie,"plants cut only",Y=>{Y.fragmentShader=Y.fragmentShader.replace("#include <alphatest_fragment>",`#include <alphatest_fragment>
gl_FragColor = vec4(0., 0., 0., diffuseColor.a);
return;`)}):e.sky.haze(ie,250,6e3),fe==="shade"&&e.extendMaterial(ie,"plants shade only",Y=>{Y.fragmentShader=Y.fragmentShader.replaceAll("if (diffuseColor.a < .5) discard;","")}),ie}const P={vertex:qe+`varying vec2 vNearLamp;
`,begin:{normal:"vec3 objectNormal = plantTurn(normal / plantScale());",point:`vec3 transformed = plantPoint();
vNearLamp = vec2(plantSize.w < .5 ? plantLook.y : -plantLook.y, position.y * plantTall());`,reach:"(plantWide() * .16)"},fragment:Ce+`varying vec2 vNearLamp;
`,colour:`
            float leaf = 0., wood = 1., bloom = 0., bright = plantGrain() * vPlantCard.w;
            if (vPlantLeaf > .5) {
                vec4 spray = plantSpray();
                // Sprays seen edge on would show as lines.
                vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
                float whole = max(max(spray.a, spray.g), max(spray.b, .01));
                diffuseColor.a = whole * smoothstep(.06, .26, abs(dot(facet, normalize(vViewPosition))));
                if (diffuseColor.a < .5) discard;
                leaf = smoothstep(.3, .8, spray.a / whole);
                bloom = saturate(spray.b / whole);
                bright = mix(mix(1., mix(.42, 1.34, spray.r), leaf), .72 + .36 * spray.r, bloom) * mix(.27, 1., vPlantCard.w);
                wood = (1. - leaf) * (1. - bloom);
                leaf *= 1. - bloom;
                plantThin = leaf * .75;
            }
            diffuseColor.rgb = plantColour(leaf, wood, bloom, bright);`,normal:"vec3 normal = normalize(vNormal);",glow:"plantGlow(abs(vNearLamp.x), vNearLamp.y, step(0., vNearLamp.x), (normal * mat3(viewMatrix)).y, vPlantCard.w)"},M={cut:w("plants",P,"cut"),shade:w("plants",P,"shade")},C=b=>w("plants far",{vertex:Ie,begin:{normal:"vec3 objectNormal = vec3(0., 1., 0.);",point:"vec3 transformed = plantBoard();",project:`
                vec4 front = projectionMatrix * (mvPosition + vec4((mat3(viewMatrix) * farEye) * farRadius * .7 * position.y, 0.));
                if (front.w > .1) gl_Position.z = front.z / front.w * gl_Position.w;`,reach:"farRadius"},fragment:$e,colour:`
            float level = farLevel();
            vec4 part = farSample(plantAtlas, level);
            diffuseColor.a = smoothstep(.28, .72, part.a * (1. + level * .16));
            if (${b==="body"?"diffuseColor.a < .97":"diffuseColor.a < .03 || diffuseColor.a >= .97"}) discard;
            part /= max(part.a, .02);
            float bright = part.r * 1.5, leaf = max(0., 1. - part.g - part.b);
            plantThin = leaf * .75;
            diffuseColor.rgb = plantColour(leaf, part.g, part.b, bright);
            vec4 side = farSample(plantAtlasSide, level);
            vec3 turned = side.xyz / max(side.a, .02) * 2. - 1.;
            plantSide = normalize(vec3(vFarCell.z * turned.x - vFarCell.w * turned.z, turned.y, vFarCell.w * turned.x + vFarCell.z * turned.z) + vec3(0., 1e-3, 0.));`,normal:"vec3 normal = normalize(mat3(viewMatrix) * plantSide);",glow:"plantGlow(vFarLamp.x, vFarLamp.y, vFarLamp.z, plantSide.y, saturate(bright))"},b);function k(b,V,R,Q,j){const te=new xt({depthPacking:St,side:ke});return e.extendMaterial(te,b,oe=>{Object.assign(oe.uniforms,h),oe.vertexShader=oe.vertexShader.replace("#include <common>",F(`#include <common>
#define PLANT_SHADOW
`+V)).replace("#include <begin_vertex>",`vec3 transformed = ${R};`),oe.fragmentShader=oe.fragmentShader.replace("#include <common>",F(`#include <common>
`+Q)).replace("#include <map_fragment>",j)}),te}const E=new Je;E.name="Plants";const N=new pe(new Float32Array(d.count),1).setUsage(Ze),L=Ut(e,{plants:d,kinds:i,shape:g,materials:M,mark:N,sharp:s,budget:o,uniforms:h});E.add(...L.group.children);const G=(b,V)=>{for(const R of["plantAt","plantSize","plantLean","plantBloom","plantLook"])b.setAttribute(R,new pe(V[R],4));return b.instanceCount=V.count,b},x=G(new _e,d);x.deleteAttribute("plantBloom"),x.setAttribute("position",new Xe([-1,0,0,1,0,0,-1,1,0,1,1,0],3)),x.setIndex([0,1,2,2,1,3]),x.setAttribute("plantKind",new pe(d.kind,1)),x.setAttribute("plantNear",N);const A=new de(x,C("body"));A.name="Plants far",A.renderOrder=1;const T=new de(x,C("edge"));T.name="Plants far edge",T.renderOrder=6,T.frustumCulled=!1,T.receiveShadow=!0,T.userData.noPick=!0,E.add(T),A.customDepthMaterial=k("plants far",Ie,"plantBoard()",$e,"diffuseColor.a = farSample(plantAtlas, farLevel()).a;");const _=new de(G(je("climber",Math.min(1,l)),c),M.shade);_.name="Plants climber";const D=new de(_.geometry,M.cut);D.name="Plants climber cut",nt(D,_),D.frustumCulled=!1,D.userData.noPick=!0,E.add(D),_.customDepthMaterial=k("plants",qe,"plantPoint()",Ce,`
        if (vPlantLeaf > .5) {
            vec4 spray = plantSpray();
            diffuseColor.a = max(max(spray.a, spray.g), spray.b);
        }`);for(const b of[A,_])b.frustumCulled=!1,b.receiveShadow=!0,b.castShadow=!0,b.userData.noPick=!0,E.add(b);const K=Pt(Ue.ambient);function B(){const{position:b,target:V}=e.light.sun;h.plantSun.value.subVectors(b,V.position).normalize(),At(h.plantSky.value,K,e.light.current).multiplyScalar(Mt(Ue.leaves,e.light.current))}e.on("light",B),B();let H=!1;e.on("restore",()=>{H=!1}),e.on("frame",()=>{!E.visible||!E.parent||(H||S.bake(),H=!0,L.update())});function z(b){h.plantSeason.value.fromArray(b);const V=(R,Q)=>{R.setRGB(0,0,0),Q.forEach((j,te)=>{R.r+=j.r*b[te],R.g+=j.g*b[te],R.b+=j.b*b[te]})};V(h.plantEvergreen.value,f.evergreen),V(h.plantDeciduous.value,f.deciduous),V(h.plantFlower.value,f.flower),h.plantKeep.value=b[0]+b[1]+b[2]*.88+b[3]*.25,h.plantLate.value=b[2],h.plantSummer.value=b[1],H=!1}function O({height:b,width:V,full:R}){h.plantGrowth.value.set(b,V,R),H=!1,L.touch()}function W(b,V,R){var j;const Q=b>0?e.units.indexOfFloor.get(b)+1:0;(j=h.plantFloors.value[Q])==null||j.set(V,R?1:0),L.touch()}return{group:E,uniforms:h,ready:()=>Promise.all([S.ready(),e.renderer.compileAsync(E,e.camera,e.scene)]),setSeason:z,setGrowth:O,setFloor:W,wind:h.plantWind.value}}const he=["spring","summer","autumn","winter"],qt={spring:"春",summer:"夏",autumn:"秋",winter:"冬"},ge={0:{height:.72,width:.62,full:.55},5:{height:1,width:1,full:.9},10:{height:1.2,width:1.3,full:1}},It=e=>he[Math.floor((Number(e.slice(5,7))+9)%12/3)],Qt={id:"seasons",install(e){const{state:t,ui:a,light:n,model:r,units:o}=e,l=new URLSearchParams(location.search).get("plants"),s=["low","high"].includes(l)?l:null,i=matchMedia("(pointer: coarse)").matches&&Math.min(screen.width,screen.height)<600,d=y=>he.includes(y)?y:void 0;t.define("seasonPick",{initial:"auto",url:"season",parse:d});const c=()=>t.get("seasonPick")==="auto"?It(n.date):t.get("seasonPick");t.define("season",{initial:c(),url:!1}),t.define("growth",{initial:5,parse:y=>y in ge?Number(y):void 0}),t.define("plants",{initial:!0,always:!!s,parse:y=>y!=="0",format:y=>y?s??"1":"0"});const f=Se([["auto","自動"],...he.map(y=>[y,qt[y]])],y=>t.set("seasonPick",y),{label:"季節"}),p=Se([[0,"交屋"],[5,"5 年"],[10,"10 年"]],y=>t.set("growth",y),{label:"成長"}),h=Se([[!0,"顯示"],[!1,"隱藏"]],y=>t.set("plants",y),{label:"植栽"}),v=(y,{el:m})=>Ne("div",{class:"season-line"},Ne("span",{class:"name"},y),m),g=a.panel({id:"seasons",title:"四季",content:[v("季節",f),v("成長",p),v("植栽",h)]});a.dock.add({id:"seasons",group:"scene",label:"四季",order:2,panel:g});let S=!1;function F(){S=!0,t.set("season",c()),S=!1}t.watch("seasonPick",y=>{f.set(y),F()}),t.watch("season",y=>S||t.set("seasonPick",y),{now:!1}),e.on("light",F),t.watch("growth",p.set),t.watch("plants",h.set),e.loadJson("plants.json").catch(y=>console.error(y)).then(y=>{const m=jt(e,y,{tier:s??(i?"low":"high")}),{group:w}=m,P=he.map(x=>+(x===t.get("season"))),M={...ge[t.get("growth")]};m.setSeason(P),m.setGrowth(M);const C={};function k(x,A){var K;(K=C[x])==null||K.call(C);const T=parseFloat(e.token("--light"))||0;let _=0,D=0;C[x]=e.animate(B=>(_=T?Math.min(1,_+B*1e3/T):1,A(_*_*(3-2*_)),w.visible&&(_===1||_-D>.24)&&(D=_,e.refreshShadows()),_<1))}t.watch("season",x=>{const A=[...P];k("season",T=>{for(let _=0;_<4;_++)P[_]=A[_]+(+(he[_]===x)-A[_])*T;m.setSeason(P)})},{now:!1}),t.watch("growth",x=>{const A={...M},T=ge[x]??ge[5];k("growth",_=>{for(const D in M)M[D]=A[D]+(T[D]-A[D])*_;m.setGrowth(M)})},{now:!1});function E(){const x=t.get("plants")&&!t.get("xray");w.visible!==x&&(w.visible=x,e.refreshShadows())}t.watch("plants",E),t.watch("xray",E);function N(){var A;const x=o.floors.some(({n:T})=>{var _;return T<0&&((_=r.floorState(T))==null?void 0:_.visible)});m.setFloor(0,0,!x&&((A=r.node("Site"))==null?void 0:A.visible)!==!1)}e.on("floor",({floor:x,lift:A,visible:T})=>{x>0?m.setFloor(x,A,T):N()});for(const{n:x}of o.floors){const A=x>0&&r.floorState(x);A&&m.setFloor(x,A.lift,A.visible)}N();let L=null;const{wind:G}=m;t.watch("wind",x=>{L==null||L(),L=null;const A={winter:55,summer:215}[x];A!==void 0&&(G.x=-Math.sin(A*Math.PI/180),G.y=Math.cos(A*Math.PI/180)),L=e.animate(T=>(G.z=Math.max(0,Math.min(1,G.z+(x?T:-T))),G.w+=T,!!x||G.z>0))}),m.ready().then(()=>{e.scene.add(w),e.refreshShadows(),e.emit("seasons:ready")})})}};export{Qt as default};
