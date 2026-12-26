// The requests of a shared route as the events of the DevTools collector's shape.
import { collectBody } from '../content/http-intake.mjs';
import { READABLE } from '../proxy/share-proxy.constants.mjs';

export const headerValues = headers => Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value)]));
const urlOf = req => `http://${req.headers.host}${req.url}`;

/** Follows one request to the app's server from its start; `answered` and `failed` report how it ended. */
export function watchExchange(req, observe) {
  const started = Date.now();
  const sent = collectBody(req);
  const requestBody = () => sent.size() && sent.fits() && READABLE.test(req.headers['content-type'] ?? '') ? { requestBody: { body: sent.buffer().toString('utf8') } } : {};
  return {
    answered(response, body, bodiesNotStored) {
      observe.onEvents([{ kind: 'http', method: req.method, url: urlOf(req), status: response.statusCode, durationMs: Date.now() - started,
        requestHeaders: headerValues(req.headers), responseHeaders: headerValues(response.headers), mimeType: String(response.headers['content-type'] ?? '').split(';')[0] || undefined,
        ...requestBody(), ...(body ? { responseBody: { body: body.toString('utf8') } } : {}), ...(bodiesNotStored ? { bodiesNotStored } : {}) }]);
    },
    // The app's server did not answer: the Network list says so, instead of the request vanishing.
    failed() {
      observe.onEvents([{ kind: 'http', method: req.method, url: urlOf(req), durationMs: Date.now() - started, failed: true, errorText: 'O servidor do app não respondeu.',
        requestHeaders: headerValues(req.headers), ...requestBody() }]);
    },
  };
}

export const reloadChannelFailed = req => ({ kind: 'http', method: req.method, url: urlOf(req), durationMs: 0, failed: true, errorText: 'O servidor do app não respondeu ao canal de recarga.', requestHeaders: headerValues(req.headers) });
