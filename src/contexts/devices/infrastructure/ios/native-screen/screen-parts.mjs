// @ts-check
import { COMPLETE, HEADER, SIZE } from './iphone-screen.constants.mjs';

/** What the iPhone's program writes, as the frames every screen uses. `meta` has the size as the person sees it, and how the video, which is always standing, is cut and turned for that. @param {(frame: any) => void} emit */
export function readParts(emit) {
  /** @type {Buffer[]} */
  let kept = [];
  let bytes = 0, wanted = HEADER;
  return (/** @type {Buffer} */ chunk) => {
    kept.push(chunk); bytes += chunk.length;
    if (bytes < wanted) return;
    let all = kept.length === 1 ? kept[0] : Buffer.concat(kept);
    while (all.length >= HEADER) {
      const end = HEADER + all.readUInt32BE(0);
      if (all.length < end) break;
      const kind = all[4], content = all.subarray(HEADER, end);
      all = all.subarray(end);
      if (kind === SIZE) {
        const { width, height, turn } = JSON.parse(String(content)), lying = turn % 180 !== 0;
        emit({ kind: 'meta', width: lying ? height : width, height: lying ? width : height, cut: { width, height, turn }, interactive: false });
      } else emit({ kind: 'video', key: kind === COMPLETE, data: new Uint8Array(content) });
    }
    kept = all.length ? [all] : []; bytes = all.length;
    wanted = all.length >= HEADER ? HEADER + all.readUInt32BE(0) : HEADER;
  };
}
