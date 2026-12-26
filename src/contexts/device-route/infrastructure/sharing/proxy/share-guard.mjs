import { createHash, timingSafeEqual } from 'node:crypto';
import { shareEntryPath } from '../../../domain/share.mjs';
import { headerValues } from '../observer/share-events.mjs';

const digest = value => createHash('sha256').update(value).digest();
const sameSecret = (left, right) => timingSafeEqual(digest(left), digest(right));
// On a channel the Mac itself opened to the device (adb reverse, the iPhone's relay) every client is this Mac's loopback: the address tells nothing,
// so it is not asked (a page restored from the WebView's cache, or an app reopened without its link, still passes); Host and Origin still are.
const loopback = address => /^(?:127\.|::1$|::ffff:127\.)/.test(address ?? '');

/**
 * Who passes through a shared route. `own` holds the `host:port` names of this route, `hosts` those of every route of the session, `devices` the
 * addresses that opened the link.
 */
export function createShareGuard({ token, trustedChannel, devices, hosts, own, isOpen, observe }) {
  // Address alone is not enough: Host and Origin must name this route (or a sibling route of the same session),
  // otherwise any page on an authorized machine could reach the dev server through DNS rebinding or a cross-site WebSocket.
  const refusal = req => !isOpen() ? 'a rota está fechada' : !own.has(req.headers.host ?? '') ? `o Host ${req.headers.host ?? '(vazio)'} não é desta rota`
    : req.headers.origin && !hosts.has(req.headers.origin.replace(/^http:\/\//, '')) ? `a origem ${req.headers.origin} não é desta sessão`
      : devices.has(req.socket.remoteAddress) || (trustedChannel && loopback(req.socket.remoteAddress)) ? '' : `o endereço ${req.socket.remoteAddress} não abriu o link desta sessão`;
  return {
    /** Opening the tokened link authorizes the device's address; true when this request was that. */
    entered(req) {
      if (!sameSecret(req.url ?? '', shareEntryPath(token)) || !own.has(req.headers.host ?? '')) return false;
      devices.add(req.socket.remoteAddress);
      return true;
    },
    authorized: req => !refusal(req),
    // A refused request is never silent: the Network list of the session shows it with why (address, Host, Origin), the link's token never.
    refused: req => observe?.onEvents([{ kind: 'http', method: req.method, url: `http://${req.headers.host ?? ''}${(req.url ?? '').startsWith('/__share/') ? '/__share/…' : req.url}`, status: 403, durationMs: 0, failed: true,
      errorText: `Recusado pela rota do Runner: ${refusal(req) || 'link inválido'}.`, requestHeaders: headerValues({ ...req.headers }) }]),
  };
}
