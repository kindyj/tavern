// HTTP calls and the seat token kept in this browser.

async function request(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The server did not answer. Is it still running?');
  return data;
}

export const api = {
  pregens: () => request('GET', '/api/pregens'),
  createRoom: (input) => request('POST', '/api/rooms', input),
  roomInfo: (roomId) => request('GET', `/api/rooms/${encodeURIComponent(roomId)}`),
  join: (roomId, input) => request('POST', `/api/rooms/${encodeURIComponent(roomId)}/join`, input),
};

// The seat token is what lets a refresh or a dropped connection put you back
// in your character. It never leaves this browser except to the game server.
const seatKey = (roomId) => `tavern.seat.${roomId}`;

export const seats = {
  get(roomId) {
    try { return localStorage.getItem(seatKey(roomId)); } catch { return null; }
  },
  set(roomId, token) {
    try { localStorage.setItem(seatKey(roomId), token); } catch { /* private mode: seat lasts until the tab closes */ }
  },
};

/** Small DOM builder: el('div', { class: 'x' }, 'text', childNode). Text is never parsed as HTML. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}
