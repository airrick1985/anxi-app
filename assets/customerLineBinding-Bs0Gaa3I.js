import{Q as c}from"./browser-BgKfLM8-.js";import{bD as r}from"./main-DthwLAPD.js";import{s as d}from"./staffIdentity-CPYk441p.js";const b={none:{label:"未填表",tag:""},filled:{label:"已填未綁",tag:"mac-tag--orange"},bound:{label:"已綁定",tag:"mac-tag--green"},blocked:{label:"已封鎖",tag:"mac-tag--red"}},l={"qr-create":"產生 QR Code","qr-renew":"重新產生 QR Code",bind:"客戶綁定",unbind:"解除綁定","cancel-unbind":"退戶解除綁定",restore:"復原退戶，恢復綁定",block:"客戶封鎖官方帳號",unblock:"客戶解除封鎖",autofill:"客資卡自動帶入"};function h(t){const i=l[t.action]||t.action;return t.action==="autofill"&&t.detail?`${i}：${t.detail}`:t.action==="bind"?`${i}（${t.detail==="qr"?"QR Code":"表單"}）`:i}const w=t=>String((t==null?void 0:t.message)||t||"").replace(/^FirebaseError:\s*/,"")||"發生錯誤，請稍後再試";async function y(t,i,a={}){return r({action:t,projectId:i,...await d(),...a})}const v=(t,i)=>r({action:"formInvite",submissionId:t,token:i}),$=t=>r({action:"inviteInfo",code:t}),C=t=>`${window.location.origin}/#/bind/${t}`,m=(t,i=480)=>c.toDataURL(t,{errorCorrectionLevel:"M",margin:1,width:i});function I(t){return t?new Date(t).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:!1}):""}const e=t=>String(t??"").replace(/[&<>"']/g,i=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[i]);async function g({projectName:t,channelName:i,invites:a}){const o=await Promise.all(a.map(async n=>`
    <div class="card">
      <img src="${await m(n.url)}" alt="">
      <div class="info">
        <div class="project">${e(t)}</div>
        <div class="unit">${e(n.unitId)}</div>
        <div class="name">${e(n.maskedName)}</div>
        <div class="tip">手機掃描 QR Code<br>加入官方 LINE<br>「${e(i)}」<br>完成綁定</div>
      </div>
    </div>`)),s=[];for(let n=0;n<o.length;n+=8)s.push(`<section>${o.slice(n,n+8).join("")}</section>`);return`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${e(t)} 官方 LINE 綁定</title><style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif; }
    section { display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 68mm; width: 190mm; margin: 0 auto; break-after: page; }
    section:last-child { break-after: auto; }
    .card { display: flex; align-items: center; gap: 5mm; padding: 5mm; border: 0.2mm dashed #b5b5ba; overflow: hidden; }
    .card img { flex: none; width: 40mm; height: 40mm; }
    .info { min-width: 0; overflow-wrap: anywhere; }
    .project { font-size: 10pt; color: #6e6e73; }
    .unit { margin-top: 1mm; font-size: 17pt; font-weight: 700; line-height: 1.2; }
    .name { margin-top: 1mm; font-size: 12pt; }
    .tip { margin-top: 4mm; font-size: 9pt; line-height: 1.55; }
  </style></head><body>${s.join("")}</body></html>`}async function L(t){const i=window.open("","_blank");if(!i)throw new Error("瀏覽器擋下了列印視窗，請允許彈出視窗後再試");try{const a=await g(await t());i.document.open(),i.document.write(a),i.document.close(),await Promise.all([...i.document.images].map(o=>o.decode().catch(()=>{}))),i.focus(),i.print()}catch(a){throw i.close(),a}}export{b as B,w as a,C as b,h as c,m as d,I as e,v as f,$ as g,L as p,y as s};
