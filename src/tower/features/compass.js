import './compass.css';

const reach = 32;
const names = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];

// The needle keeps to true north. The scene has +X east and −Z north, so the heading comes
// from the camera itself and holds in every mode, also when it looks straight down.
export default {
    id: 'compass',
    install(app) {
        app.ui.end.insertAdjacentHTML(
            'beforeend',
            `<svg class="compass" viewBox="-46 -46 92 92" role="img">
                <circle r="45"/><circle class="rim" r="22"/>
                <g><path class="tip" d="M0-20 6.5 0h-13Z"/><path class="tail" d="M0 20 6.5 0h-13Z"/></g>
                <text>北</text><text>東</text><text>南</text><text>西</text>
            </svg>`,
        );
        const ring = app.ui.end.lastElementChild;
        const needle = ring.querySelector('g');
        const letters = [...ring.querySelectorAll('text')];
        let shown = null;

        app.on('frame', () => {
            // The camera never rolls: its right hand side is level, a quarter turn past the heading.
            const { x, y, z, w } = app.camera.quaternion;
            const heading = (Math.atan2(2 * (x * z - w * y), 1 - 2 * (y * y + z * z)) * 180) / Math.PI;
            const facing = (heading + 360) % 360;
            if (shown !== null && Math.abs(facing - shown) < 0.05) return;
            shown = facing;
            needle.setAttribute('transform', `rotate(${(-facing).toFixed(1)})`);
            letters.forEach((letter, i) => {
                const a = ((i * 90 - facing) * Math.PI) / 180;
                letter.setAttribute('x', (reach * Math.sin(a)).toFixed(1));
                letter.setAttribute('y', (-reach * Math.cos(a)).toFixed(1));
            });
            ring.setAttribute('aria-label', `指北針，畫面朝${names[Math.round(facing / 45) % 8]}`);
        });
    },
};
