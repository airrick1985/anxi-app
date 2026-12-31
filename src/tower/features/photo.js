import { button, h, slider } from '../ui/dom.js';
import './photo.css';

const { atan, max, PI, round, tan } = Math;
// Full frame equivalent: the 36 mm side of the film lies along the longer edge of the screen.
const half = () => 18 / max(1, innerWidth / innerHeight);
const toFov = (mm) => (360 / PI) * atan(half() / mm);
const toFocal = (fov) => half() / tan((fov * PI) / 360);

export default {
    id: 'photo',
    install(app) {
        const { ui, view } = app;
        const lenses = [16, 35, 50, 85, 135];
        let focal = null;

        const keys = lenses.map((mm) => button(String(mm), () => setFocal(mm), { pressed: 'false', title: `${mm} mm` }));
        const range = slider({ min: 12, max: 300, label: '焦段', oninput: setFocal });
        const value = h('b', { class: 'photo-value' });
        const shutter = button('拍照', shoot, { icon: 'photo', class: 'key photo-shutter', title: '拍照（P）' });
        const bar = ui.bar({
            id: 'photo',
            label: '攝影',
            content: [
                h('div', { class: 'choice' }, keys),
                range.el,
                value,
                button('', () => setFocal(null), { icon: 'reset', title: '原始焦段' }),
                shutter,
            ],
            onopen: () => setFocal(focal),
            onclose() {
                focal = null;
                view.setLens(null);
            },
        });
        bar.link(ui.dock.add({ id: 'photo', group: 'show', label: '攝影', order: 3, onclick: () => bar.toggle() }));

        // Only the lens changes. The camera keeps its place, whoever is moving it.
        function setFocal(mm) {
            focal = mm;
            view.setLens(mm === null ? null : toFov(mm));
            const shown = mm ?? round(toFocal(app.camera.fov));
            range.set(shown);
            value.textContent = shown + ' mm';
            lenses.forEach((lens, i) => keys[i].setAttribute('aria-pressed', String(lens === shown)));
        }
        app.on('resize', () => {
            if (bar.isOpen) setFocal(focal);
        });

        async function shoot() {
            shutter.disabled = true;
            try {
                const image = await app.capture();
                const stamp = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/[:T]/g, '-');
                const link = h('a', { href: URL.createObjectURL(image), download: `${app.meta.name}_${stamp}_${value.textContent.replace(' ', '')}.png` });
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 30000);
                ui.toast(`已拍照　${app.canvas.width} × ${app.canvas.height}`);
            } catch (error) {
                console.error(error);
                ui.toast('拍照失敗，請再試一次', { icon: 'close' });
            } finally {
                shutter.disabled = false;
            }
        }
        app.shortcut('KeyP', () => (bar.isOpen ? void shoot() : false));
    },
};
