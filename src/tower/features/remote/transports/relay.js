// Across devices, through a relay in the local network that hands every message on to the others
// in the same room: a WebSocket at `address` with ?room=…, one JSON text per message. See
// docs/local/taozhu-model/build/remote/relay.mjs. Off until settings.js names an address.
const first = 400; // milliseconds until the next try, twice as long each time
const longest = 5000;

export function openRelay({ address, room, onmessage, onopen, onclose }) {
    const target = new URL(address, location.href);
    target.protocol = target.protocol.replace('http', 'ws');
    target.searchParams.set('room', room);
    let socket = null;
    let wait = first;
    let timer = 0;
    let over = false;

    function connect() {
        const mine = new WebSocket(target);
        socket = mine;
        mine.onopen = () => {
            wait = first;
            onopen?.();
        };
        mine.onmessage = ({ data }) => {
            let message;
            try {
                message = JSON.parse(data);
            } catch {
                return;
            }
            onmessage(message);
        };
        // Also after a failed attempt.
        mine.onclose = () => {
            if (over || socket !== mine) return;
            socket = null;
            onclose?.();
            timer = setTimeout(connect, wait);
            wait = Math.min(longest, wait * 2);
        };
    }
    connect();
    return {
        send(message) {
            if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
        },
        close() {
            over = true;
            clearTimeout(timer);
            socket?.close();
        },
    };
}
