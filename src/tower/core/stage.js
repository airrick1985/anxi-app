import * as T from 'three';
import { createQuality } from './quality.js';
import './shadow.js';

const query = new URLSearchParams(location.search);
export const touch = matchMedia('(pointer: coarse)').matches;
const phone = touch && Math.min(screen.width, screen.height) < 600;
// Pixels drawn per frame at most: a full 4K picture on a television or desktop.
const pixelBudget = phone ? 2.6e6 : touch ? 4.2e6 : 8.4e6;

// The renderer draws only when asked to: draw() for one picture, animate() while things move.
export function createStage(host, bus) {
    let renderer;
    try {
        renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (error) {
        throw Object.assign(new Error('WebGL 2 is not available', { cause: error }), { code: 'webgl' });
    }
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const canvas = renderer.domElement;
    host.append(canvas);
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(32, 1, 0.5, 6000);
    const size = { width: 1, height: 1 };

    const fixed = Number(query.get('dpr')) || 0;
    let adaptive = false; // not while the page loads, that is slow anywhere
    let fullRatio = 1; // pixels of the canvas per pixel of the page, when nothing moves
    // The canvas is empty after a change of size, so it is always drawn in the same task.
    const quality = createQuality((scale) => {
        renderer.setPixelRatio(fullRatio * scale);
        bus.emit('pixels', fullRatio * scale);
    }, () => render());

    const tasks = [];
    let queued = false;
    let wanted = false;
    let ready = false;
    let last = 0;

    function queue() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(tick);
    }
    function tick(now) {
        queued = false;
        const gap = last ? now - last : 0;
        const dt = gap ? Math.min(0.1, gap / 1000) : 1 / 60;
        if (tasks.length) wanted = true;
        for (let i = 0; i < tasks.length; i++) {
            if (tasks[i] && tasks[i](dt, now) === false) tasks[i] = null;
        }
        for (let i = tasks.length - 1; i >= 0; i--) if (!tasks[i]) tasks.splice(i, 1);
        if (wanted && ready) {
            wanted = false;
            if (tasks.length && adaptive) quality.moving(gap, now);
            render();
        }
        last = tasks.length ? now : 0;
        if (tasks.length) queue();
        else quality.still();
    }
    function render() {
        bus.emit('frame');
        renderer.render(scene, camera);
    }
    function draw() {
        wanted = true;
        queue();
    }
    // Calls fn(seconds since the last frame, timestamp) and draws a frame, again and again until
    // fn returns false or the returned function is called.
    function animate(fn) {
        tasks.push(fn);
        queue();
        return () => {
            const i = tasks.indexOf(fn);
            if (i >= 0) tasks[i] = null;
        };
    }
    function refreshShadows() {
        renderer.shadowMap.needsUpdate = true;
        draw();
    }
    function resize() {
        size.width = Math.max(1, host.clientWidth);
        size.height = Math.max(1, host.clientHeight);
        const limit = Math.sqrt(pixelBudget / (size.width * size.height));
        fullRatio = fixed || Math.min(2, devicePixelRatio, limit);
        renderer.setPixelRatio(fullRatio * quality.scale);
        renderer.setSize(size.width, size.height);
        camera.aspect = size.width / size.height;
        camera.updateProjectionMatrix();
        bus.emit('resize', size);
        // The canvas is empty after a change of size, so fill it before it is shown.
        if (ready) render();
    }
    // A picture of the scene alone, signed with the sources of the map data. The canvas must be
    // read in the same task as it is drawn.
    function capture(type = 'image/png', compression) {
        quality.full();
        render();
        const { width, height } = canvas;
        const picture = Object.assign(document.createElement('canvas'), { width, height });
        const context = picture.getContext('2d');
        context.drawImage(canvas, 0, 0);
        const text = Math.max(10, Math.round(Math.min(width / 110, height / 70)));
        Object.assign(context, {
            font: `${text}px system-ui, "PingFang TC", sans-serif`,
            textAlign: 'right',
            fillStyle: '#fff',
            shadowColor: '#000c',
            shadowBlur: text / 2,
        });
        [...stage.credit].reverse().forEach((line, i) => context.fillText(line, width - text, height - text * (1 + i * 1.5), width - 2 * text));
        return new Promise((resolve, reject) => {
            picture.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Capture failed'))), type, compression);
        });
    }
    async function start() {
        await renderer.compileAsync(scene, camera);
        ready = true;
        render();
    }
    // The graphics card may drop everything, after a crash of its driver for example. three.js sends
    // it all again, apart from pictures that were drawn there: who has one draws it anew on 'restore'.
    canvas.addEventListener('webglcontextlost', () => {
        ready = false;
        bus.emit('lost');
    });
    canvas.addEventListener('webglcontextrestored', async () => {
        bus.emit('restore');
        renderer.shadowMap.needsUpdate = true;
        await start();
        bus.emit('restored');
    });
    // Loading is over. Resolves once the present picture is on the screen.
    const settled = () => new Promise((resolve) => {
        draw();
        requestAnimationFrame(() => requestAnimationFrame(() => {
            adaptive = !fixed;
            resolve();
        }));
    });
    new ResizeObserver(resize).observe(host);
    resize();
    const stage = {
        renderer, scene, camera, canvas, size, draw, animate, refreshShadows, capture, start, settled,
        credit: [],
        get fullRatio() { return fullRatio; },
        get scale() { return quality.scale; }, // below 1 while a slow machine moves
    };
    return stage;
}
