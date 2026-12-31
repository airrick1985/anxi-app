import { settings } from '../settings.js';

// The sheet over the scene: the progress at first, later whatever keeps the picture from showing.
const sheet = document.querySelector('#loading');
const message = sheet.querySelector('p');
let timer = 0;

function show(text) {
    clearTimeout(timer);
    message.textContent = text;
    sheet.classList.remove('done', 'failed');
    if (!sheet.isConnected) document.body.append(sheet);
}
async function retry() {
    // Without a connection the browser would put its own error page here.
    const there = await fetch(location.href, { method: 'HEAD', cache: 'no-store' }).then(({ ok }) => ok, () => false);
    if (there) location.reload();
    else timer = setTimeout(retry, settings.retry * 1000);
}

export const cover = {
    progress(part) {
        sheet.style.setProperty('--fill', Math.round(part * 100) + '%');
        message.textContent = `載入中 ${Math.round(part * 100)}%`;
    },
    busy: show,
    done() {
        clearTimeout(timer);
        sheet.classList.add('done');
        timer = setTimeout(() => sheet.remove(), 800);
    },
    fail(text) {
        show(text);
        sheet.classList.add('failed');
        if (settings.kiosk) timer = setTimeout(retry, settings.retry * 1000);
    },
};
