import { guardPage, hidePointer, keepAwake } from './core/stand.js';
import { handheld } from './features/ar/device.js';
import { settings } from './settings.js';
import { cover } from './ui/cover.js';

guardPage();
hidePointer(settings.pointer);
if (settings.kiosk || settings.remote) keepAwake();

// One address, three pages. The remote and the phone of a visitor who wants the model on the
// table get theirs without fetching the model and three.js.
const pages = {
    remote: () => import('./features/remote/page.js'),
    ar: () => import('./features/ar/page.js'),
    viewer: () => import('./viewer.js'),
};
const onTable = new URLSearchParams(location.search).get('ar') === '1' && handheld && !settings.kiosk;
const ready = pages[settings.remote ? 'remote' : onTable ? 'ar' : 'viewer']().then(({ start }) => start());
// For tests and for the console: the app, once it is there.
window.__tower = { ready };
ready.then(
    (app) => { window.__tower = Object.assign(app, { ready }); },
    (error) => {
        console.error(error);
        cover.fail(error.code === 'webgl' ? '無法顯示 3D 畫面，請更新瀏覽器或開啟硬體加速' : '載入失敗，請檢查網路');
    },
);

// Without a boundary Vite would reload every page served on this port, not only this one.
if (import.meta.hot) {
    import.meta.hot.accept();
    import.meta.hot.on('vite:beforeUpdate', ({ updates }) => {
        if (updates.some(({ path }) => path.startsWith('/src/tower/') && !path.endsWith('.css'))) location.reload();
    });
}
