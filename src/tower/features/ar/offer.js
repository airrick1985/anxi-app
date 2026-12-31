import { h } from '../../ui/dom.js';
import { inLine, placing } from './device.js';
import poster from './poster.jpg';
import './offer.css';

// Made by docs/local/taozhu-model/build/ar/table.py in the scale 1:200.
const files = import.meta.glob('../../taozhu/ar/table.*', { query: '?url', import: 'default', eager: true });
const label = '放到桌上';

// The viewers of the phones fetch the model themselves, so its address must be complete.
export function addresses(meta) {
    const base = meta.shareBase ?? location.href;
    const at = (type) => new URL(files[`../../taozhu/ar/table.${type}`], base).href;
    return { usdz: at('usdz'), glb: at('glb') };
}
// Google's viewer for Android. Where it is missing the phone comes back to the page.
export function viewerLink(meta) {
    const query = new URLSearchParams({ file: addresses(meta).glb, mode: 'ar_preferred', title: meta.name, resizable: 'true' });
    const back = new URL(meta.shareBase ?? location.href);
    back.search = '?ar=1';
    back.hash = '#no-ar';
    return `intent://arvr.google.com/scene-viewer/1.2?${query}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(back.href)};end;`;
}

// The picture and the key that puts the model on the table, or a line that says why not.
export function createOffer(meta) {
    const kind = placing();
    // Safari opens Quick Look at once only when a picture is the first thing inside the link.
    const picture = h('img', { src: poster, alt: '', width: 960, height: 960 });
    const links = {
        quicklook: () => ({ rel: 'ar', href: addresses(meta).usdz }),
        viewer: () => ({ href: viewerLink(meta) }),
    };
    if (links[kind]) return h('a', { class: 'offer', 'data-kind': kind, ...links[kind]() }, picture, h('span', { class: 'primary' }, label));
    if (kind === 'browser') {
        const here = new URL(meta.shareBase ?? location.href);
        here.search = '?ar=1&openExternalBrowser=1';
        // LINE knows the mark, other apps have a menu for it.
        if (inLine) return h('a', { class: 'offer', 'data-kind': kind, href: here.href }, picture, h('span', { class: 'primary' }, '用 Safari 開啟'));
        return h('div', { class: 'offer', 'data-kind': kind }, picture, h('p', {}, '請用 Safari 開啟'));
    }
    return h('div', { class: 'offer', 'data-kind': kind }, picture, h('p', {}, '這台裝置無法使用 AR'));
}
