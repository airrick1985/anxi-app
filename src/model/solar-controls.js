import { daylight, dayMs, sunlight, taipeiNow } from './solar.js';

const clock = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const directions = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];

export function solarControls(host, change) {
    let { date } = taipeiNow();
    let minute = 540;
    let previousDate;
    let frame = 0;
    host.innerHTML = `
        <button type="button" class="xs-toggle" aria-controls="xs-panel" aria-expanded="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/>
          <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></svg>
          日照模擬<span class="xs-summary"></span><i></i>
        </button>
        <section id="xs-panel" aria-label="日照模擬" hidden>
          <div class="xs-line xs-top"><span>台灣時間 · 日照僅供示意</span>
            <button type="button" class="xs-now">現在</button></div>
          <div class="xs-line">
            <label for="xs-day">日期</label>
            <input type="date" id="xs-date" aria-label="指定日期" min="1901-01-01" max="2099-12-31">
          </div>
          <input type="range" id="xs-day" min="0" step="1">
          <div class="xs-ticks"><span>1 月</span><span>4 月</span><span>7 月</span><span>10 月</span><span>12 月底</span></div>
          <div class="xs-line xs-hour"><label for="xs-minute">時間</label><strong></strong></div>
          <input type="range" id="xs-minute" min="0" max="1439" step="1">
          <div class="xs-ticks"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
          <div class="xs-events"><span></span><span></span></div>
          <div class="xs-line xs-stats">
            <div>方位角 <span title="由真北順時針計算"></span></div>
            <div>高度角 <span></span></div>
          </div>
          <div class="xs-times" role="group" aria-label="天空時段">
            <button type="button" data-minute="540">日景</button>
            <button type="button" data-minute="sunset">黃昏</button>
            <button type="button" data-minute="1200">夜景</button>
            <button type="button" data-minute="120">深夜</button>
          </div>
        </section>`;
    const $ = (query) => host.querySelector(query);
    const toggle = $('.xs-toggle'),
        panel = $('#xs-panel');
    const picker = $('#xs-date'),
        day = $('#xs-day'),
        time = $('#xs-minute');
    const presets = host.querySelectorAll('.xs-times button');
    let sunset;
    const presetTime = (button) => button.dataset.minute === 'sunset' ? sunset - 5 : Number(button.dataset.minute);
    for (const button of presets) {
        button.onclick = () => {
            minute = presetTime(button);
            queue();
        };
    }
    function show(open) {
        panel.hidden = !open;
        host.dispatchEvent(new Event('panelresize'));
        toggle.setAttribute('aria-expanded', String(open));
    }
    function render() {
        frame = 0;
        const solar = sunlight(date, minute);
        if (previousDate !== date) {
            previousDate = date;
            const year = new Date(date).getUTCFullYear();
            const jan = Date.UTC(year, 0, 1);
            day.max = (Date.UTC(year + 1, 0, 1) - jan) / dayMs - 1;
            day.value = (date - jan) / dayMs;
            picker.valueAsNumber = date;
            day.setAttribute('aria-valuetext', picker.value);
            const [rise, set] = daylight(date);
            sunset = set;
            time.style.setProperty('--rise', rise / 14.39 + '%');
            time.style.setProperty('--set', set / 14.39 + '%');
            $('.xs-events span').textContent = '日出 ' + clock(rise);
            $('.xs-events span:last-child').textContent = '日落 ' + clock(set);
        }
        time.value = minute;
        for (const button of presets) {
            button.title = clock(presetTime(button));
            button.setAttribute('aria-pressed', minute === presetTime(button));
        }
        time.setAttribute('aria-valuetext', clock(minute));
        $('.xs-hour strong').textContent = clock(minute);
        $('.xs-summary').textContent = picker.value.slice(5).replace('-', '/') + '　' + clock(minute);
        const bearing = (Math.round(solar.azimuth * 10) / 10) % 360;
        $('.xs-stats span').textContent =
            directions[Math.round(bearing / 45) % 8] + ' ' + bearing.toFixed(1) + '°';
        $('.xs-stats div:last-child span').textContent = solar.elevation.toFixed(1) + '°';
        change({ ...solar, minute });
    }
    function queue() {
        if (!frame) frame = requestAnimationFrame(render);
    }
    toggle.onclick = () => {
        show(panel.hidden);
    };
    host.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            show(false);
            toggle.focus();
        }
        e.stopPropagation();
    });
    $('.xs-now').onclick = () => {
        ({ date, minute } = taipeiNow());
        queue();
    };
    picker.onchange = () => {
        if (picker.value && picker.validity.valid) date = picker.valueAsNumber;
        else picker.valueAsNumber = date;
        queue();
    };
    day.oninput = () => {
        date = Date.UTC(new Date(date).getUTCFullYear(), 0, 1) + day.valueAsNumber * dayMs;
        queue();
    };
    time.oninput = () => {
        minute = time.valueAsNumber;
        queue();
    };
    show(innerWidth >= 1024 && innerHeight >= 600);
    render();
    return {
        setMinute(m) {
            cancelAnimationFrame(frame);
            minute = m;
            render();
        },
        dispose() {
            cancelAnimationFrame(frame);
        },
    };
}
