import QRCode from 'qrcode';
import { button, h } from '../ui/dom.js';
import { homeName, placeOf } from './sales/look.js';
import './share.css';

// Kept out of the link: only for the screen at the stand, not for the visitor's own phone.
const inside = ['live', 'price', 'dpr', 'tour', 'kiosk', 'attract', 'tourSpeed', 'voice', 'ar', 'remote', 'relay'];

export default {
    id: 'share',
    install(app) {
        const { meta, state, ui } = app;

        // The page as it is now, at an address that a phone can reach.
        function link() {
            const now = new URL(state.url());
            const target = new URL(meta.shareBase ?? location.origin + location.pathname, location.href);
            for (const [name, value] of now.searchParams) if (!inside.includes(name)) target.searchParams.set(name, value);
            // The phone flies to the home by itself, which suits its narrow screen better.
            if (state.get('unit') || state.get('compare')) {
                target.searchParams.delete('cam');
                target.searchParams.delete('view');
            }
            return target.href.replaceAll('%2C', ',').replaceAll('%3A', ':');
        }

        const code = h('div', { class: 'share-code', role: 'img', 'aria-label': 'QR Code' });
        const label = h('p', { class: 'share-label' });
        const copyKey = button('複製連結', copy, { icon: 'share', class: 'primary' });
        const panel = ui.panel({ id: 'share', title: '帶走我的家', content: [code, label, copyKey], onopen: render });
        ui.dock.add({ id: 'share', group: 'show', label: '分享', order: 4, panel });

        let shown = '';
        function render() {
            const place = placeOf(app, state.get('unit'));
            label.textContent = place ? `手機掃描　${homeName(app, place)}` : '手機掃描';
            const text = link();
            if (text === shown) return;
            shown = text;
            code.dataset.link = text;
            const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
            const { size, data } = modules;
            const quiet = 3;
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
            code.innerHTML = `<svg viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges" aria-hidden="true"><path d="${path}"/></svg>`;
        }
        let timer;
        app.on('state', () => {
            if (!panel.isOpen) return;
            clearTimeout(timer);
            timer = setTimeout(render, 300);
        });

        async function copy() {
            const text = link();
            try {
                await navigator.clipboard.writeText(text);
            } catch {
                // Without https the clipboard is only open to the old way.
                const field = h('textarea', { class: 'share-field', readonly: true });
                field.value = text;
                panel.el.append(field);
                field.select();
                const done = document.execCommand('copy');
                field.remove();
                if (!done) {
                    ui.toast('無法複製', { icon: 'close' });
                    return;
                }
            }
            ui.toast('已複製連結');
        }
    },
};
