// What the people at a stand may want to change. The screen of the stand opens tower.html?kiosk=1,
// everybody else the plain address.
const attractAfter = 3; // minutes without a touch until the show starts by itself, 0 for never
const pointerAfter = 4; // seconds until a resting mouse pointer hides
const retryAfter = 15; // seconds until the screen of the stand tries again after a failure
// The relay that connects a tablet with the screen, such as 'ws://192.168.1.20:8787', or '/' when
// the relay also serves this page. Empty: only windows of the same browser reach each other.
const relayAddress = '';
// Where the tablet opens its page. Empty: at the address of the screen itself.
const remotePage = '';

const query = new URLSearchParams(location.search);
const kiosk = query.has('kiosk') && query.get('kiosk') !== '0';
// ?relay=… by hand, ?relay=0 for none.
const relay = query.get('relay') ?? relayAddress;
export const settings = {
    kiosk,
    // ?attract=5 sets the minutes by hand, on any screen.
    attract: Number(query.get('attract') ?? (kiosk ? attractAfter : 0)) || 0,
    pointer: pointerAfter,
    retry: retryAfter,
    // ?remote=<code of a screen> makes this page the remote of that screen.
    remote: query.get('remote') ?? '',
    relay: relay === '0' ? '' : relay,
    remotePage,
};
