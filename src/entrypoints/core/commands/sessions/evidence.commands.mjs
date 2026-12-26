import { readFile, readdir } from 'node:fs/promises';
import { readReceipt } from '../../../../contexts/build/infrastructure/artifacts/artifact-receipt.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** Prints, videos and the evidence folder. */
export const evidenceCommands = core => ({
  'artifact.reveal': async payload => ({ file: (await readReceipt(dataDir, payload.sessionId)).file }),
  'artifact.screenshot': async payload => {
    const shot = async (/** @type {string} */ file) => readFile(await ownedPath(dataDir, file, { existing: true }));
    const latest = async () => {
      const directory = `artifacts/${payload.sessionId}/captures`;
      const names = (await readdir(await ownedPath(dataDir, directory, { existing: true }))).filter(name => name.endsWith('.png')).sort();
      return shot(`${directory}/${names.at(-1)}`);
    };
    const png = await shot(`artifacts/${payload.sessionId}/screen.png`).catch(() => null)
      ?? (core.sessions.coordinator.get(payload.sessionId) ? (await core.recordings.evidence.view(payload.sessionId).catch(() => null))?.dataUrl : null)
      ?? await latest().catch(() => null);
    if (!png) throw Object.assign(new Error(), { code: 'SCREENSHOT_UNAVAILABLE' });
    return { dataUrl: typeof png === 'string' ? png : `data:image/png;base64,${png.toString('base64')}` };
  },
  'recording.check': async payload => {
    await core.recordings.makeRoom({ video: true });
    if (payload.sessionId) await core.recordings.windowStarts(payload.sessionId, payload.steps);
    return { ok: true };
  },
  'recording.append': async payload => { await core.recordings.append(payload); return { ok: true }; },
  'recording.save': payload => core.recordings.saveWindowFile(payload),
  'session.capture': payload => core.recordings.evidence.capture(payload.sessionId),
  'session.record': async payload => payload.action === 'start' ? await core.recordings.evidence.recordStart(payload.sessionId, { withSteps: payload.steps === true }) : await core.recordings.evidence.recordStop(payload.sessionId),
  'session.evidence': async payload => {
    await core.recordings.makeRoom({ video: false });
    return core.recordings.evidence.evidence(payload.sessionId, payload);
  },
});
