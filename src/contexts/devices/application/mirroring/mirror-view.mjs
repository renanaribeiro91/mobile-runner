// @ts-check
import { iphoneView } from '../../domain/identity/iphone/iphone-view.mjs';
import { latestImageFirst } from '../session/control/control-screen.mjs';

/** @typedef {import('./phone-mirror.d.mts').Mirror} Mirror */
/** @typedef {import('./phone-mirror.d.mts').Shown} Shown */
/** @typedef {import('./phone-mirror.d.mts').Stream} Stream */
/** @typedef {import('./phone-mirror.d.mts').Ending} Ending */

/** @param {Mirror} mirror @param {Shown} entry @param {(frame: any) => void} emit @returns {Promise<Stream>} */
async function openPicture(mirror, { phone: { id, platform, name, connection, direct } }, emit) {
  if (platform === 'android') return mirror.androidStream(id, emit);
  const view = iphoneView({ connection, direct });
  if (view === 'direct') return mirror.directStream(id, emit);
  return view === 'cable' ? mirror.cableStream(name, emit) : mirror.wifiStream({ id, name }, emit);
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
      if (frame.kind === 'image' || frame.kind === 'video') painted = true;
      emit(frame.kind === 'meta' ? { ...frame, interactive: false } : frame);
    }).then(opened => { stream = opened; if (over) opened.stop(); }, error => finish({ reason: error?.code ?? 'SCREEN_STREAM_FAILED', detail: error?.details?.reason }));
  });
}
