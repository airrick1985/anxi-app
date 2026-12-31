import { homeOf, parseHome, dropCamera, takeCamera } from './journey/borrow.js';
import { createShot, readShot } from './journey/shot.js';

const kinds = ['plan', 'doll', 'walk'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// A home from the inside: drawing, open model, and on foot. Data and code for it are fetched when
// it is opened for the first time.
export default {
    id: 'interior',
    install(app) {
        const { modes, state, view } = app;
        state.define('interior', { initial: '', parse: (text) => (kinds.includes(text) ? text : '') });
        // The home that is shown when it is not the selected one.
        state.define('indoors', { initial: '' });
        state.define('layout', { initial: '' });
        state.define('finish', { initial: '' });

        let session = null;
        let loading = null;
        let ready = false;
        let asked = 0;
        const came = createShot();
        const wanted = () => parseHome(app, state.get('indoors')) ?? (modes.current === 'outlook' ? parseHome(app, state.get('balcony')) : null) ?? homeOf(app);
        const leave = () => state.set('interior', '');
        const load = () => (loading ??= import('./interior/session.js')
            .then(({ createSession }) => createSession(app, { leave }))
            .then((made) => { app.interior = session = made; })
            .catch((error) => {
                loading = null;
                throw error;
            }));

        async function open() {
            const turn = ++asked;
            const instant = !ready;
            if (!session) {
                document.body.toggleAttribute('data-interior-wait', true);
                try {
                    await load();
                } catch (error) {
                    console.error('The interior could not be loaded', error);
                    leave();
                    return;
                } finally {
                    document.body.toggleAttribute('data-interior-wait', false);
                }
            }
            // Something else may have been asked for in the meantime.
            if (turn !== asked || !state.get('interior') || modes.current === 'interior') return;
            enter(instant || calm.matches);
        }

        modes.define('interior', {
            exit() {
                const taken = !!modes.current;
                session.exit({ taken });
                const was = dropCamera('interior');
                if (was && !state.get('tour')) {
                    if (state.get('cam') !== was.cam) state.set('cam', was.cam);
                    if (String(Object.values(view.pose())) !== String(Object.values(was.pose))) view.flyTo(was.pose, { duration: 0, keep: false });
                }
                const clear = () => {
                    if (modes.current === 'interior') return;
                    leave();
                    state.set('indoors', '');
                };
                // The balcony asks whether the visitor comes from inside.
                if (taken) queueMicrotask(clear);
                else clear();
            },
            tap: (hit, event) => session.tap(event),
            controls: {
                down: (event) => session.controls.down(event),
                move: (event) => session.controls.move(event),
                up: (event) => session.controls.up(event),
                wheel: (event) => session.controls.wheel(event),
                key: (event) => session.controls.key(event),
            },
        });
        // The mode before gives the camera back before this one starts, so the place where the
        // visitor stands is read first.
        function enter(instant) {
            const to = wanted();
            const balcony = modes.current === 'outlook';
            const key = `${to.floor}${to.unitId}`;
            readShot(app.camera, came);
            modes.enter('interior');
            takeCamera(app, 'interior');
            if (!balcony) readShot(app.camera, came);
            state.set('indoors', key === state.get('unit') ? '' : key);
            session.enter({ to, view: state.get('interior'), came, balcony, instant });
        }

        app.on('ready', () => {
            state.watch('interior', (kind) => {
                if (!kind) {
                    asked++;
                    modes.exit('interior');
                } else if (modes.current === 'interior') session.change(kind);
                else open();
            });
            ready = true;
            state.watch('layout', (id) => session?.arrange(id), { now: false });
            state.watch('finish', (id) => session?.finish(id), { now: false });
            const move = () => { if (modes.current === 'interior' && session.place) session.move(wanted()); };
            state.watch('indoors', move, { now: false });
            state.watch('unit', () => {
                if (modes.current !== 'interior') return;
                state.set('indoors', '');
                move();
            }, { now: false });
            // Out to the rail, and from there on it is the view from the balcony.
            app.on('interior:balcony', () => session.toBalcony(({ yaw, pitch }) => {
                const { floor, unitId } = session.place;
                const key = `${floor}${unitId}`;
                state.set('balcony', key === state.get('unit') ? '' : key);
                state.set('gaze', `${Math.round(((yaw % 360) + 360) % 360)},${Math.round(pitch)}`);
                state.set('outlook', true);
            }));
        });
    },
};
