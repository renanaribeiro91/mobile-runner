// @ts-check
import { airplaySteps } from '../../domain/identity/iphone/airplay-steps.mjs';

/** @typedef {{ stop: () => void }} Stream */

/**
 * The screen of an iPhone with no cable: live from the moment the person picks this computer in its Screen Mirroring, and until then by `reserve`, with the way to do it shown beside the picture.
 * It changes from one to the other by itself, both ways.
 * @param {{ name: string, receiver: { name: string, watch: (phone: string, viewer: { onOpen: () => void, onFrame: (frame: any) => void, onEnd: () => void }) => Stream },
 *   reserve: (emit: (frame: any) => void) => Stream, emit: (frame: any) => void }} deps
 */
export function showWifiIphone({ name, receiver, reserve, emit }) {
  let stopped = false, live = false;
  /** @type {Stream | undefined} */
  let spare;
  const wait = () => {
    emit({ kind: 'hint', guide: airplaySteps(receiver.name) });
    /** @type {Stream} */
    const mine = reserve(frame => {
      if (stopped || live || (spare && spare !== mine)) return;
      // An iPhone too old for the reserve is still seen live: only that way is left to wait for.
      if (frame.kind !== 'end' || frame.reason !== 'IPHONE_WIFI_OLD_IOS') emit(frame);
    });
    spare = mine;
  };
  const line = receiver.watch(name, {
    onOpen() { live = true; spare?.stop(); spare = undefined; if (!stopped) emit({ kind: 'hint' }); },
    onFrame(frame) { if (!stopped) emit(frame); },
    onEnd() { live = false; if (!stopped) wait(); },
  });
  if (!live) wait();
  return { stop() { stopped = true; line.stop(); spare?.stop(); } };
}
