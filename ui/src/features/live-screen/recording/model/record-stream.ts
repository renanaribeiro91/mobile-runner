import { invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { Saved } from '../../../../shared/saved-file/types/saved-file.types';
import type { Recording } from '../types/record-stream.types';

/** A still screen draws nothing and would give an empty video, so a frame is asked for every second. @returns the way to stop asking */
function keepDrawing(stream: MediaStream) {
  const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  const timer = track?.requestFrame ? setInterval(() => track.requestFrame?.(), 1000) : undefined;
  return () => clearInterval(timer);
}

/** Records the stream into a file of the core, piece by piece. `saved` answers once the recorder stops and the file is closed. */
export function recordStream({ stream, mimeType, owner, name, onStop, setNotice, setSaved }: Recording) {
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
  const file = { ...owner, id: crypto.randomUUID(), extension: mimeType.startsWith('video/mp4') ? 'mp4' : 'webm', name };
  let written: Promise<unknown> = Promise.resolve();
  // Each chunk goes to the core as it arrives, so a long recording never piles up in the page.
  let failure: unknown;
  const fail = (error: unknown) => { failure ??= error; if (recorder.state === 'recording') recorder.stop(); };
  recorder.ondataavailable = event => {
    if (!event.data.size) return;
    written = written.then(() => event.data.arrayBuffer()).then(buffer => invoke('recording.append', { ...file, bytes: new Uint8Array(buffer) })).catch(fail);
  };
  const stopDrawing = keepDrawing(stream);
  const saved = new Promise<Saved>((resolve, reject) => {
    recorder.onstop = () => {
      stopDrawing();
      for (const item of stream.getTracks()) item.stop();
      onStop.stopped(); setNotice('Salvando gravação…');
      // What was written before a failure is still a video: it is saved, and the failure is told.
      void written.then(() => invoke('recording.save', file))
        .then(result => { setNotice(failure ? explain(failure) : ''); setSaved(result as Saved); if (failure) reject(failure); else resolve(result as Saved); }, error => { setNotice(explain(failure ?? error)); reject(failure ?? error); })
        .finally(onStop.done);
    };
  });
  // The button shows the failure in the notice; only the agent waits for the answer.
  saved.catch(() => {});
  recorder.start(1000);
  return { recorder, saved };
}
