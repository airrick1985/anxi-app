// 建案付款表 logo：轉 PNG 後上傳（銷控設定頁與 AI 助理共用）
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage';

/**
 * 將任意圖檔（png/jpg/webp/svg/gif）轉為 PNG Blob，最長邊限制 maxDim
 * （pdfkit 僅支援 PNG/JPEG，統一轉存 PNG）
 */
export function convertImageToPng(file, maxDim = 1200) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        // SVG 可能沒有內建尺寸，給預設值
        if (!width || !height) { width = 800; height = 400; }
        const scale = Math.min(1, maxDim / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          if (blob) resolve(blob);
          else reject(new Error('圖片轉換失敗'));
        }, 'image/png');
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('無法讀取圖片檔案'));
    };
    img.src = url;
  });
}

export async function uploadPaymentLogo(projectId, blob) {
  const logoPath = `projects/${projectId}/paymentDoc/logo_${Date.now()}.png`;
  const imageRef = ref(getStorage(), logoPath);
  await uploadBytes(imageRef, blob, { contentType: 'image/png' });
  return { logoUrl: await getDownloadURL(imageRef), logoPath };
}
