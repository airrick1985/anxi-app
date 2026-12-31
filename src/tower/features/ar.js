import { button, h } from '../ui/dom.js';
import { qr } from '../ui/qr.js';
import { settings } from '../settings.js';
import { handheld } from './ar/device.js';
import { createOffer } from './ar/offer.js';
import './ar.css';

// The way to the model on the visitor's own table: a code on the screen of the stand, the key
// itself on a phone. The state `ar` says whether the card is up.
export default {
    id: 'ar',
    install(app) {
        const { meta, state, ui } = app;
        state.define('ar', { initial: false });
        const close = () => state.set('ar', false);
        const inHand = handheld && !settings.kiosk;

        const card = h('div', { class: 'ar-card', role: 'dialog', 'aria-label': '放到桌上' });
        const sheet = h('div', { class: 'overlay ar-sheet', hidden: true, onclick: (event) => { if (event.target === sheet) close(); } },
            card, button('關閉', close, { class: 'key ar-close' }));
        ui.host.append(sheet);
        let made = false;
        function make() {
            made = true;
            if (inHand) return card.append(createOffer(meta));
            const target = new URL(meta.shareBase ?? location.origin + location.pathname);
            target.search = '?ar=1';
            const code = h('div', { class: 'ar-code', role: 'img', 'aria-label': 'QR Code', 'data-link': target.href });
            code.innerHTML = qr(target.href);
            card.append(code, h('p', {}, '掃碼，用手機把模型放上桌'));
        }

        const key = ui.dock.add({
            id: 'ar',
            group: 'show',
            label: '擺放',
            icon: 'M12 3l7 3.5v7L12 17l-7-3.5v-7zM5 6.5l7 3.5 7-3.5M12 10v7M2 17l10 5 10-5',
            order: 5,
            onclick: () => state.set('ar', !state.get('ar')),
        });
        // Before anything else that Escape would end.
        app.shortcut('Escape', () => (state.get('ar') && !ui.hidden ? close() : false));
        state.watch('ar', (on) => {
            if (on && !made) make();
            sheet.hidden = !on;
            key.setActive(on);
        });
    },
};
