import QRCode from 'qrcode';

// A QR code as a drawing: qr(text, { quiet }) with so many free modules around it.
export function qr(text, { quiet = 4, level = 'M' } = {}) {
    const { size, data } = QRCode.create(text, { errorCorrectionLevel: level }).modules;
    let path = '';
    for (let row = 0; row < size; row++) {
        for (let from = 0; from < size; from++) {
            if (!data[row * size + from]) continue;
            let to = from;
            while (to < size && data[row * size + to]) to++;
            path += `M${from + quiet} ${row + quiet}h${to - from}v1h${from - to}z`;
            from = to;
        }
    }
    const box = size + 2 * quiet;
    return `<svg viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges" aria-hidden="true"><path d="${path}"/></svg>`;
}
