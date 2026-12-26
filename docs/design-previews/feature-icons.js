// ANXI concept artwork. Coordinates are in a 64 × 64 square. No fonts or icon libraries.
const homeIcons = {
  userProfile: '個人資料', backupManagement: '資料庫管理', subscriptionManagement: '訂閱管理',
  UserManagement: '人員管理', subscriptionStatus: '訂閱查詢', messageCenter: '訊息中心',
  sendMessage: '發送訊息', inspectionSystem: '驗屋系統', quoteSystem: '報價系統',
  salesSystem: '銷控系統', customerSystem: '客資系統', designChangeSystem: '客變系統',
  inspectionTimetable: '驗屋預約', inspectionReportManager: '驗屋報告',
  ViewingReservation: '賞屋預約', myViewingReservation: '我的賞屋', smsMonitor: '簡訊監控',
  adminToolsCenter: '管理員工具', trialLeads: '試用留資', aiAssistantAdmin: 'AI 助理管理',
  customerCare: '簽約客戶管理', lineAi: 'LINE AI 助理', lineAiAdmin: 'LINE AI 管理',
  prospecting: '客戶開發', bookingTest: '預約頁測試'
}
const loginIcons = {
  loginPhone: '手機號碼', loginLock: '密碼', show: '顯示密碼', hide: '隱藏密碼',
  enter: '登入', recover: '忘記密碼', install: '建立 APP 捷徑',
  share: '分享', more: '更多選項', download: '安裝 APP'
}
const labels = {...homeIcons, ...loginIcons}
const styles = {
  A: ['建築線稿', '單色細線，保留開口與留白'],
  B: ['海灣雙色', '深藍剪影，湖綠標出重點'],
  C: ['透光琉璃', '漸層色片，前後交疊透光'],
  D: ['等角模型', '暖砂與岩藍，呈現立體厚度'],
  E: ['彩色貼紙', '粗邊亮色，帶一點手繪感']
}

