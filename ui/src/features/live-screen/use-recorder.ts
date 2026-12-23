import { useEffect, useRef, useState } from 'react';
import { explain, failure as failed } from '../../runner-error';
import type { Saved } from '../saved-file';
import { stepsWanted } from '../sessions/record-steps';

const recorderType = () => ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type)) ?? '';

/** Records any live picture (canvas or captured window) and saves it through the core into dataDir/recordings. */
export function useRecorder({ sessionId, name, source, setNotice, setSaved }: { sessionId?: string; name: string; source: () => MediaStream | null; setNotice: (text: string) => void; setSaved: (saved: Saved) => void }) {
  const owner = sessionId ? { sessionId } : {};
  const [recording, setRecording] = useState<{ recorder: MediaRecorder; started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const checking = useRef(false);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => { if (!document.hidden) setElapsed(Math.floor((Date.now() - recording.started) / 1000)); }, 500);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => () => { if (recording?.recorder.state === 'recording') recording.recorder.stop(); }, [recording]);
  const saving = useRef<Promise<Saved> | null>(null);
  /** Starts and answers once it is recording; the agent asks for it the same way the button does. */
  async function begin(steps = stepsWanted()) {
    if (recording) throw failed('RECORDING_ALREADY_RUNNING');
    const stream = source(); const mimeType = recorderType();
    if (!stream || !mimeType) throw failed('CORE_FAILURE');
    await window.runner.invoke('recording.check', { ...owner, ...(sessionId ? { steps } : {}) });
    start(stream, mimeType);
  }
  /** Stops and answers with the file. */
  async function finish() {
    const done = saving.current;
    if (!recording || !done) throw failed('RECORDING_NOT_RUNNING');
    if (recording.recorder.state === 'recording') recording.recorder.stop();
    return done;
  }
  function toggle() {
    if (recording) { void finish().catch(() => {}); return; }
    if (checking.current) return;
    checking.current = true;
    void begin().catch(error => setNotice(explain(error))).finally(() => { checking.current = false; });
  }
  function start(stream: MediaStream, mimeType: string) {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
    const id = crypto.randomUUID(); const extension = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
    let written: Promise<unknown> = Promise.resolve();
    // Each chunk goes to the core as it arrives, so a long recording never piles up in the page.
    let failure: unknown;
    const fail = (error: unknown) => { failure ??= error; if (recorder.state === 'recording') recorder.stop(); };
    recorder.ondataavailable = event => {
      if (!event.data.size) return;
      written = written.then(() => event.data.arrayBuffer()).then(buffer => window.runner.invoke('recording.append', { ...owner, id, extension, name, bytes: new Uint8Array(buffer) })).catch(fail);
    };
    // The screen draws only when the picture changes: a still screen would give an empty video, so a frame is asked for every second while recording.
    const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    const keep = track?.requestFrame ? setInterval(() => track.requestFrame?.(), 1000) : undefined;
    saving.current = new Promise<Saved>((resolve, reject) => {
      recorder.onstop = () => {
        clearInterval(keep);
        for (const item of stream.getTracks()) item.stop();
        setRecording(null); setElapsed(0); setNotice('Salvando gravação…');
        void written.then(() => { if (failure) throw failure; return window.runner.invoke('recording.save', { ...owner, id, extension, name }); })
          .then(result => { setNotice(''); setSaved(result as Saved); resolve(result as Saved); }, error => { setNotice(explain(error)); reject(error); });
      };
    });
    // The button shows the failure in the notice; only the agent waits for the answer.
    saving.current.catch(() => {});
    recorder.start(1000);
    setNotice(''); setRecording({ recorder, started: Date.now() });
  }
  return { recording, elapsed, toggle, begin, finish };
}
