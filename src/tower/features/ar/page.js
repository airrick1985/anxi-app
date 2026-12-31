import { loadJson } from '../../core/files.js';
import { cover } from '../../ui/cover.js';
import { h } from '../../ui/dom.js';
import { createOffer } from './offer.js';
import './page.css';

// What a phone gets that has scanned the code on the screen: the model for its table, without
// fetching the whole interactive model first.
export async function start() {
    const meta = await loadJson('meta.json');
    const full = new URL(location.href);
    full.searchParams.delete('ar');
    full.hash = '';
    document.body.append(
        h('main', { class: 'card ar-page' },
            h('h1', {}, meta.name),
            createOffer(meta),
            h('a', { class: 'key', href: full.href }, '看互動模型'),
        ),
        h('small', { class: 'dark badge ar-mark' }, '1：200 示意模型'),
    );
    cover.done();
    return { meta };
}
