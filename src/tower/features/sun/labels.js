const { hypot, max, min, sign, tan, PI } = Math;

// The hours of every home on the side of the building that is seen. Where the storeys are closer
// together than the text is high, only the chosen home keeps its label.
export function createLabels(app) {
    const { camera, model, stage, state, ui, units } = app;
    const homes = [];
    for (const { n, y, h: tall, units: present = [] } of units.floors) {
        for (const unitId of present) {
            const { x, z } = units.center(unitId, n);
            const outline = Float32Array.from(units.outline(unitId, n).flatMap((p) => [p.x - x, p.z - z]));
            homes.push({ key: n + unitId, floor: n, x, z, y: y - units.slab + tall / 2, tall, outline, note: null, text: '' });
        }
    }
    const middle = homes.reduce((sum, { y }) => sum + y / homes.length, 0);
    let on = false;
    let row = 16; // pixels that one label needs

    // Metres from the middle of a home to its edge in the level direction [dx, dz].
    function reach({ outline }, dx, dz) {
        let far = 0;
        for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
            const ex = outline[i] - outline[j];
            const ez = outline[i + 1] - outline[j + 1];
            const cross = dx * ez - dz * ex;
            if (Math.abs(cross) < 1e-6) continue;
            const t = (outline[j] * ez - outline[j + 1] * ex) / cross;
            const s = (outline[j] * dz - outline[j + 1] * dx) / cross;
            if (s >= 0 && s <= 1 && t > far) far = t;
        }
        return far;
    }
    function place() {
        if (!on) return;
        const eye = camera.position;
        const { height } = stage.size;
        const back = hypot(eye.x, eye.z) || 1;
        const scale = height / 2 / tan((camera.fov * PI) / 360) / max(1, hypot(back, eye.y - middle));
        const chosen = state.get('unit');
        let moved = false;
        for (const home of homes) {
            const { note, x, z } = home;
            const out = hypot(x, z) || 1;
            const facing = (eye.x * x + eye.z * z) / (back * out);
            // In the middle of its front. A home that turns away keeps its label on the edge
            // that still shows beside the building.
            const front = max(0, min(1, (facing + 0.6) / 0.6));
            const beside = sign(eye.x * z - eye.z * x) * (1 - front);
            let dx = (eye.x * front - eye.z * beside) / back;
            let dz = (eye.z * front + eye.x * beside) / back;
            const long = hypot(dx, dz);
            dx /= long;
            dz /= long;
            const way = reach(home, dx, dz) + 0.6;
            const px = x + dx * way;
            const pz = z + dz * way;
            const visible = facing > -0.7 && (home.key === chosen || home.tall * scale > row);
            if (note.visible !== visible || hypot(note.position.x - px, note.position.z - pz) > 0.05) moved = true;
            note.visible = visible;
            note.position.set(px, home.y + (model.floorState(home.floor)?.lift ?? 0), pz);
        }
        // Labels are put on screen before this runs, so a move shows in the next picture.
        if (moved) app.draw();
    }
    function measure() {
        if (on) row = parseFloat(getComputedStyle(homes[0].note.el).fontSize) * 1.35;
    }
    app.on('frame', place);
    app.on('resize', measure);

    function mark() {
        if (!on) return;
        const chosen = state.get('unit');
        for (const { key, note, text } of homes) {
            note.el.classList.toggle('chosen', key === chosen);
            note.el.textContent = key === chosen && Number(text) >= 0 ? `${text} 小時` : text;
        }
        app.draw();
    }
    return {
        homes, mark,
        // textOf(key) → '6.5'
        show(textOf) {
            for (const home of homes) {
                home.note ??= ui.label('', [home.x, home.y, home.z], { class: 'sun-note' });
                home.text = textOf(home.key);
            }
            on = true;
            measure();
            mark();
        },
        hide() {
            on = false;
            for (const home of homes) {
                home.note?.remove();
                home.note = null;
            }
            app.draw();
        },
        // Whether the front of a home is seen well enough.
        faces(key) {
            const { x, z } = homes.find((home) => home.key === key);
            const { x: ex, z: ez } = camera.position;
            return ex * x + ez * z > 0.2 * hypot(ex, ez) * hypot(x, z);
        },
    };
}
