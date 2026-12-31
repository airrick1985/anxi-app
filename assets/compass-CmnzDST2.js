const u=["北","東北","東","東南","南","西南","西","西北"],m={id:"compass",install(e){e.ui.end.insertAdjacentHTML("beforeend",`<svg class="compass" viewBox="-46 -46 92 92" role="img">
                <circle r="45"/><circle class="rim" r="22"/>
                <g><path class="tip" d="M0-20 6.5 0h-13Z"/><path class="tail" d="M0 20 6.5 0h-13Z"/></g>
                <text>北</text><text>東</text><text>南</text><text>西</text>
            </svg>`);const s=e.ui.end.lastElementChild,i=s.querySelector("g"),l=[...s.querySelectorAll("text")];let a=null;e.on("frame",()=>{const{x:h,y:n,z:r,w:d}=e.camera.quaternion,t=(Math.atan2(2*(h*r-d*n),1-2*(n*n+r*r))*180/Math.PI+360)%360;a!==null&&Math.abs(t-a)<.05||(a=t,i.setAttribute("transform",`rotate(${(-t).toFixed(1)})`),l.forEach((c,x)=>{const o=(x*90-t)*Math.PI/180;c.setAttribute("x",(32*Math.sin(o)).toFixed(1)),c.setAttribute("y",(-32*Math.cos(o)).toFixed(1))}),s.setAttribute("aria-label",`指北針，畫面朝${u[Math.round(t/45)%8]}`))})}};export{m as default};
