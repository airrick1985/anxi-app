import { formatFilter, parseFilter } from '../sales/filter.js';

// What the right column holds for each feature: rows of keys, at most four.
//   { columns, keys: [{ label, on, off, press, hold }], label }
// `on` is chosen, `off` cannot be pressed, `hold` is the code of a key that works while it is held.
// Written anew after every change, see keys.js.

export const groups = [
    { label: '場景', keys: [['view', '全景'], ['solar', '日照'], ['seasons', '四季'], ['weather', '天氣'], ['outlook', '視野'], ['amenities', '公設']] },
    { label: '空間', keys: [['status', '銷售'], ['floors', '分層'], ['structure', '透視'], ['sunhours', '時數'], ['interior', '室內'], ['parking', '停車']] },
    { label: '工具', keys: [['routes', '動線'], ['measure', '量測'], ['tour', '導覽'], ['free', '自由'], ['share', '分享'], ['ar', '擺放']] },
];
export const names = Object.fromEntries(groups.flatMap(({ keys }) => keys));
// These only adjust the picture that is there.
export const adjusting = ['solar', 'seasons', 'weather'];
// These need a home to look out of.
export const indoors = ['outlook', 'interior'];

const named = (pairs) => pairs.map(([id, label]) => ({ id, label }));
const kinds = named([['plan', '平面'], ['doll', '鳥瞰'], ['walk', '漫遊']]);
const skies = named([['clear', '晴'], ['cloudy', '多雲'], ['rain', '雨'], ['fog', '霧']]);
const winds = named([['', '無風'], ['winter', '冬風'], ['summer', '夏風']]);
const seasons = named([['spring', '春'], ['summer', '夏'], ['autumn', '秋'], ['winter', '冬']]);
const years = named([[0, '交屋'], [5, '5 年'], [10, '10 年']]);
const terms = named([['03-20', '春分'], ['06-21', '夏至'], ['09-23', '秋分'], ['12-21', '冬至']]);

