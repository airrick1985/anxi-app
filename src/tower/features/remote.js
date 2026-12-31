import { settings } from '../settings.js';
import { button, h } from '../ui/dom.js';
import { qr } from '../ui/qr.js';
import { createHost } from './remote/host.js';
import { claimRoom, newRoom } from './remote/room.js';
import { far, near } from './remote/transports/index.js';
import './remote/panel.css';

// Means this computer, wherever it is read.
const isHere = (host) => ['localhost', '127.0.0.1', '[::1]'].includes(host);

// This screen as seen from a tablet: a code that opens the remote for this screen and no other.
// The remote itself is remote/page.js, what the two say to each other remote/protocol.js.
export default {
    id: 'remote',
    install(app) {
        const { meta, ui } = app;
        let room = '';
        let host = null;
        let count = 0;
        let reached = false; // `far` is connected

        const code = h('div', { class: 'remote-code', role: 'img', 'aria-label': 'QR Code' });
        const label = h('p', { class: 'remote-label', 'aria-live': 'polite' });
        const here = button('開新視窗', openHere, { class: 'primary' });
        // Nobody can leave the show at a stand.
        here.hidden = settings.kiosk;
        const renew = button('更換條碼', async () => {
            renew.disabled = true;
            room = await newRoom(room);
            host.open(room);
            renew.disabled = false;
            render();
        }, { icon: 'reset' });
        const panel = ui.panel({ id: 'remote', title: '遙控', content: [code, label, here, renew], onopen: render });
        const key = ui.dock.add({ id: 'remote', group: 'show', label: '遙控', order: 6, panel });

        const relay = far && new URL(settings.relay, location.href);
        // Where a tablet finds the page.
        function address() {
            if (settings.remotePage) return settings.remotePage;
            if (isHere(location.hostname)) {
                // The relay of a laptop serves the page as well, see relay.mjs.
                if (relay?.protocol === 'ws:' && !isHere(relay.hostname)) return `http://${relay.host}${location.pathname}`;
                if (meta.shareBase) return meta.shareBase;
            }
            return location.origin + location.pathname;
        }
        function link() {
            const target = new URL(address(), location.href);
            target.searchParams.set('remote', room);
            const byHand = new URLSearchParams(location.search).get('relay');
            if (byHand) target.searchParams.set('relay', byHand);
            return target.href;
        }
        function render() {
            key.el.classList.toggle('remote-on', count > 0);
            if (!panel.isOpen || !room) return;
            const text = link();
            if (code.dataset.link !== text) {
                code.dataset.link = text;
                code.innerHTML = qr(text);
            }
            label.textContent = count ? `已連線 ${count} 台` : !far ? '平板連線未啟用' : isHere(relay.hostname) ? '平板連不到這個網址' : reached ? '平板掃描' : '連線中';
            label.classList.toggle('remote-on', count > 0);
        }
        function openHere() {
            const target = new URL(location.origin + location.pathname);
            target.searchParams.set('remote', room);
            target.searchParams.set('relay', '0');
            window.open(target, `remote-${room}`, 'popup,width=1180,height=820');
        }

        const ways = [near];
        if (far) {
            const reach = (on) => () => {
                reached = on;
                render();
            };
            ways.push((options) => far({ ...options, onopen: reach(true), onclose: reach(false) }));
        }
        app.on('ready', async () => {
            room = await claimRoom();
            host = createHost(app, { room, ways, onremotes: (now) => { count = now; render(); } });
            render();
        });
    },
};
