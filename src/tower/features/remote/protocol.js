// What a screen and its remotes say to each other. Every message is a plain object
//   { v, room, from, to?, type, … }
// `room` is the code of the screen, `from` a name that each page gives itself when it opens. Who
// gets a message with another version, another room or somebody else's name in `to` ignores it.
//
// From the remote
//   hello                      asks for everything
//   ping  { id }               every two seconds
//   do    { id, … }            one of
//           set: { key: value }   states, only those in commands.js
//           open: 'floors'        a feature by the name of its key, 'view' for the whole building
//           close: 'share'        ends one of share, ar, measure, free, tour
//           hold: 'KeyW', down    a key held down. Expires after a second unless it is sent again
//           pick: ['sights', 2]   one of the choices in `now.picks`
//           reset: true           the overview, as for the next visitor
//   bye
// From the screen
//   state { n, state, now, full?, catalog? }
//                              what has changed, to everybody. Complete as the answer to a hello,
//                              then with the lists the remote needs. n counts up by one, so that a
//                              remote notices a gap and says hello again
//   ack   { id, n }            the answer to `ping` and `do`
//   bye
export const version = 1;
export const beat = 2000; // milliseconds from ping to ping
export const patience = 3000; // without an answer until the remote counts as offline
export const expiry = 1000; // of a held key

// What a remote shows. The rest of the store stays on the screen.
export const mirrored = [
    'unit', 'outlook', 'against', 'interior', 'layout', 'finish', 'amenity', 'route', 'explode', 'level', 'basement',
    'xray', 'quake', 'sunhours', 'parking', 'parkingOnly', 'weather', 'wind', 'seasonPick', 'growth', 'plants', 'status',
    'live', 'date', 'time', 'view', 'tour', 'tourAt', 'tourPaused', 'voice', 'ar', 'lapse', 'balcony', 'indoors',
];

const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
export const makeCode = (length = 10) => Array.from(crypto.getRandomValues(new Uint8Array(length)), (n) => letters[n % letters.length]).join('');
export const isCode = (text) => /^[a-z0-9]{6,32}$/.test(text);

// One end of the line: send(type, fields) and only the messages that are meant for it.
export function createEnd({ room, open, onmessage, onopen, onclose }) {
    const me = makeCode(6);
    const line = open({
        room,
        onopen,
        onclose,
        onmessage(message) {
            if (message?.v !== version || message.room !== room || typeof message.from !== 'string' || message.from === me) return;
            if (message.to === undefined || message.to === me) onmessage(message);
        },
    });
    return {
        me,
        send: (type, fields) => line.send({ v: version, room, from: me, type, ...fields }),
        close: line.close,
    };
}
