import { settings } from '../../../settings.js';
import { openLocal } from './local.js';
import { openRelay } from './relay.js';

// The two ways from a remote to its screen. Each is a function
//   open({ room, onmessage(message), onopen(), onclose() }) → { send(message), close() }
// that hands plain objects to everybody else in the room and connects again by itself. For another
// one, such as a hosted database, put its file next to these and name it here.
export const near = openLocal; // the same browser
export const far = settings.relay ? (options) => openRelay({ ...options, address: settings.relay }) : null; // other devices, null when off
