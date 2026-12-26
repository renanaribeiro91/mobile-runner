// @ts-check
import { iphoneView } from '../../domain/identity/iphone/iphone-view.mjs';
import { latestImageFirst, startControlScreen } from '../session/control/control-screen.mjs';

/** @typedef {import('./phone-mirror.d.mts').Mirror} Mirror */
/** @typedef {import('./phone-mirror.d.mts').Shown} Shown */
/** @typedef {import('./phone-mirror.d.mts').Stream} Stream */
/** @typedef {import('./phone-mirror.d.mts').Ending} Ending */

export const appleTaken = (/** @type {Mirror} */ mirror, /** @type {Shown} */ entry) => [...mirror.shown.values()].some(other => other !== entry && other.view === 'mirroring');
export const viewOf = (/** @type {Mirror} */ mirror, /** @type {Shown} */ entry) => iphoneView({ connection: entry.phone.connection, automatorOff: entry.automatorFailed || !(mirror.automatorAllowed() || mirror.sessionAgent(entry.phone.id)) });

/** @param {Mirror} mirror @param {Shown} entry @param {(frame: any) => void} emit @returns {Promise<Stream>} */
async function openPicture(mirror, entry, emit) {
  const { id, platform, name } = entry.phone;
  if (platform === 'android') return mirror.androidStream(id, emit);
  if (entry.view === 'cable') return mirror.cableStream(name, emit);
  if (entry.view === 'mirroring') return mirror.mirroringStream(emit);
  return startControlScreen({ source: () => (mirror.sessionAgent(id) ?? (entry.agent ??= mirror.createAgent(id))).screen(), stream: mirror.agentStream, emit, ...(appleTaken(mirror, entry) ? {} : { other: mirror.mirroringStream }) });
}

/** Shows the phone until its picture ends. @param {Mirror} mirror @param {Shown} entry @returns {Promise<Ending>} */
export function showPicture(mirror, entry) {
  return new Promise(resolve => {
    /** @type {Stream | undefined} */
    let stream;
    let over = false, painted = false;
    const emit = latestImageFirst(frame => mirror.post(entry.phone.id, frame));
    const finish = (/** @type {Ending} */ ending) => {
      if (over) return;
      over = true; entry.finish = undefined;
      stream?.stop(); emit.stop();
      resolve({ painted, ...ending });
    };
    entry.finish = finish;
    openPicture(mirror, entry, frame => {
      if (over) return;
      if (frame.kind === 'end') { finish({ reason: frame.reason, detail: frame.detail }); return; }
      if (frame.kind === 'image' || frame.kind === 'h264') painted = true;
      emit(frame.kind === 'meta' ? { ...frame, interactive: false } : frame);
    }).then(opened => { stream = opened; if (over) opened.stop(); }, error => finish({ reason: error?.code ?? 'SCREEN_STREAM_FAILED', detail: error?.details?.reason }));
  });
}