export function createPages(link) {
    const get = (key) => link.state[key];
    const key = (label, on, press, more) => ({ label, on, press, ...more });
    const row = (keys, columns = keys.length, more) => ({ keys, columns, ...more });
    const pick = (name, list, columns, chosen = get(name)) => row(list.map(({ id, label }) => key(label, chosen === id, () => link.set({ [name]: id }))), columns);
    const toggle = (name, label) => key(label, !!get(name), () => link.set({ [name]: !get(name) }));
    const end = (id, label) => row([key(label, false, () => link.act({ close: id }))]);
    const picks = (name) => (link.now.picks[name] ?? []).map(([label, on], i) => key(label, on, () => link.act({ pick: [name, i] })));
    const holds = (list) => list.map(([hold, label]) => ({ label, hold }));
    const orbit = () => row(holds([['ArrowLeft', '左轉'], ['ArrowRight', '右轉'], ['Equal', '靠近'], ['Minus', '拉遠']]));
    const dates = () => row(terms.map(({ id, label }) => key(label, get('date').endsWith(id), () => link.set({ date: get('date').slice(0, 5) + id }))));

    // One or several of a list, none and all of them mean the same.
    const press = (chosen, id, all) => {
        const next = chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id];
        return next.length === all ? [] : next;
    };
    function filter(name, list) {
        const now = parseFilter(get('status'));
        const chosen = now[name] ?? [];
        return row(list.map(({ id, label }) => key(label, chosen.includes(id), () => link.set({ status: formatFilter({ ...now, on: true, [name]: press(chosen, id, list.length) }) }))), list.length > 4 ? Math.ceil(list.length / 2) : list.length);
    }
    function spaces(list) {
        const all = get('parkingOnly').split('.').filter(Boolean);
        return row(list.map(({ id, label }) => key(label, all.includes(id), () => link.set({ parkingOnly: (all.includes(id) ? all.filter((one) => one !== id) : [...all, id]).join('.') }))));
    }
    const moment = (label, minute) => key(label, !get('lapse') && Math.abs(get('time') - minute) < 3, () => link.set({ time: minute }), { off: get('sunhours') });

    return {
        view: ({ views }) => [
            row(views.map(({ id, label }) => key(label, link.now.still && link.now.feature === 'view' && get('view') === id, () => link.set({ view: id }))), 3),
            orbit(),
        ],
        solar: () => [
            row([moment('日景', 600), moment('黃昏', (link.now.sun[1] ?? 1080) - 20), moment('夜景', 1200), moment('深夜', 120)]),
            dates(),
        ],
        seasons: () => [
            pick('seasonPick', seasons),
            row([key('依日期', get('seasonPick') === 'auto', () => link.set({ seasonPick: 'auto' })), toggle('plants', '植栽')]),
            pick('growth', years),
        ],
        weather: () => [pick('weather', skies), pick('wind', winds)],
        outlook({ floors }) {
            const { floor, unitId } = link.place ?? {};
            const other = floors.filter(({ homes }) => homes.includes(unitId)).map(({ n }) => n); // The highest first
            const at = other.indexOf(floor);
            const step = (label, by) => key(label, false, () => link.set({ unit: other[at - by] + unitId }), { off: other[at - by] === undefined });
            const far = floor > other[0] / 2 ? other.at(-Math.min(4, other.length)) : other[1];
            const sights = picks('sights');
            return [
                row([...holds([['ArrowLeft', '左看'], ['ArrowRight', '右看']]), step('上樓', 1), step('下樓', -1)]),
                ...(sights.length ? [row(sights, Math.min(3, sights.length))] : []),
                row([key('對照', get('against') !== '', () => link.set({ against: get('against') === '' ? String(far) : '' })), key('室內', false, () => link.act({ open: 'interior' }))]),
            ];
        },
        amenities: ({ amenities }) => [pick('amenity', amenities, 3)],
        status: ({ statuses, facings }) => [
            filter('status', statuses),
            filter('facing', facings),
            row([key('全部', get('status') === 'status', () => link.set({ status: 'status' })), toggle('live', '即時連動'), key('關燈', !get('status'), () => link.set({ live: false, status: '' }))]),
        ],
        floors() {
            const [level, basement, explode] = [get('level'), get('basement'), get('explode')];
            return [
                row([
                    key('合體', level === '' && !basement && !explode, () => link.set({ level: '', basement: false, explode: 0 })),
                    key('拉開', explode > 0, () => link.set({ explode: 1, level: '', basement: false })),
                ]),
                row([
                    key('單層', level !== '', () => link.set({ level: level === '' ? link.place?.floor ?? 12 : level, explode: 0, basement: false })),
                    key('地下室', basement, () => link.set({ basement: true, level: '', explode: 0 })),
                ]),
                orbit(),
            ];
        },
        structure: () => [row(picks('systems'), 3), row([toggle('quake', '隔震示意')]), orbit()],
        sunhours: () => [dates(), orbit()],
        interior: ({ layouts, finishes }) => [
            pick('interior', kinds),
            // Until somebody chooses it is the first one.
            pick('layout', layouts, undefined, get('layout') || layouts[0].id), pick('finish', finishes, undefined, get('finish') || finishes[0].id),
            row(holds(get('interior') === 'walk'
                ? [['ArrowUp', '前進'], ['ArrowDown', '後退'], ['ArrowLeft', '左轉'], ['ArrowRight', '右轉']]
                : [['ArrowLeft', '左移'], ['ArrowRight', '右移'], ['ArrowUp', '上移'], ['ArrowDown', '下移']])),
        ],
        parking: ({ statuses, types }) => [spaces(statuses), spaces(types)],
        routes: ({ routes }) => [pick('route', routes, 2), orbit()],
        measure: () => [row(picks('rulers')), row(picks('marks')), orbit()],
        tour: ({ steps }) => [
            row(steps.map(({ label }, i) => key(label, link.playing && get('tourAt') === i, () => link.set({ tour: true, tourAt: i }))), 4),
            ...(link.playing ? [end('tour', '結束導覽')] : []),
        ],
        free: () => [
            row(holds([['KeyW', '前進'], ['KeyS', '後退']])),
            row(holds([['KeyA', '向左'], ['KeyD', '向右']])),
            row(holds([['KeyE', '上升'], ['KeyQ', '下降']])),
            end('free', '離開'),
        ],
        share: () => [end('share', '關閉')],
        ar: () => [end('ar', '關閉')],
    };
}
