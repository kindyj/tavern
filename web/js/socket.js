// The live connection to a table. Reconnects by itself; every reconnect gets a
// fresh snapshot, so nothing is lost while the connection was down.

const RETRY_MS = [500, 1000, 2000, 4000, 8000];

/**
 * @param {{ roomId: string, token: string,
 *           onMessage(message: object): void,
 *           onStatus(status: 'connecting' | 'open' | 'closed' | 'refused'): void }} options
 */
export function connect({ roomId, token, onMessage, onStatus }) {
  let socket = null;
  let attempt = 0;
  let stopped = false;

  function open() {
    onStatus('connecting');
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${scheme}://${location.host}/ws`);
    socket.addEventListener('open', () => {
      attempt = 0;
      socket.send(JSON.stringify({ type: 'hello', roomId, token }));
      onStatus('open');
    });
    socket.addEventListener('message', (event) => onMessage(JSON.parse(event.data)));
    socket.addEventListener('close', (event) => {
      if (stopped) return;
      if (event.code === 4001) {
        // The server does not know this seat: retrying will not help.
        stopped = true;
        return onStatus('refused');
      }
      onStatus('closed');
      setTimeout(open, RETRY_MS[Math.min(attempt++, RETRY_MS.length - 1)]);
    });
  }
  open();

  return {
    send(message) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
  };
}
