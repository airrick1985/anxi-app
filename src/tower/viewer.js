import { createApp } from './core/app.js';
import { loadAllJson } from './core/model.js';
import { loadFeatures, loadRest } from './features/index.js';
import { settings } from './settings.js';
import { cover } from './ui/cover.js';

// The interactive model itself, see main.js for the other pages.
export async function start() {
    const app = await createApp({ host: document.querySelector('#stage'), progress: cover.progress, features: loadFeatures() });
    let timer = 0;
    app.on('lost', () => {
        cover.busy('正在恢復畫面');
        timer = setTimeout(() => cover.fail('畫面中斷'), 12e3);
    });
    app.on('restored', () => {
        clearTimeout(timer);
        cover.done();
    });
    app.complete.then(() => {
        cover.done();
        // From here on a stand can do without a network.
        if (settings.kiosk) app.stocked = Promise.all([loadAllJson(), loadRest()]);
    });
    return app;
}
