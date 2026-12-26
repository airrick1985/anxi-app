// LINE 選單圖片（2500×843，左右四格）；順序與 functions/customerCare/settings.js 的 MENU_TABS 相同
const FONT = '-apple-system, "PingFang TC", "Noto Sans TC", sans-serif';
const ITEMS = [
  { label: '繳款進度', color: '#0071E3', draw: (c) => { c.strokeRect(-130, -85, 260, 170); c.beginPath(); c.arc(0, 0, 42, 0, Math.PI * 2); c.stroke(); } },
  { label: '文件', color: '#6E56CF', draw: (c) => { c.beginPath(); c.moveTo(25, -120); c.lineTo(-90, -120); c.lineTo(-90, 115); c.lineTo(90, 115); c.lineTo(90, -55); c.closePath(); c.moveTo(25, -120); c.lineTo(25, -55); c.lineTo(90, -55); c.moveTo(-40, 10); c.lineTo(40, 10); c.moveTo(-40, 62); c.lineTo(40, 62); c.stroke(); } },
  { label: '我的預約', color: '#248A3D', draw: (c) => { c.strokeRect(-110, -90, 220, 200); c.beginPath(); c.moveTo(-110, -25); c.lineTo(110, -25); c.moveTo(-55, -120); c.lineTo(-55, -65); c.moveTo(55, -120); c.lineTo(55, -65); c.stroke(); } },
  { label: '提出問題', color: '#C93400', draw: (c) => { c.beginPath(); c.moveTo(-60, 80); c.lineTo(-120, 125); c.lineTo(-120, -90); c.lineTo(120, -90); c.lineTo(120, 80); c.closePath(); c.moveTo(-60, -30); c.lineTo(60, -30); c.moveTo(-60, 22); c.lineTo(25, 22); c.stroke(); } },
];

export function drawCareMenu(canvas) {
  const c = canvas.getContext('2d');
  const width = canvas.width / ITEMS.length;
  c.fillStyle = '#FFFFFF';
  c.fillRect(0, 0, canvas.width, canvas.height);
  ITEMS.forEach((item, i) => {
    const x = width * (i + 0.5);
    if (i) { c.fillStyle = '#E5E5EA'; c.fillRect(width * i - 2, 150, 4, canvas.height - 300); }
    c.save();
    c.translate(x, 330);
    Object.assign(c, { strokeStyle: item.color, lineWidth: 22, lineJoin: 'round', lineCap: 'round' });
    item.draw(c);
    c.restore();
    Object.assign(c, { fillStyle: '#1D1D1F', textAlign: 'center', textBaseline: 'middle', font: `600 100px ${FONT}` });
    c.fillText(item.label, x, 620);
  });
}
