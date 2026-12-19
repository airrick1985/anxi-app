import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { freeCamera } from './free-camera.js';
import { solarControls } from './solar-controls.js';

export async function startViewer() {
    const params = new URLSearchParams(location.search);
    const garden = params.get('scene') === 'garden';
    const { createScene, url, presets, targets, minHeight, portraitFit } = await (garden
        ? import('./garden/scene.js')
        : import('./water/scene.js'));
    if (garden) {
        document.querySelectorAll('nav button')[6].textContent = '後院';
        document.querySelector('nav button:last-child').remove();
    }
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    const canvas = r.domElement;
    document.body.prepend(canvas);
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    const sc = new T.Scene();
    const cam = new T.PerspectiveCamera(29, 1, 0.14, 700);
    const sun = new T.DirectionalLight(0xfff3e0, 2.25);
    sun.position.set(0, 100, 0);
    sun.target.position.y = 24;
    sc.add(sun, sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 56, bottom: -56, near: 1, far: 475 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.019;
    sun.shadow.bias = -0.00011;
    sun.shadow.radius = 2;
    const hemi = new T.HemisphereLight(0xfffdff, 0xb3bacd, 2.3);
    sc.add(hemi);

    const { sky, ground, plan, mirrorPlanes, build, lightScene } = createScene(sc, sun, hemi);
    const reflected = new T.PerspectiveCamera();
    const frustum = new T.Frustum();
    let exterior,
        animated = false;
    function mirrors() {
        cam.updateMatrixWorld();
        frustum.setFromProjectionMatrix(
            new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
        );
        animated = false;
        for (const [name, mirror] of Object.entries(exterior.mirrors)) {
            const { mesh, xsProjection, xsMirror, xsMirrorMix } = mirror;
            const plane = mirrorPlanes[name];
            const distance = plane.distanceToPoint(cam.position);
            const water = name !== 'front';
            const stream = name === 'creek';
            xsMirrorMix.value = 0;
            if (distance <= 0 || !frustum.intersectsObject(mesh)) continue;
            const range = cam.position.distanceTo(mesh.geometry.boundingSphere.center);
            if (stream) {
                // The creek's large bounding sphere encloses the lobby and garden.
                if (!free.active && (focus === 4 || focus === 6 || focus === 7)) continue;
                animated = true;
            }
            if (range > (stream ? 86 : 68)) continue;
            if (water) animated = true;
            const target = (mirror.target ??= new T.WebGLRenderTarget(1024, 768));
            reflected.position.copy(cam.position).addScaledVector(plane.normal, -2 * distance);
            reflected.up.copy(cam.up).reflect(plane.normal);
            reflected.lookAt(
                cam.getWorldDirection(new T.Vector3()).reflect(plane.normal).add(reflected.position)
            );
            reflected.projectionMatrix.copy(cam.projectionMatrix);
            reflected.updateMatrixWorld();
            xsProjection.value.multiplyMatrices(reflected.projectionMatrix, reflected.matrixWorldInverse);
            // Where no local geometry is reflected, the surface shader supplies the sky.
            if (garden) ground.visible = false;
            sky.visible = false;
            mesh.visible = false;
            if (!water) exterior.trim.visible = false;
            r.clippingPlanes = [plane];
            r.setRenderTarget(target);
            exterior.update(reflected, performance.now() * 0.001);
            r.render(sc, reflected);
            r.setRenderTarget(null);
            r.clippingPlanes = [];
            if (garden) ground.visible = true;
            sky.visible = true;
            mesh.visible = true;
            if (!water) exterior.trim.visible = true;
            xsMirror.value = target.texture;
            xsMirrorMix.value = water ? 0.93 : 0.85;
        }
    }
    function frame(seconds) {
        exterior.update(cam, seconds);
        r.render(sc, cam);
    }
    // Orbit the camera only. True north, solar direction and cached shadows stay fixed.
    const orbit = document.querySelector('#orbit');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const photoToggle = document.querySelector('#photo-toggle');
    const photoPanel = document.querySelector('#photo-panel');
    const focalRange = document.querySelector('#focal-range');
    const focalValue = document.querySelector('#focal-value');
    const lenses = photoPanel.querySelectorAll('[data-mm]');
    let focalLength = Number(focalRange.value);

    function setFocalLength(mm) {
        focalLength = mm;
        focalRange.value = mm;
        focalRange.setAttribute('aria-valuetext', mm + ' 毫米');
        focalValue.value = mm;
        for (const lens of lenses) lens.setAttribute('aria-pressed', Number(lens.dataset.mm) === mm);
        draw();
    }
    function togglePhoto() {
        photoPanel.hidden = !photoPanel.hidden;
        document.body.classList.toggle('photo', !photoPanel.hidden);
        photoToggle.setAttribute('aria-pressed', !photoPanel.hidden);
        if (!photoPanel.hidden) {
            takeControl();
            if (!document.querySelector('#xs-panel').hidden) document.querySelector('.xs-toggle').click();
            setFocalLength(focalLength);
        } else {
            photoToggle.focus({ preventScroll: true });
            draw();
        }
    }
    photoToggle.onclick = togglePhoto;
    for (const lens of lenses) lens.onclick = () => setFocalLength(Number(lens.dataset.mm));
    focalRange.oninput = () => setFocalLength(focalRange.valueAsNumber);
    focalValue.oninput = () => {
        if (focalValue.value && focalValue.validity.valid) setFocalLength(focalValue.valueAsNumber);
    };
    focalValue.onchange = focalValue.onblur = () => {
        if (!focalValue.value || !focalValue.validity.valid) focalValue.value = focalLength;
    };
    focalValue.onkeydown = (e) => {
        if (e.key === 'Enter') focalValue.blur();
    };
    // Canvas contains only the WebGL frame, so controls never appear in a photo.
    const shutter = document.querySelector('#shutter');
    const shutterLabel = shutter.querySelector('strong');
    let shutterFeedback;
    shutter.onclick = () => {
        const name = 'ANXI-' + focalLength + 'mm-' + Date.now() + '.png';
        canvas.toBlob((image) => {
            clearTimeout(shutterFeedback);
            shutterLabel.textContent = image ? '已拍' : '失敗';
            shutterFeedback = setTimeout(() => {
                shutterLabel.textContent = '拍照';
            }, 1400);
            if (!image) return;
            const link = document.createElement('a');
            link.href = URL.createObjectURL(image);
            link.download = name;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        }, 'image/png');
    };
    const uiToggle = document.querySelector('#ui-toggle');
    let uiHidden = false;
    let restoreTap, restoreTimer;

    function toggleInterface() {
        clearTimeout(restoreTimer);
        restoreTimer = restoreTap = null;
        uiHidden = !uiHidden;
        document.body.classList.toggle('ui-hidden', uiHidden);

        const label = uiHidden ? '顯示介面' : '隱藏介面';
        uiToggle.setAttribute('aria-label', label);
        uiToggle.title = label + '（H）';
        uiToggle.focus({ preventScroll: true });
        draw();
    }
    uiToggle.onclick = toggleInterface;
    // Handle Escape before the free camera.
    window.addEventListener(
        'keydown',
        (event) => {
            if (uiToggle.hidden || event.isComposing || event.ctrlKey || event.altKey || event.metaKey)
                return;
            const editing = event.target.closest?.(
                'input:not([type=range]), textarea, select, [contenteditable]'
            );
            const shortcut = !editing && event.code === 'KeyH';
            const shoot = !editing && !photoPanel.hidden && event.code === 'KeyP';
            if (!shortcut && !shoot && !((uiHidden || !photoPanel.hidden) && event.key === 'Escape')) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) {
                if (shoot) shutter.click();
                else if (shortcut || uiHidden) toggleInterface();
                else togglePhoto();
            }
        },
        true
    );

    // Only a stationary single tap restores the interface. Keep drag, pinch and
    // double-tap available for the camera, even when no controls are visible.
    canvas.addEventListener('pointerdown', (event) => {
        const secondTap = !!restoreTimer;
        clearTimeout(restoreTimer);
        restoreTimer = null;
        restoreTap = uiHidden && !secondTap && event.isPrimary && event.button === 0 ? event : null;
    });
    canvas.addEventListener('pointermove', (event) => {
        if (
            restoreTap &&
            Math.hypot(event.clientX - restoreTap.clientX, event.clientY - restoreTap.clientY) > 6
        )
            restoreTap = null;
    });
    canvas.addEventListener('pointercancel', () => {
        restoreTap = null;
    });
    canvas.addEventListener('pointerup', (event) => {
        if (restoreTap?.pointerId === event.pointerId && event.timeStamp - restoreTap.timeStamp < 350)
            restoreTimer = setTimeout(toggleInterface, 360);
        restoreTap = null;
    });
    const free = freeCamera(cam, canvas, () => draw(), reducedMotion, minHeight);
    const degreesPerSecond = 5;
    let autoOrbit = !reducedMotion.matches;
    let orbitTime = 0;
    function setOrbit(enabled) {
        autoOrbit = enabled;
        orbitTime = 0;
        orbit.hidden = focus !== 0;
        orbit.setAttribute('aria-pressed', String(enabled));
        orbit.querySelector('span').textContent = enabled ? '暫停旋轉' : '自動旋轉';
    }
    function takeControl() {
        if (focus === 0 && autoOrbit) setOrbit(false);
    }
    orbit.onclick = () => setOrbit(!autoOrbit);
    document.addEventListener('visibilitychange', () => {
        orbitTime = 0;
    });
    reducedMotion.addEventListener('change', () => {
        if (reducedMotion.matches) setOrbit(false);
    });

    let lastFrame = 0;
    function tick(ms) {
        if (free.active && !document.hidden && free.update(ms)) {
            draw();
        } else if (!free.active && autoOrbit && focus === 0 && !document.hidden) {
            if (orbitTime) {
                const dt = Math.min(100, ms - orbitTime) / 1000;
                az = (az - degreesPerSecond * dt) % 360;
                draw();
            }
            orbitTime = ms;
        } else if (animated && !document.hidden && ms - lastFrame > 32) {
            lastFrame = ms;
            // Retain static colour and depth, drawing only visible fragments of the two water surfaces.
            r.autoClear = false;
            cam.layers.set(1);
            frame(ms * 0.001);
            cam.layers.set(0);
            r.autoClear = true;
        }
        requestAnimationFrame(tick);
    }
    const lights = [];
    let focus = 0,
        solar,
        ready = false,
        az = 78,
        el = 0,
        dist = 157,
        cy = 27,
        lift = 21;
    const siteLabels = document.querySelector('.site-labels');
    const sites = [
        { pin: plan(28, 27.75, 0.15), target: [10, 23], view: [27, 42, 66, 1.5, 0] },
        { pin: plan(46.7, -7, 0.15), target: [41, 1], view: [95, 49, 78, 1.4, 0] },
        { pin: plan(-28, 6.45, -2.8), target: [-16, 14], view: [318, 24, 45, 0.1, 0] },
    ];
    let siteDetail = null;
    sites.forEach((site, i) => {
        siteLabels.children[i].onclick = () => {
            siteDetail = site;
            [az, el, dist, cy, lift] = site.view;
            draw();
        };
    });
    function labelSite() {
        siteLabels.hidden = free.active || focus !== 8 || siteDetail !== null || el < 70 || dist < 140;
        if (siteLabels.hidden) return;
        sites.forEach(({ pin }, i) => {
            const screen = pin.clone().project(cam);
            const label = siteLabels.children[i];
            const x = ((screen.x + 1) * innerWidth) / 2;
            const y = ((1 - screen.y) * innerHeight) / 2;
            label.style.left =
                T.MathUtils.clamp(x, label.offsetWidth / 2 + 4, innerWidth - label.offsetWidth / 2 - 4) +
                'px';
            label.style.top = y + 'px';
            label.style.visibility =
                x < 0 || x > innerWidth || y < 38 || y > innerHeight - 92 ? 'hidden' : 'visible';
        });
    }
    function presetCamera(photoFov) {
        // setViewOffset changes cam.aspect, so use the viewport for reproducible framing.
        const aspect = innerWidth / innerHeight;
        // Widen the view before backing into the trees on portrait displays.
        const portrait = focus === 6 ? T.MathUtils.clamp((0.89 - aspect) / 0.43, 0, 1) : 0;
        const a = (az * Math.PI) / 180,
            e = (Math.min(88, el + portrait * 14) * Math.PI) / 180;
        // Fit a tall screen by increasing the lens angle rather than moving past
        // the far plane. Preserve depth precision for markings on the asphalt.
        const siteFit = focus === 8 ? Math.max(1, (siteDetail ? 0.85 : 1.27) / aspect) : 1;
        const d =
            dist *
            (focus === 8
                ? 1
                : focus === 6
                ? 1 + portrait * 0.18
                : Math.max(1, portraitFit[focus === 4 ? 0 : 1] / aspect));
        const k = Math.min(lift, d * 0.27);
        const [x, y] = siteDetail?.target || targets[focus] || [0, 0];
        const target = plan(x, y, cy - k);
        cam.position
            .set(d * Math.cos(e) * Math.sin(a), d * Math.sin(e), -d * Math.cos(e) * Math.cos(a))
            .add(target);
        cam.position.y = Math.max(garden ? (focus === 6 ? -3.6 : 0.85) : 1.55, cam.position.y);
        cam.near = Math.max(0.14, (cam.position.y - 60) * 0.15);
        cam.lookAt(target);
        cam.fov = focus === 6 ? 43 + portrait * 25 : focus === 7 ? 36 : focus === 4 ? 50.5 : 29;
        if (siteFit > 1)
            cam.fov = T.MathUtils.radToDeg(
                2 * Math.atan(siteFit * Math.tan(T.MathUtils.degToRad(cam.fov / 2)))
            );
        if (photoFov) cam.fov = photoFov;
        const sy = (k * innerHeight) / (d * 2 * Math.tan((cam.fov * Math.PI) / 360));
        // Keep the building below the sliders on narrow portrait displays.
        const panel = document.querySelector('#xs-panel');
        const inset =
            !uiHidden && photoPanel.hidden && !panel.hidden && innerWidth <= 630 && innerHeight > innerWidth
                ? Math.max(0, panel.getBoundingClientRect().bottom - 34)
                : 0;
        const viewHeight = innerHeight - inset;
        const scale = viewHeight / innerHeight;
        cam.setViewOffset(innerWidth, viewHeight, 0, -sy * scale - inset, innerWidth, innerHeight);
        return d;
    }
    function draw() {
        if (!ready) return;
        // A 36 mm long sensor edge stays consistent across portrait and landscape.
        // Change only the projection, preserving the eye position and off-axis framing.
        const photoFov = photoPanel.hidden
            ? null
            : T.MathUtils.radToDeg(2 * Math.atan(18 / (focalLength * Math.max(1, innerWidth / innerHeight))));
        let d;
        if (free.active) {
            free.apply(photoFov);
            d = cam.position.length();
        } else {
            d = presetCamera(photoFov);
        }
        if (sc.fog) {
            sc.fog.near = d + 22;
            sc.fog.far = d + 135;
        }
        if (r.shadowMap.needsUpdate && d < 75) frame(0);
        mirrors();
        labelSite();
        frame(performance.now() * 0.001);
    }
    function resize() {
        r.setPixelRatio(Math.min(2, devicePixelRatio, Math.sqrt(3500000 / (innerWidth * innerHeight))));
        r.setSize(innerWidth, innerHeight);
        draw();
    }
    function illuminate(light) {
        solar = light;
        const { dusk } = light;
        document.body.classList.toggle('night', dusk > 0.5);
        document.querySelector('#time').textContent = dusk > 0.5 ? '☀　日景' : '☾　夜景';
        if (!exterior) return;
        lightScene(exterior, light);
        for (const [m, day, night] of lights) m.emissive.lerpColors(day, night, dusk);
        r.shadowMap.needsUpdate = true;
        draw();
    }
    function view(i) {
        if (i === 8 && !document.querySelector('#xs-panel').hidden)
            document.querySelector('.xs-toggle').click();
        siteDetail = null;
        focus = i;
        setOrbit(autoOrbit);
        document.body.classList.toggle('close', i === 4 || i === 3 || i >= 6);
        [az, el, dist, cy, lift] = presets[i];
        document.querySelectorAll('nav button').forEach((b, k) => b.setAttribute('aria-pressed', k === i));
        draw();
    }
    document.querySelectorAll('nav button').forEach((b, i) => (b.onclick = () => view(i)));
    const solarHost = document.querySelector('.xs-solar');
    const controls = solarControls(solarHost, illuminate);
    if (params.get('time') === 'night') controls.setMinute(1200);
    solarHost.addEventListener('panelresize', draw);
    document.querySelector('#time').onclick = () => controls.setMinute(solar.dusk > 0.5 ? 540 : 1200);
    window.onresize = resize;
    canvas.oncontextmenu = (e) => e.preventDefault();
    const drag = new Map();
    canvas.onpointerdown = (e) => {
        if (free.active) return free.down(e);
        if (!restoreTap) takeControl();
        canvas.setPointerCapture(e.pointerId);
        drag.set(e.pointerId, e);
    };
    canvas.onlostpointercapture =
        canvas.onpointercancel =
        canvas.onpointerup =
            (e) => {
                if (free.active) return free.up(e);
                drag.delete(e.pointerId);
            };
    const clamp = T.MathUtils.clamp;
    canvas.onpointermove = (e) => {
        if (free.active) return free.drag(e);
        const last = drag.get(e.pointerId);
        if (!last) return;
        if (restoreTap) return;
        takeControl();
        const other = [...drag.values()].find((t) => t !== last);
        if (other) {
            const len = (p) => Math.max(6, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
            dist = clamp((dist * len(last)) / len(e), focus >= 6 ? 2 : focus === 4 ? 4 : 22, 260);
        } else if (e.shiftKey || e.buttons === 2) {
            cy = clamp(
                cy + (e.clientY - last.clientY) * dist * 0.0006,
                garden && focus === 6 ? -3.4 : 1.25,
                55
            );
            lift = 0;
        } else {
            az -= (e.clientX - last.clientX) * 0.32;
            el = clamp(el + (e.clientY - last.clientY) * 0.22, -18, 88);
        }
        drag.set(e.pointerId, e);
        draw();
    };
    canvas.onwheel = (e) => {
        e.preventDefault();
        if (free.active) return free.wheel(e);
        takeControl();
        dist = clamp(dist * Math.exp(e.deltaY * 0.0011), focus >= 6 ? 2 : focus === 4 ? 4 : 22, 260);
        draw();
    };
    canvas.ondblclick = () => {
        if (!free.active) view(0);
    };
    window.onkeydown = (e) => {
        if (photoPanel.contains(e.target) && e.target.matches('input')) return;
        if (free.active) return free.keydown(e);
        if (e.key === 'Escape') view(0);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') takeControl();
        if (e.key === 'ArrowLeft') az -= 8;
        if (e.key === 'ArrowRight') az += 8;
        draw();
    };
    resize();

    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const status = document.querySelector('output');
    const gl = await loader.loadAsync(url, ({ loaded, total }) => {
        if (total)
            status.textContent =
                loaded === total ? '正在建立場景…' : '載入模型 ' + Math.floor((loaded / total) * 100) + '%';
    });
    gl.scene.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material;
        if (m.userData.nightGlow)
            lights.push([m, m.emissive.clone(), new T.Color().fromArray(m.userData.nightGlow)]);
    });

    exterior = build(gl);
    illuminate(solar);
    ready = true;
    view(0);
    status.hidden = true;
    document.body.classList.remove('loading');
    free.enable(gl.scene, () => {
        drag.clear();
        takeControl();
        // Keep the original lens available when leaving photography in free mode.
        if (!photoPanel.hidden) presetCamera();
    });
    photoToggle.hidden = false;
    uiToggle.hidden = false;

    requestAnimationFrame(tick);
}
