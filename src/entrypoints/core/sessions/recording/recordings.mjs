import { access, appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { watchAppEvents } from '../../../../contexts/devices/infrastructure/android/app/app-events.mjs';
import { captureRenderedScreen } from '../../../../contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { startRecording } from '../../../../contexts/devices/infrastructure/screen/capture/screen-recording.mjs';
import { saveRoomError } from '../../../../contexts/housekeeping/domain/save-room.mjs';
import { createEvidence } from '../../../../contexts/observation/application/evidence/evidence.mjs';
import { createStepRecorder } from '../../../../contexts/observation/application/recording/step-recorder.mjs';
import { readRequest } from '../../../../contexts/observation/infrastructure/logs/storage/requests/request-store.mjs';
import { readSession } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { freeBytesOf } from '../../../../shared/files/disk/disk-free.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** Videos, prints, steps and the evidence folder of a session. */
export function createRecordings(core) {
  const recordingFiles = new Map();
  /** The sessions whose video the window is recording with the step by step. */
  const windowSteps = new Set();
  /** "projeto-branch-captura-2026-12-12_14-30-05.png": what it is, then when; a second one in the same second gets a number. */
  async function newRecordingFile({ sessionId, name, extension }) {
    const now = new Date(), two = value => String(value).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
    const base = (name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '').slice(0, 100) || sessionId?.slice(0, 8) || 'espelhamento';
    for (let copy = 1; ; copy += 1) {
      const file = await ownedPath(dataDir, `recordings/${base}-${stamp}${copy > 1 ? `-${copy}` : ''}.${extension}`);
      if (await access(file).then(() => false, () => true)) return file;
    }
  }
  const stepRecorder = createStepRecorder({ read: id => readSession(dataDir, id), logs: query => core.logs.queryLogs(query), readBody: readRequest, projectName: id => core.projects.projectName(id),
    watchPhone: (state, note) => state.platform === 'android' && state.device?.id && state.artifact?.appId ? watchAppEvents({ device: state.device.id, appId: state.artifact.appId, note }) : () => {} });
  const evidence = createEvidence({ dataDir, windowRecord: (sessionId, action, options) => core.window.windowTasks.ask('session.record', { sessionId, action, ...options }), steps: stepRecorder, live: id => core.sessions.coordinator.get(id), read: id => readSession(dataDir, id), logs: query => core.logs.queryLogs(query), captureScreen: captureRenderedScreen, controlScreen: (id, options) => core.control.printOf(id, options), startRecording, projectName: id => core.projects.projectName(id),
    webRecord: (id, action, params) => core.window.webBridge.command(id, action === 'start' ? 'Runner.recordStart' : 'Runner.recordStop', params) });

  const isVideo = extension => ['mp4', 'webm'].includes(extension);

  /** A video never takes the disk below what builds and the system need; a screenshot or a log file only has to fit. */
  async function makeRoom({ bytes = 0, video }) {
    const directory = await ownedPath(dataDir, 'recordings');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const noRoom = saveRoomError({ free: await freeBytesOf(directory), bytes, video });
    if (noRoom) throw new RunnerError(noRoom);
  }

  /** The window is about to record a session, with the step by step or without it. */
  async function windowStarts(sessionId, steps) {
    requireCondition(!evidence.recordingNow(sessionId), 'RECORDING_ALREADY_RUNNING');
    windowSteps.delete(sessionId);
    if (!steps) { stepRecorder.drop(sessionId); return; }
    windowSteps.add(sessionId);
    await stepRecorder.start(sessionId).catch(() => {});
  }

  /** One more piece of the file the window is saving. */
  async function append(payload) {
    await makeRoom({ bytes: payload.bytes?.byteLength, video: isVideo(payload.extension) });
    if (!recordingFiles.has(payload.id)) recordingFiles.set(payload.id, await newRecordingFile(payload));
    await appendFile(recordingFiles.get(payload.id), payload.bytes, { mode: 0o600 });
  }

  /** The window finished a file: its steps are written beside it and both join the session's evidence. */
  async function saveWindowFile({ id, sessionId, extension }) {
    const file = recordingFiles.get(id);
    recordingFiles.delete(id);
    const withSteps = isVideo(extension) && windowSteps.delete(sessionId);
    if (!file) {
      if (withSteps) stepRecorder.drop(sessionId);
      if (isVideo(extension) && sessionId) evidence.windowEnded(sessionId);
      throw new RunnerError('RECORDING_EMPTY');
    }
    if (withSteps) stepRecorder.end(sessionId);
    const steps = withSteps ? await stepRecorder.save(sessionId, file).catch(() => undefined) : undefined;
    // The file is already saved: failing to join the evidence never costs it.
    if (sessionId && (isVideo(extension) || extension === 'png')) await evidence.keep(sessionId, [file, ...(steps ? [steps] : [])])
      .catch(() => void core.notes.noticeInSession(sessionId, 'EVIDENCE_COPY_FAILED', `O arquivo ${path.basename(file)} está salvo na pasta de gravações, mas não entrou na evidência desta sessão. Anexe-o à parte.`));
    return { file, ...(steps ? { steps } : {}) };
  }

  return { evidence, stepRecorder, makeRoom, windowStarts, append, saveWindowFile };
}