const house = 'M7 27 29 8 51 27V50Q51 54 47 54H11Q7 54 7 50Z'
const sparkle = 'M30 17C32 26 34 29 43 31C34 33 32 36 30 45C28 36 26 33 17 31C26 29 28 26 30 17Z'
const bubble = 'M5 26C5 13 16 7 31 7C46 7 58 14 58 28C58 43 47 50 31 50L17 58L18 48Q5 44 5 30Z'
const tag = 'M6 32 31 7H51Q57 7 57 13V33L32 58Q30 60 27 57L6 36Q4 34 6 32Z'
const dollar = 'M33 27C26 21 17 31 27 34L31 35C42 38 33 49 25 43M29 22V25M29 45V48'
const head = 'M16 50C16 32 48 32 48 50Q48 53 45 53H19Q16 53 16 50Z'
const plane = 'M5 28 56 7Q59 6 58 10L43 55Q42 58 39 56L26 42L17 36L5 32Q2 30 5 28Z'
const key = 'M25 27A17 17 0 1 1 38 39L31 46H24V53H19L14 58H6V46Z'
const stroke = (d, color, width, extra='') =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" ${extra}/>`
const group = (transform, art) => `<g transform="${transform}">${art}</g>`
const disk = (x,y,r,paint) => `<circle cx="${x}" cy="${y}" r="${r}" ${paint}/>`
const rect = (x,y,w,h,r,paint) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${paint}/>`
const shape = (path,paint) => `<path d="${path}" ${paint}/>`
const fill = color => `fill="${color}"`
const gradient = (id, c1, c2, c3) =>
  `<linearGradient id="${id}" x1="0" x2=".65" y1="0" y2="1"><stop stop-color="${c1}"/><stop offset=".52" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></linearGradient>`

// Each column pairs a body, an accent and a light surface. The outline and
// sticker studies expose seams between parts. B uses solid cutouts instead.
const glassColors = [
  ['#67dfff','#3578ff','#3533af','#a9fff1','#29d9e7','#0288db'],
  ['#ba9fff','#8050f3','#3e279f','#ffb7ec','#ef62b2','#af2db6'],
  ['#59ead6','#00acaa','#006084','#dbff9a','#74e9ac','#14b5a8'],
  ['#ffb87c','#ff684e','#c62362','#ffef93','#ffbb30','#fb791b'],
  ['#93cdff','#6162f9','#33309c','#dea5ff','#ae65fa','#6144dc']
]
const stickerColors = [
  ['#7dbeff','#ffbb38','#e6f7ff'], ['#c0a2ff','#ff888b','#fff2d4'],
  ['#5fdab9','#ffcf44','#eaffec'], ['#ff946b','#ffdd5e','#fff4db'],
  ['#ffcc43','#60d6e7','#fff6e0']
]
const colorIndex = {
  salesSystem:0, quoteSystem:3, customerSystem:1, inspectionSystem:2, ViewingReservation:3,
  myViewingReservation:1, messageCenter:0, lineAi:2, lineAiAdmin:2, aiAssistantAdmin:4,
  designChangeSystem:0, loginLock:4, loginPhone:0, show:2, hide:2, recover:3, enter:0,
  UserManagement:4, trialLeads:3, customerCare:0, prospecting:2, inspectionTimetable:4,
  inspectionReportManager:3, adminToolsCenter:3, subscriptionManagement:1, backupManagement:0,
  userProfile:0, bookingTest:1, sendMessage:4, smsMonitor:2, install:1
}

function flatArt(id, style, uid) {
  const wire = style === 'A', solid = style === 'B', glass = style === 'C', sticker = style === 'E'
  const idx = colorIndex[id] ?? 0
  const palette = glassColors[idx]
  const ink = sticker ? '#252037' : '#172839'
  const navy = '#103351', lagoon = '#00b8aa'
  const [body,accent,light] = wire ? ['#fff','#fff','#fff'] :
    solid ? [navy,lagoon,'#d2f3ed'] :
    glass ? [`url(#${uid}b)`,`url(#${uid}a)`,`url(#${uid}l)`] : stickerColors[idx]
  const weight = wire ? 2.85 : sticker ? 3.9 : 4.1
  const paint = c => fill(c) + (wire || sticker ? ` stroke="${ink}" stroke-width="${weight}"` :
    glass ? ' stroke="#ffffff" stroke-opacity=".54" stroke-width="1.15"' : '')
  const p = (c,d) => shape(d,paint(c))
  const r = (c,x,y,w,h,rad) => rect(x,y,w,h,glass ? Math.min(rad*1.5,w/2,h/2) : rad,paint(c))
  const o = (c,x,y,rad) => disk(x,y,rad,paint(c))
  const dark = solid ? navy : glass ? palette[2] : ink
  const cut = wire || sticker ? ink : '#fff'
  const spot = glass ? palette[4] : solid ? lagoon : ink
  const line = (d,c=cut,w=weight) => stroke(d,c,w)
  const dot = (x,y,rad,c=cut) => disk(x,y,rad,fill(c))
  const tick = (x,y,w,h,c=cut) => rect(x,y,w,h,wire ? .8 : 1.5,fill(c))
  const back = (d) => glass ? group('rotate(-11 30 32) translate(0 -2)',d) : d
  const fg = art => glass ? `<g opacity=".87">${art}</g>` : art
  const hand = line('M43 32V39L48 42',cut,wire?2.9:3.6)
  const clock = () => fg(o(accent,43,39,15) + hand)
  const face = (y,x=33) => dot(x,y-5,5.6) + shape(`M${x-10} ${y+10}a10 8 0 0 1 20 0Z`,fill(cut))
  const strap = (d) => line(d,dark,wire ? 3.2 : 5)
  const pin = 'M11 26A21 21 0 1 1 53 26Q53 39 34 57Q32 59 30 57Q11 39 11 26Z'
  const art = {
    userProfile: () => line('M6 20V11Q6 7 10 7H17M47 7H54Q58 7 58 11V20M6 46V54Q6 58 10 58H14M50 58H54Q58 58 58 54V46',spot) +
      o(accent,32,21,10.5) + p(body,head),
    backupManagement: () => [0,1,2].map(i=>{
      const y = 35-i*12
      return p(i===1 ? accent : body,`M10 ${y}q22 -12 44 0v12c0 12 -44 12 -44 0Z`) +
        dot(44,y+12,2.2)
    }).join('') + `<ellipse cx="32" cy="12" rx="22" ry="7.5" ${paint(wire||sticker?light:accent)}/>`,
    subscriptionManagement: () => back(r(accent,8,9,43,32,5)) +
      fg(r(body,5,17,54,34,5) + line('M12 27H52M14 41H24') + dot(44,40,4,wire?ink:sticker?light:lagoon) + dot(50,40,4,cut)),
    UserManagement: () => o(accent,43,19,9) + p(accent,'M27 45C27 27 59 27 59 45V49H27Z') +
      (solid?disk(24,22,13,fill('#fff'))+stroke('M6 52C6 30 43 30 43 52','#fff',6):'') +
      o(body,23,23,10.5) + p(body,'M5 51C5 32 41 32 41 51V55H5Z'),
    subscriptionStatus: () => back(r(body,6,9,40,45,6)+line('M15 20H37M15 29H23M15 38H19')) +
      strap('M49 47L58 56') + fg(o(accent,39,38,13.5) + line('M33 38L37 42L45 34')),
    messageCenter: () => back(r(body,5,14,52,38,6)+line('M8 20L28 35Q31 37 34 35L54 20')) +
      fg(o(accent,50,15,9) + (wire?'':dot(50,15,3,'#fff'))),
    sendMessage: () => p(body,plane) + fg(p(accent,'M19 36 49 15 29 40 21 54Z')) +
      (wire?'':line('M21 35L48 16',cut,2.6)),
    inspectionSystem: () => back(p(body,house)+line('M14 28L29 15L43 27')+line('M18 48V35H26V44')) +
      strap('M51 49L59 57') + fg(o(accent,41,40,13) + line('M35 40L39 44L47 36')),
    quoteSystem: () => p(body,tag) + o(glass?light:accent,45,19,5.2) + line(dollar,cut,wire?3:4) +
      line('M46 18Q50 4 59 5',spot,wire?2.6:3.6),
    salesSystem: () => back(p(body,'M8 55V14L37 5V55Z') +
      [19,29,39].map(y=>tick(15,y,5,5)+tick(25,y,5,5)).join('')) +
      fg(p(accent,'M34 55V24L55 30V55Z') + line('M42 36H47M42 44H47')) + strap('M4 56H59') +
      (solid||glass?tick(24,28,7,7,spot):''),
    customerSystem: () => back(r(accent,14,7,41,50,5)) +
      fg(r(body,10,7,39,50,5) + face(31,31)) +
      [17,31,45].map(y=>line(`M5 ${y}H15`,spot,wire?3.3:4.8)).join(''),
    designChangeSystem: () => back(p(body,'M6 15Q6 8 13 8H46V45H13Q6 45 6 52Z') +
      line('M15 37V17H36V24M15 26H23V18') + p(light,'M13 45H31V56H13A5.5 5.5 0 0 1 13 45Z')) +
      fg(p(accent,'M56 21V56H23Z') + line('M48 41V49H41',cut,3.2)),
    inspectionTimetable: () => back(r(body,7,11,40,44,5)+r(accent,17,6,20,10,3)+line('M15 29L19 33L26 25M15 43H21')) +
      clock(),
    inspectionReportManager: () => p(body,'M11 11Q11 6 16 6H38L52 20V53Q52 58 47 58H16Q11 58 11 53Z') +
      p(accent,'M38 6V20H52Z') + line('M20 19H27M20 28H40M20 37H29M20 46H26') +
      line('M34 45L39 50L49 38',spot,wire?3.6:5),
    ViewingReservation: () => back(r(body,6,11,52,44,6) + line('M7 23H57',cut,wire?3:3.6)) +
      line('M18 6V16M46 6V16',spot,wire?3.5:5.7) +
      fg(p(accent,'M20 48V37L32 28L44 37V48Z') + line('M32 47V42',cut,3.5)),
    myViewingReservation: () => p(body,pin) +
      (wire?face(25,32):o(accent,32,25,15)+face(25,32)),
    smsMonitor: () => back(r(body,9,5,35,54,7) + line('M21 12H32M23 52H30')) +
      fg(p(accent,'M22 19H53Q59 19 59 25V38Q59 44 53 44H44L37 50V44H22Q17 44 17 39V25Q17 19 22 19Z') +
        line('M23 32H30L34 25L40 39L45 32H53',cut,wire?2.7:3.5)),
    adminToolsCenter: () => strap('M21 20V12Q21 9 25 9H39Q43 9 43 12V20') +
      r(body,6,20,52,35,5) + p(accent,'M5 24Q5 18 11 18H53Q59 18 59 24V32L32 38L5 32Z') +
      r(light,26,31,12,12,2) + line('M15 43V49M49 43V49',cut,3),
    trialLeads: () => back(r(body,7,12,40,43,5) + line('M16 22H33M16 31H25M16 44H22')) +
      fg(p(accent,'M27 46L30 35L50 7Q52 4 55 6L59 9Q61 11 59 14L39 41Z') + line('M47 14L54 19',cut,3)),
    aiAssistantAdmin: () => strap('M32 18V9M5 28V42M59 28V42') + o(accent,32,8,4.5) +
      r(body,10,17,44,36,10) + r(accent,16,23,32,18,7) + line('M25 30V34M39 30V34M28 47H36'),
    customerCare: () => back(p(body,'M9 6H47V52L42 56L37 52L32 56L27 52L22 56L17 52L13 56L9 52Z')+
      line('M17 16H38M17 25H29M15 43Q24 23 22 42Q26 34 30 39',cut,wire?2.8:3.5)) +
      fg(p(accent,'M40 40L37 58L46 53L53 58L52 39Z')+o(accent,46,34,11)+line('M41 34L45 38L51 31',cut,3)),
    lineAi: () => p(body,bubble) + p(accent,sparkle) + line('M52 5V17M46 11H58',spot,wire?3.25:4.6),
    lineAiAdmin: () => back(p(accent,'M18 12H52Q59 12 59 19V41Q59 48 52 48H50V56L39 48H18Z')) +
      fg(r(body,5,7,46,38,8) + line('M13 20H43M13 32H43',cut,wire?3:3.7) +
        o(accent,23,20,4.5)+o(accent,35,32,4.5)),
    prospecting: () => line('M40 40L56 56',dark,wire?4:8) + o(body,26,26,20) + face(26,26) +
      line('M50 6V20M43 13H57',spot,wire?3.2:4.8),
    bookingTest: () => back(r(body,5,9,50,40,6) + line('M6 22H53') + dot(14,16,2) + dot(22,16,2)) +
      fg(p(accent,'M35 29H46V37L56 51Q59 57 52 57H28Q22 57 25 51L35 37Z') +
        line('M32 46H49M32 29H49',cut,wire?3:3.5)+dot(39,51,1.8)),
    loginPhone: () => r(body,14,4,36,56,7) + r(light,19,11,26,36,3) +
      line('M29 53H35',cut,4) + line('M27 17H37',spot,3.5),
    loginLock: () => line('M18 27V20A14 14 0 0 1 46 20V27',dark,wire?3.7:6.5) +
      fg(r(body,8,24,48,34,7)+dot(32,38,5,glass?'#fff':spot)+line('M32 41V47',glass?'#fff':spot,4.7)),
    show: () => p(body,'M4 32Q15 13 32 13Q49 13 60 32Q49 51 32 51Q15 51 4 32Z') +
      o(accent,32,32,11) + dot(32,32,4),
    hide: () => p(body,'M4 32Q15 13 32 13Q49 13 60 32Q49 51 32 51Q15 51 4 32Z') +
      o(accent,32,32,11) + line('M10 10L54 54','#fff',9) + line('M10 10L54 54',dark,4.2),
    enter: () => p(body,'M25 6H50Q55 6 55 11V53Q55 58 50 58H25V49H45V15H25Z') +
      line('M6 32H34M23 21L34 32L23 43',spot,wire?4:6),
    recover: () => p(body,key) +
      o(accent,45,18,5.5),
    install: () => back(r(body,7,7,43,43,10) + line('M17 32V24L28 15L39 24V32H32V27H24V32Z',cut,3.7)) +
      fg(o(accent,45,45,14)+line('M38 45H52M45 38V52')),
    share: () => p(body,'M9 24H20V46H44V24H55V52Q55 57 50 57H14Q9 57 9 52Z') +
      line('M32 36V6M21 17L32 6L43 17',spot,wire?4:6),
    more: () => o(body,32,11,5.5)+o(accent,32,32,5.5)+o(body,32,53,5.5),
    download: () => r(body,5,9,54,36,5)+strap('M32 45V55M21 55H43')+
      line('M32 16V36M22 26L32 36L42 26',spot,wire?3.6:5.5)
  }
  const bits = art[id]()
  if (glass) {
    const defs = gradient(uid+'b',...palette.slice(0,3)) +
      gradient(uid+'a',...palette.slice(3,6)) + gradient(uid+'l','#fff','#f4fbff','#c5e6ff')
    return `<defs>${defs}</defs>` + bits
  }
  if (sticker) {
    const angle = [6,-6,-5,5,-7][idx]
    return group(`translate(32 32) rotate(${angle}) scale(.9) translate(-32 -32)`, bits)
  }
  return bits
}

