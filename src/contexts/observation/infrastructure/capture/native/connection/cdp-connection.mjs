import { createPageChannel } from '../../page/delivery/page-channel.mjs';
import { createPendingCalls } from './pending-calls.mjs';

/** A CDP connection over a WebSocket: commands resolve with their result, other messages go to the page channel's subscribers. */
export function connectCdp(url, WebSocketImpl = WebSocket) {
  const socket = new WebSocketImpl(url);
  const calls = createPendingCalls();
  let next = 0, gone = false;
  const page = createPageChannel((method, params) => new Promise((resolve, reject) => { if (gone) { reject(new Error('CDP_DISCONNECTED')); return; } const id = ++next; calls.add(id, { resolve, reject }); try { socket.send(JSON.stringify({ id, method, params })); } catch (error) { calls.drop(id); reject(error); } }));
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('CDP_ATTACH_FAILED')), { once: true });
  });
  const closed = new Promise(resolve => socket.addEventListener('close', resolve, { once: true }));
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.id !== undefined) calls.answer(message);
    else page.dispatch(message.method, message.params);
  });
  closed.then(() => { gone = true; calls.failAll(() => new Error('CDP_DISCONNECTED')); });
  return {
    opened, closed, page,
    close: () => { try { socket.close(); } catch { /* already closed */ } },
  };
}
