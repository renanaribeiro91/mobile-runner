// @ts-check
import { airplaySteps } from '../../domain/identity/iphone/airplay-steps.mjs';

/** @typedef {{ stop: () => void }} Stream */
/** @typedef {{ name: string, watch: (phone: string, viewer: { onOpen: () => void, onFrame: (frame: any) => void, onEnd: () => void, onName?: () => void }) => Stream }} Receiver */

/**
 * The screen of an iPhone with no cable: live from the moment the person picks this computer in its Screen Mirroring. Until then, and again when it stops, the window waits with the way to do it;
 * `reserve` is a picture that is already there without asking anything (a session's open control) and is shown meanwhile instead.
 * @param {{ name: string, receiver: Receiver, reserve?: (emit: (frame: any) => void) => Stream, emit: (frame: any) => void }} deps
 */
export function showWifiIphone({ name, receiver, reserve, emit }) {
  let stopped = false, live = false;
  /** @type {Stream | undefined} */
  let spare;
  const wait = () => {
    if (!reserve) { emit({ kind: 'hint', guide: airplaySteps(receiver.name) }); return; }
    /** @type {Stream} */
    const mine = reserve(frame => { if (!stopped && !live && (!spare || spare === mine)) emit(frame); });
    spare = mine;
  };
  const line = receiver.watch(name, {
    onOpen() { live = true; spare?.stop(); spare = undefined; if (!stopped) emit({ kind: 'hint' }); },
    onFrame(frame) { if (!stopped) emit(frame); },
    onEnd() { live = false; if (!stopped) wait(); },
    // The steps say the name to pick: a new one is told while the person still has to.
    onName() { if (!live && !stopped && !reserve) wait(); },
  });
  if (!live) wait();
  return { stop() { stopped = true; line.stop(); spare?.stop(); } };
}
