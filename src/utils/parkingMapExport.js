// 車位圖匯出圖片／PDF（ParkingCanvas）：與列印共用同一份版面 HTML
import { downloadBlob, exportPdf } from '@/utils/salesDrawing/exportDrawing';

// 輸出長邊上限：手機瀏覽器的 canvas 約 1600 萬像素，超過會變成空白
const MAX_SIDE = 4096;

// 底圖先讀成本機網址，畫到 canvas 才不會被跨網域限制擋下
async function toObjectUrl(url) {
  const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
  if (!response.ok) throw new Error(`底圖讀取失敗（${response.status}）`);
  return URL.createObjectURL(await response.blob());
}

/**
 * @param {object} options
 * @param {'png'|'jpeg'|'pdf'} options.format
 * @param {number} options.width 畫布寬
 * @param {number} options.height 畫布高
 * @param {string} [options.imageUrl] 底圖網址
 * @param {(imageSrc: string) => string} options.buildHtml 產生底圖與方塊的 HTML
 * @param {string} options.filename 檔名（不含副檔名）
 */
export async function exportParkingMap({ format, width, height, imageUrl, buildHtml, filename }) {
  const { default: html2canvas } = await import('html2canvas');
  const imageSrc = imageUrl ? await toObjectUrl(imageUrl) : '';
  // 在獨立的 iframe 裡排版，不受網站樣式與目前縮放影響
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;height:${height}px;border:0;`;
  try {
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0}</style></head>
<body><div id="map" style="position:relative;width:${width}px;height:${height}px;overflow:hidden;background:#fff;">${buildHtml(imageSrc)}</div></body></html>`;
    document.body.appendChild(frame);
    await loaded;
    const canvas = await html2canvas(frame.contentDocument.getElementById('map'), {
      scale: Math.min(2, MAX_SIDE / Math.max(width, height)),
      backgroundColor: '#ffffff',
      width,
      height,
      windowWidth: width,
      windowHeight: height,
      logging: false,
    });
    if (format === 'pdf') {
      await exportPdf(canvas.toDataURL('image/jpeg', 0.92), { pageSize: 'a3', width: canvas.width, height: canvas.height, filename: `${filename}.pdf` });
      return;
    }
    const blob = await new Promise(resolve => { canvas.toBlob(resolve, `image/${format}`, 0.92); });
    if (!blob) throw new Error('圖片產生失敗');
    downloadBlob(blob, `${filename}.${format === 'jpeg' ? 'jpg' : 'png'}`);
  } finally {
    frame.remove();
    if (imageSrc) URL.revokeObjectURL(imageSrc);
  }
}
