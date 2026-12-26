// @ts-check
import { freeBytesOf } from '../../../../shared/files/disk/disk-free.mjs';
import { createEvidenceFolder } from './evidence-folder.mjs';
import { createEvidenceSession } from './evidence-session.mjs';
import { createSessionRecordings } from '../recording/recordings.mjs';
import { createScreenshots } from './screenshots.mjs';

/**
 * Screenshots, videos and the evidence folder of a session, all inside dataDir.
 * @param {{ dataDir: string, live: (id: string) => any, read: (id: string) => Promise<{ root: string, state: any }>, logs: (query: object) => Promise<any[]>,
 *   captureScreen: (platform: string, device: string) => Promise<Buffer>, controlScreen?: (sessionId: string, options?: { start?: boolean }) => Promise<string>, startRecording: (platform: string, device: string, file: string) => Promise<{ stop: () => Promise<string[]> }>,
 *   steps?: ReturnType<typeof import('../recording/step-recorder.mjs').createStepRecorder>, windowRecord?: (sessionId: string, action: 'start' | 'stop', options?: { steps: boolean }) => Promise<any>, webRecord?: (sessionId: string, action: 'start' | 'stop', params?: { file: string }) => Promise<any>, projectName?: (id: string) => Promise<string>, freeBytes?: (directory: string) => Promise<number>, now?: () => Date, stopPatienceMs?: number }} deps
 */
export function createEvidence({ dataDir, live, read, logs, captureScreen, controlScreen, startRecording, windowRecord, webRecord, steps, projectName = async id => id,
  freeBytes = freeBytesOf, now = () => new Date(), stopPatienceMs }) {
  const session = createEvidenceSession({ dataDir, live });
  const { view, capture } = createScreenshots({ session, captureScreen, controlScreen, now });
  const recordings = createSessionRecordings({ session, live, startRecording, windowRecord, webRecord, steps, freeBytes, now, stopPatienceMs });
  return { capture, view, ...recordings, evidence: createEvidenceFolder({ dataDir, read, logs, projectName, now }) };
}
