import { createShell } from '../ui/shell.js';
import { createBus } from './bus.js';
import { createContext } from './context.js';
import { boxed, tile } from './cull.js';
import { finishTower } from './finish.js';
import { createInput } from './input.js';
import { createLamp } from './lamp.js';
import { createLight } from './light.js';
import { extendMaterial, restoreMaterial } from './materials.js';
import { asset, loadJson, loadModel } from './model.js';
import { createModes } from './modes.js';
import { createPick } from './pick.js';
import { createSky } from './sky.js';
import { createStage } from './stage.js';
import { createState } from './state.js';
import { color, rgba, token } from './theme.js';
import { createUnits } from './units.js';
import { createView } from './view.js';

// Builds the viewer and hands every feature the same `app`. See ../README.md.
export async function createApp({ host, progress, features }) {
    const bus = createBus();
    // Share of the waiting time, roughly.
    const steps = { model: 0.66, city: 0.1, scene: 0.12, plants: 0.12 };
    const done = { model: 0, city: 0, scene: 0, plants: 0 };
    function report(step, part) {
        done[step] = Math.min(1, Math.max(done[step], part));
        let sum = 0;
        for (const name in steps) sum += steps[name] * done[name];
        progress(sum);
    }
    // The plants arrive last. The show goes on without them if need be.
    const plants = new Promise((resolve) => bus.on('seasons:ready', resolve));
    const meta = await loadJson('meta.json');
    const state = createState(bus);
    const stage = createStage(host, bus);
    const units = createUnits(meta);
    const lamp = createLamp(units, stage);
    const sky = createSky(stage.scene);
    const light = createLight({ stage, sky, lamp, state, bus, meta });
    const view = createView({ stage, state, bus, meta, units });
    const modes = createModes(bus);
    const loading = loadModel({ meta, stage, bus, units, lamp, light, sky, progress: (part) => report('model', part) });
    const [model, context] = await Promise.all([loading, createContext({ stage, sky, bus, units, meta, ready: loading })]);
    report('model', 1);
    report('city', 1);
    finishTower(model, { units, bus, moment: sky.moment });
    boxed(model.root);
    for (const [name, depth] of [['City', 4], ['Terrain', 3], ['Ground cover', 2]]) {
        const mesh = context.group?.getObjectByName(name);
        if (mesh) tile(mesh, depth);
    }
    const pick = createPick({ stage, model, units });
    const input = createInput({ stage, view, modes, bus, pick });
    const ui = createShell({ stage, view, modes, bus, input, credit: context.attribution, host: document.body });
    const { draw, animate, refreshShadows, capture, renderer, scene, camera, canvas } = stage;

    let isReady = false;
    // 'ready' also reaches a feature that asks after its own files have loaded.
    function on(name, fn) {
        if (name === 'ready' && isReady) queueMicrotask(fn);
        return bus.on(name, fn);
    }

    const app = {
        meta, units, model, context, sky, light, lamp, view, modes, state, ui, stage,
        renderer, scene, camera, canvas,
        draw, animate, refreshShadows, capture, pick,
        on,
        emit: bus.emit,
        shortcut: input.shortcut,
        asset, loadJson, color, rgba, token, extendMaterial, restoreMaterial,
    };
    for (const { id, install } of await features) {
        // One broken feature must not take the show down.
        try {
            install(app);
        } catch (error) {
            console.error(`Feature "${id}" failed`, error);
        }
    }
    const mark = () => ui.markView({ view: state.get('view'), cam: state.get('cam') });
    state.watch('view', mark);
    state.watch('cam', mark);
    ui.layout();
    await stage.start();
    isReady = true;
    bus.emit('ready');
    report('scene', 1);
    app.complete = Promise.race([plants, new Promise((resolve) => setTimeout(resolve, 8000))]).then(() => {
        report('plants', 1);
        return stage.settled();
    });
    // What was drawn on the graphics card for the hour, such as the shadows of the city.
    bus.on('restore', () => bus.emit('light', light.current));
    return app;
}
