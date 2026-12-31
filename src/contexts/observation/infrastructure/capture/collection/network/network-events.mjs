// The requests of a page, put together from the protocol's messages: one event per request, complete (every header, both bodies).
import { framesOf } from '../console/stack-frames.mjs';
import { STREAM_TYPES } from '../collector/cdp-collector.constants.mjs';

/** WebKit gives the stack as the list of frames or, on newer iOS, as the object that holds it. */
const webkitStack = stack => Array.isArray(stack) ? { callFrames: stack } : stack;
const noBody = status => [204, 304].includes(status) || (status >= 300 && status < 400);

/**
 * @param {{ ask(method: string, params?: object): Promise<any>, ordered(work: () => Promise<void>): void, push(event: object): void, now(): number }} deps
 * `ordered` keeps the events in the order the page produced them.
 */
export function createNetworkEvents({ ask, ordered, push, now }) {
  const requests = new Map();
  // WebKit's stopwatch stands still without a timeline, so a stamp difference that is not positive is not a measurement: arrival time is used.
  const lasted = (request, stamp) => {
    const reported = (stamp - request.started) * 1000, arrived = now() - request.arrivedAt;
    return reported > 0 ? reported : arrived > 0 ? arrived : undefined;
  };

  function finish(requestId, failed, params) {
    const request = requests.get(requestId);
    requests.delete(requestId);
    if (!request || params.canceled) return;
    const event = { kind: 'http', method: request.method, url: request.url, status: request.status, failed, errorText: failed ? params.errorText : undefined,
      durationMs: lasted(request, params.timestamp), ...(request.initiator?.length ? { initiator: request.initiator } : {}), requestHeaders: request.requestHeaders, responseHeaders: request.responseHeaders, mimeType: request.mimeType, ...(request.viaServiceWorker ? { viaServiceWorker: true } : {}),
      ...(params.encodedDataLength > 0 ? { size: params.encodedDataLength } : {}) };
    if (STREAM_TYPES.has(request.type)) { event.bodiesNotStored = request.type; ordered(async () => push(event)); return; }
    ordered(async () => {
      if (request.postData !== undefined) event.requestBody = { body: request.postData, base64Encoded: false };
      else if (request.hasPostData) { const posted = await ask('Network.getRequestPostData', { requestId }); if (posted?.postData) event.requestBody = { body: posted.postData, base64Encoded: false }; }
      if (!failed && !noBody(request.status)) {
        const response = await ask('Network.getResponseBody', { requestId });
        if (response) event.responseBody = { body: response.body, base64Encoded: response.base64Encoded };
      }
      push(event);
    });
  }

  function onMessage(method, params) {
    if (method === 'Network.requestWillBeSent') {
      if (params.redirectResponse && requests.has(params.requestId)) {
        const previous = requests.get(params.requestId);
        requests.delete(params.requestId);
        const redirect = { kind: 'http', method: previous.method, url: previous.url, status: params.redirectResponse.status, durationMs: lasted(previous, params.timestamp),
          requestHeaders: previous.requestHeaders, responseHeaders: params.redirectResponse.headers };
        ordered(async () => push(redirect));
      }
      if (params.type === 'Document' && !params.redirectResponse) ordered(async () => push({ kind: 'navigation', url: params.request?.url }));
      requests.set(params.requestId, { method: params.request?.method, url: params.request?.url, started: params.timestamp, arrivedAt: now(), type: params.type,
        requestHeaders: { ...params.request?.headers }, postData: params.request?.postData, hasPostData: params.request?.hasPostData,
        initiator: params.initiator?.stack ? framesOf(params.initiator.stack, 1) : framesOf(webkitStack(params.initiator?.stackTrace)) });
    } else if (method === 'Network.requestWillBeSentExtraInfo') { const request = requests.get(params.requestId); if (request) Object.assign(request.requestHeaders, params.headers); }
    else if (method === 'Network.responseReceived') {
      const request = requests.get(params.requestId);
      if (request) Object.assign(request, { ...(params.response?.fromServiceWorker ? { viaServiceWorker: true } : {}), status: params.response?.status, mimeType: params.response?.mimeType, responseHeaders: { ...params.response?.headers } });
    } else if (method === 'Network.responseReceivedExtraInfo') { const request = requests.get(params.requestId); if (request) Object.assign(request.responseHeaders ??= {}, params.headers); }
    else if (method === 'Network.loadingFinished') finish(params.requestId, false, params);
    else if (method === 'Network.loadingFailed') finish(params.requestId, true, params);
  }

  return { onMessage, clear: () => requests.clear() };
}
