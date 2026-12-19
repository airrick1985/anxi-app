import * as T from 'three';

const { clamp, degToRad, radToDeg } = T.MathUtils;
const pitchLimit = degToRad(89.9);
const speeds = [
    ['慢速', 0.24],
    ['標準', 1],
    ['快速', 3],
];
const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

// The orbit variables stay untouched. The viewer can reconstruct the original
// composition (including its off-axis lens) even after a resize or time change.
export function freeCamera(camera, canvas, redraw, reducedMotion, floor) {
    const root = document.querySelector('#flight');
    const toggle = root.querySelector('#free');
    const speed = root.querySelector('#flight-speed');
    const lens = root.querySelector('#flight-fov');
    const angle = root.querySelector('#flight-angle');
    const pads = [...root.querySelectorAll('[data-code]')];
    const keys = new Set();
    const presses = new Map();
    const pointers = new Map();
    const ray = new T.Raycaster();
    const position = new T.Vector3();
    const rotation = new T.Euler(0, 0, 0, 'YXZ');
    const delta = new T.Vector3();
    let origin, model, flight, lastTap;
    let yaw,
        pitch,
        fov,
        lastTime = 0,
        speedIndex = 1;

    function resetInput() {
        keys.clear();
        presses.clear();
        pointers.clear();
        pads.forEach((b) => b.classList.remove('held'));
        lastTap = flight = null;
        lastTime = 0;
    }
    window.addEventListener('blur', resetInput);
    document.addEventListener('visibilitychange', resetInput);

    function setFov(value) {
        fov = value;
        lens.value = Math.round(value);
        angle.textContent = lens.value + '°';
    }
    function reset() {
        resetInput();
        position.copy(origin.position);
        yaw = origin.yaw;
        pitch = origin.pitch;
        setFov(origin.fov);
        redraw();
    }
    function setActive(active) {
        document.body.classList.toggle('flying', active);
        toggle.setAttribute('aria-pressed', String(active));
        toggle.querySelector('span').textContent = active ? '退出自由' : '自由模式';
        if (active) {
            // The visual centre of a shifted architectural lens is not the camera's -Z axis.
            ray.setFromCamera(new T.Vector2(), camera);
            const d = ray.ray.direction;
            origin = {
                position: camera.position.clone(),
                yaw: Math.atan2(-d.x, -d.z),
                pitch: Math.asin(clamp(d.y, -1, 1)),
                fov: radToDeg(2 * Math.atan(1 / camera.projectionMatrix.elements[5])),
            };
            lens.max = Math.max(105, Math.ceil(origin.fov));
            reset();
        } else {
            resetInput();
            origin = null;
            redraw();
        }
    }
    root.querySelector('#flight-reset').onclick = reset;
    speed.onclick = () => {
        speedIndex = (speedIndex + 1) % speeds.length;
        speed.querySelector('span').textContent = speeds[speedIndex][0];
    };
    lens.oninput = () => {
        setFov(Number(lens.value));
        redraw();
    };
    function apply(photoFov) {
        position.clampLength(0, Math.max(365, origin.position.length()));
        position.y = clamp(position.y, floor, 320);
        pitch = clamp(pitch, -pitchLimit, pitchLimit);
        camera.position.copy(position);
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        if (camera.view?.enabled) camera.clearViewOffset();
        camera.aspect = innerWidth / innerHeight;
        camera.fov = photoFov ?? fov;
        camera.near = Math.max(0.055, (position.y - 60) * 0.12);
        camera.updateProjectionMatrix();
    }

    // Use metre-scale steps near the facade and larger strides in the aerial views.
    function pace() {
        const distance = Math.hypot(position.x, position.z, Math.max(0, position.y - 56));
        return clamp((distance - 16) * 0.35, 3.6, 54) * speeds[speedIndex][1];
    }
    function translate(right, up, forward) {
        rotation.set(pitch, yaw, 0);
        position.add(delta.set(right, up, -forward).applyEuler(rotation));
    }
    function move(dt) {
        const held = new Set([...keys, ...presses.values()]);
        const down = (code) => held.has(code);
        const axis = (plus, minus) => Number(down(plus)) - Number(down(minus));
        const turn = dt * degToRad(70) * Math.min(1, camera.fov / 26);
        yaw += axis('ArrowLeft', 'ArrowRight') * turn;
        pitch = clamp(pitch + axis('ArrowUp', 'ArrowDown') * turn, -pitchLimit, pitchLimit);
        const x = axis('KeyD', 'KeyA'),
            y = axis('KeyE', 'KeyQ'),
            z = axis('KeyW', 'KeyS');
        const step = (dt * pace()) / Math.max(1, Math.hypot(x, y, z));
        translate(x * step, 0, z * step);
        position.y += y * step;
    }
    // Respond even to short taps that begin and end between animation frames.
    function startMoving() {
        flight = null;
        lastTime = performance.now();
        move(0.035);
        redraw();
    }
    function update(ms) {
        const dt = lastTime ? clamp((ms - lastTime) / 1000, 0, 0.1) : 0;
        lastTime = ms;
        if (flight) {
            const t = reducedMotion.matches ? 1 : clamp((ms - flight.start) / 650, 0, 1);
            const eased = t * t * (3 - 2 * t);
            position.lerpVectors(flight.from, flight.to, eased);
            yaw = flight.yaw + flight.turn * eased;
            pitch = T.MathUtils.lerp(flight.pitch, flight.tilt, eased);
            if (t === 1) flight = null;
        } else if (keys.size || presses.size) {
            move(dt);
        } else return false;
        return true;
    }
    function approach(event) {
        // Pick only the building and surveyed site, never the infinite sky or backdrop.
        ray.setFromCamera(
            new T.Vector2((2 * event.clientX) / innerWidth - 1, 1 - (2 * event.clientY) / innerHeight),
            camera,
        );
        const hit = ray
            .intersectObject(model, true)
            .find((h) => h.object.visible && h.object.material.visible);
        if (!hit) return;
        const d = ray.ray.direction;
        const turn = Math.atan2(-d.x, -d.z) - yaw;
        const gap = Math.min(hit.distance, clamp(hit.distance * 0.12, 1.25, 8));
        const to = hit.point.clone().addScaledVector(d, -gap);
        to.y = Math.max(floor, to.y);
        const tilt = hit.point.clone().sub(to).normalize().y;
        flight = {
            start: performance.now(),
            from: position.clone(),
            to,
            yaw,
            pitch,
            turn: Math.atan2(Math.sin(turn), Math.cos(turn)),
            tilt: Math.asin(clamp(tilt, -1, 1)),
        };
    }
    function down(event) {
        flight = null;
        canvas.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, { start: event, last: event, tap: event.button === 0 });
        if (pointers.size > 1) {
            lastTap = null;
            for (const p of pointers.values()) p.tap = false;
        }
    }
    function distance(a, b) {
        return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }
    function drag(event) {
        const p = pointers.get(event.pointerId);
        if (!p) return;
        if (distance(p.start, event) > 6) p.tap = false;
        const dx = event.clientX - p.last.clientX,
            dy = event.clientY - p.last.clientY;
        const other = [...pointers.values()].find((o) => o !== p);
        if (other || event.buttons === 2 || event.shiftKey) {
            const scale = (pace() * 2) / innerHeight / (other ? 2 : 1);
            const zoom = other ? (distance(event, other.last) - distance(p.last, other.last)) * scale * 2 : 0;
            translate(-dx * scale, dy * scale, zoom);
        } else {
            const sensitivity =
                (degToRad(clamp(camera.fov * 1.6, 64, 110)) * Math.min(1, camera.fov / 26)) /
                Math.min(innerWidth, innerHeight);
            yaw -= dx * sensitivity;
            pitch -= dy * sensitivity;
        }
        p.last = event;
        redraw();
    }
    function up(event) {
        const p = pointers.get(event.pointerId);
        pointers.delete(event.pointerId);
        if (!p || event.type !== 'pointerup') return;
        if (!p.tap || event.timeStamp - p.start.timeStamp > 350) {
            lastTap = null;
        } else if (lastTap && event.timeStamp - lastTap.timeStamp < 350 && distance(event, lastTap) < 22) {
            lastTap = null;
            approach(event);
        } else lastTap = event;
    }
    function wheel(event) {
        flight = null;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
        translate(0, 0, -clamp(event.deltaY * unit, -160, 160) * pace() * 0.0016);
        redraw();
    }
    // Handle Escape before the embedding dialog's document-level close handler.
    window.addEventListener(
        'keydown',
        (event) => {
            if (origin && event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setActive(false);
                toggle.focus();
            }
        },
        true,
    );
    function keydown(event) {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.target === lens && arrows.includes(event.code)) return;
        if (!arrows.includes(event.code) && !pads.some((b) => b.dataset.code === event.code)) return;
        event.preventDefault();
        if (event.repeat) return;
        keys.add(event.code);
        startMoving();
    }
    window.addEventListener('keyup', (e) => keys.delete(e.code), true);
    for (const button of pads) {
        const code = button.dataset.code;
        button.onpointerdown = (e) => {
            e.preventDefault();
            button.setPointerCapture(e.pointerId);
            presses.set(e.pointerId, code);
            button.classList.add('held');
            startMoving();
        };
        button.onlostpointercapture =
            button.onpointercancel =
            button.onpointerup =
                (e) => {
                    presses.delete(e.pointerId);
                    if (![...presses.values()].includes(code)) button.classList.remove('held');
                };
        button.onclick = (e) => {
            if (e.detail !== 0) return;
            // Keyboard or assistive technology activation of a direction button.
            flight = null;
            keys.add(code);
            move(0.1);
            keys.delete(code);
            redraw();
        };
    }
    return {
        get active() {
            return !!origin;
        },
        enable(scene, beforeEnter) {
            model = scene;
            root.hidden = false;
            toggle.onclick = () => {
                if (!origin) beforeEnter();
                setActive(!origin);
            };
        },
        apply,
        update,
        down,
        drag,
        up,
        wheel,
        keydown,
    };
}
