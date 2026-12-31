// Windows of the same browser on the same computer. Nothing to set up.
export function openLocal({ room, onmessage, onopen }) {
    let channel = new BroadcastChannel(`tower-${room}`);
    channel.onmessage = ({ data }) => onmessage(data);
    queueMicrotask(() => channel && onopen?.());
    return {
        send: (message) => channel?.postMessage(message),
        close() {
            channel?.close();
            channel = null;
        },
    };
}