// Oblique faces for thin objects. Buildings and free-standing models have
// individually drawn roof planes, shadow sides and recesses.
function modelArt(id) {
  const ink='#204059', blue='#376483', side='#7096aa', sky='#9fc4d2', ice='#d6edf1'
  const brass='#c26a2b', gold='#f4aa45', sun='#ffda82', sand='#ffedbd', ivory='#fffaf0'
  const P=(c,d) => shape(d,fill(c))
  const R=(c,x,y,w,h,rad=2) => rect(x,y,w,h,rad,fill(c))
  const O=(c,x,y,rad) => disk(x,y,rad,fill(c))
  const L=(c,d,w=4) => stroke(d,c,w)
  const oval=(c,x,y,w,h) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${c}"/>`
  const slab=(face,depth=6) => {
    let layers=''
    for(let i=depth;i>=1;i--) layers+=group(`translate(${i} ${-i})`,face)
    return layers
  }
  function object(path, color=blue, edge=ink, depth=6) {
    return slab(P(edge,path),depth)+P(color,path)
  }
  function plate(x,y,w,h,rad,color=blue,edge=ink,depth=6){
    return slab(R(edge,x,y,w,h,rad),depth)+R(color,x,y,w,h,rad)
  }
  const coin=(x,y,rad,color=gold,edge=brass) => slab(O(edge,x,y,rad),4)+O(color,x,y,rad)
  const front = bits=>group('matrix(.84 .32 0 .79 2 0)',bits)
  const portrait = (x,y) => group(`translate(${x} ${y})`,O(ivory,0,-6,6)+P(ivory,'M-11 10C-11 -2 11 -2 11 10Z'))
  const booklet = (art) => front(plate(9,9,43,46,4)+art)
  const standing = (x,y,scale,c1,c2) => group(`translate(${x} ${y}) scale(${scale})`,
    P(c1,'M-17 4Q-17 -12 0 -12Q17 -12 17 4V11Q0 24 -17 11Z') +
    P(c2,'M8 -11Q17 -7 17 4V11Q12 15 5 16Q12 3 8 -11Z') +
    O(brass,1,-21,11)+O(sun,-1,-23,10))
  const lens = (x,y,scale,mark) => group(`translate(${x} ${y}) scale(${scale})`,
    L(ink,'M9 10L21 22',7)+coin(0,0,15)+O(sand,0,0,11)+mark)
  const cabin = P(sand,'M6 26L20 16L34 36V56L6 45Z')+
    P(brass,'M34 36L56 25V45L34 56Z') + P(blue,'M2 28L18 9L40 2L61 25L36 38L18 17L7 31Z')+
    P(ink,'M18 9L39 35L61 25L61 29L37 42L18 17L7 31L2 28Z')+
    P(side,'M2 28L18 9L40 2L20 12Z')+P(gold,'M14 48V31L23 35V52Z')+P(brass,'M14 48V31L17 32V49Z')
  const models = {
    userProfile: () => oval(sky,31,48,25,11) + oval(ice,31,45,25,11) + standing(31,36,1,blue,ink),
    backupManagement: () => [0,1,2].map(i=>{
      const y=40-14*i
      return P(i===1?brass:ink,`M10 ${y}h44v10c0 12 -44 12 -44 0Z`)+
        P(i===1?gold:blue,`M10 ${y}h30v18q-23 3 -30 -8Z`)+
        oval(i===1?sun:sky,32,y,22,9)+O(ivory,43,y+11,1.8)
    }).join('')+oval(ice,32,12,13,4.8),
    subscriptionManagement: () => front(plate(13,8,44,34,4,gold,brass)+plate(2,20,51,34,4)+
      R(sky,2,28,51,6,0)+R(ivory,9,43,13,4)+O(gold,38,43,5)+O(sun,44,43,5)),
    UserManagement: () => standing(42,32,.82,sky,side)+standing(21,43,.89,blue,ink),
    subscriptionStatus: () => booklet(L(ice,'M18 20H41M18 30H33M18 40H23')) +
      lens(41,39,.87,L(ink,'M-5 0L-1 4L6 -4',3.5)),
    messageCenter: () => front(plate(3,15,52,36,4)+P(ink,'M3 17L29 42L55 17Z')+
      P(sky,'M3 15L29 36L55 15Z')+coin(48,16,10)+O(sun,46,14,4)),
    sendMessage: () => P(ink,'M4 31L59 6L45 53L39 57L25 41L19 51L18 40L4 35Z')+
      P(sky,'M4 31L59 6L20 38Z')+P(brass,'M20 38L59 6L25 41L19 51Z')+
      P(blue,'M27 39L59 6L45 53Z')+P(sun,'M20 38L59 6L27 39L19 51Z'),
    inspectionSystem: () => cabin + lens(43,43,.79,L(ink,'M-5 0L-1 4L6 -4',3.5)),
    quoteSystem: () => group('matrix(.84 .24 -.12 .79 8 3)',object(tag,gold,brass)+
      O(brass,45,19,6)+O(ink,46,18,4)+L(ink,dollar,4.5)+L(blue,'M46 18Q52 0 60 4',4)),
    salesSystem: () => P(ice,'M2 45L29 33L62 47L35 61Z')+
      P(ink,'M6 12L25 20V56L6 46Z')+P(blue,'M25 20L44 11V46L25 56Z')+
      P(sky,'M6 12L25 3L44 11L25 20Z')+P(blue,'M14 12L25 7L36 11L25 16Z')+
      [0,9,18].map(y=>group('translate(0 '+y+')',P(ice,'M10 20L14 22V26L10 24ZM17 23L21 25V29L17 27ZM29 24L33 22V26L29 28ZM36 21L40 19V23L36 25Z'))).join('')+
      P(brass,'M32 30L46 37V57L32 50Z')+P(gold,'M46 37L60 30V50L46 57Z')+
      P(sun,'M32 30L46 23L60 30L46 37Z')+P(ivory,'M50 41L56 38V42L50 45ZM50 48L56 45V49L50 52Z'),
    customerSystem: () => front(plate(12,6,42,50,4,gold,brass,5)+plate(8,9,41,50,4,blue,ice,4)+
      portrait(30,33)+[18,33,48].map(y=>L(sun,`M4 ${y}q0 -6 10 -3`,4.8)).join('')),
    designChangeSystem: () => P(ink,'M2 30L34 12L62 27V32L30 52L2 36Z')+P(blue,'M2 30L34 12L62 27L30 48Z')+
      L(ice,'M13 31L35 19L46 25M25 25L35 31L25 37',2.6)+
      P(sky,'M3 31Q2 24 8 19L32 5Q42 3 41 13L11 30Z')+O(blue,9,27,6)+O(ink,9,27,3)+
      P(brass,'M22 50L53 27V44L22 55Z')+P(gold,'M22 50L53 27V40Z')+P(ivory,'M38 42L49 34V39Z'),
    inspectionTimetable: () => booklet(plate(20,5,20,10,2,gold,brass,3)+L(ice,'M16 28L20 32L27 23M16 42H24'))+
      coin(43,43,14)+O(sand,43,43,10.5)+L(ink,'M43 37V44L48 46',3.2),
    inspectionReportManager: () => front(object('M11 8H39L52 21V56H11Z')+
      P(sky,'M39 8V21H52Z') + L(ice,'M20 19H28M20 28H41M20 37H30M20 46H25')+
      L(sun,'M32 45L37 50L47 37',5)),
    ViewingReservation: () => front(P(ink,'M52 14L68 36L52 53Z')+plate(5,12,49,44,3,ice,side,5)+
      R(blue,5,12,49,13,2)+L(gold,'M16 7V17M42 7V17',5)+P(brass,'M18 49V38L29 29L41 38V49Z')+
      L(blue,'M16 39L29 28L43 39',3.4)+R(sun,27,41,5,8,0)),
    myViewingReservation: () => oval(sky,32,55,18,6)+oval(ice,32,54,12,3)+
      group('translate(3 6) scale(.88)',object('M9 25A21 21 0 1 1 51 25Q51 36 30 57Q9 36 9 25Z',gold,brass,5)+
        O(blue,30,24,15)+portrait(30,24)),
    smsMonitor: () => front(plate(8,6,35,54,5)+R(sky,12,13,27,38,2)+R(ivory,21,54,9,3))+
      object('M28 23H51Q55 23 55 27V41H42L34 48V41H24V27Z',gold,brass,4)+
      L(ink,'M29 33H33L36 28L41 37L45 32H50',2.6),
    adminToolsCenter: () => P(ink,'M4 24L37 36V58L4 45Z')+P(blue,'M37 36L59 24V46L37 58Z')+
      P(brass,'M4 18L37 30V40L4 28Z')+P(gold,'M37 30L59 18V28L37 40Z')+
      P(sun,'M4 18L26 7L59 18L37 30Z')+L(ink,'M22 15V8L39 14V21',4.3)+P(ice,'M16 29L24 32V42L16 39Z'),
    trialLeads: () => booklet(L(ice,'M17 21H40M17 31H31M17 42H25')) +
      P(brass,'M29 50L32 39L54 12L61 18L39 46Z')+P(gold,'M32 39L54 12L58 15L36 43Z')+
      P(sand,'M29 50L32 39L39 46Z')+L(ink,'M52 16L57 20',3),
    aiAssistantAdmin: () => L(ink,'M32 21V8',4)+O(gold,32,8,5)+
      P(ink,'M7 24L23 15L57 24V46L41 56L7 47Z')+P(sky,'M7 24L23 15L57 24L41 34Z')+
      P(blue,'M7 24L41 34V56L7 47Z')+P(ink,'M11 30L37 37V48L11 41Z')+
      L(sun,'M18 35V39M30 38V42',3.8)+O(brass,51,38,6)+O(sun,53,37,5),
    customerCare: () => booklet(L(ice,'M17 19H42M17 27H35M15 44Q24 24 22 42Q26 33 31 40',3.5))+
      P(brass,'M38 39L35 58L44 53L52 58L50 39Z')+coin(44,37,10)+O(sun,44,37,6),
    lineAi: () => front(object(bubble)+P(sun,sparkle)+L(gold,'M51 3V16M44 9H58',4)),
    lineAiAdmin: () => front(object('M17 13H55V47H51V56L40 47H17Z',gold,brass,4)+
      plate(4,9,43,36,6)+L(ice,'M11 21H40M11 33H40')+O(gold,20,21,5)+O(gold,31,33,5)),
    prospecting: () => lens(26,27,1.37,O(blue,0,0,11.5)+group('scale(.77)',portrait(0,0))) +
      L(brass,'M52 6V18M46 12H58'),
    bookingTest: () => front(plate(4,11,47,37,4)+R(sky,4,11,47,12)+O(ink,11,17,2)+O(ink,18,17,2))+
      object('M35 31H45V38L54 54Q55 57 52 57H28Q25 57 26 54L35 38Z',gold,brass,4)+
      L(sand,'M32 31H48M32 47H48',3.4),
    loginPhone: () => front(plate(13,5,35,54,5)+R(ice,17,12,27,36)+R(sun,26,52,9,3)),
    loginLock: () => front(L(ink,'M20 25V19A13 13 0 0 1 46 19V24',7)+
      L(side,'M17 27V21A13 13 0 0 1 43 21V27',5)+plate(7,25,46,31,5,gold,brass)+O(ink,30,38,5)+L(ink,'M30 42V48',4.5)),
    show: () => front(object('M2 34Q27 -4 56 34Q29 71 2 34Z')+coin(29,34,11)+O(ink,29,34,5)),
    hide: () => front(object('M2 34Q27 -4 56 34Q29 71 2 34Z')+coin(29,34,11)+O(ink,29,34,5)+L(ivory,'M9 12L49 54',6)),
    enter: () => front(object('M25 7H52V57H25V49H42V15H25Z')+L(gold,'M4 32H33M23 22L33 32L23 42',6)),
    recover: () => front(object(key,gold,brass,4)+O(ink,44,18,6)),
    install: () => front(plate(6,9,41,42,7)+P(ice,'M15 37V25L27 16L39 25V37Z')+R(blue,24,28,6,10))+
      coin(44,44,13)+L(ink,'M38 44H50M44 38V50',3.6),
    share: () => front(object('M9 24H18V46H41V24H51V56H9Z') + L(gold,'M30 36V7M19 18L30 7L41 18',6)),
    more: () => coin(29,14,6,blue,ink)+coin(29,33,6)+coin(29,52,6,blue,ink),
    download: () => front(L(ink,'M30 45V55M20 55H40',6)+plate(3,11,53,35,4)+L(sun,'M30 18V37M21 28L30 37L39 28',5))
  }
  return models[id]()
}

let serial = 0
function icon(style,id) {
  const uid = 'anxi' + (++serial)
  const art = style === 'D' ? modelArt(id) : flatArt(id,style,uid)
  return `<svg class="icon icon-${style}" data-icon="${id}" aria-hidden="true" viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">${art}</svg>`
}
