import { invoke } from '../../../../shared/runner/model/runner';
import { useEffect, useRef, useState } from 'react';
import { explain, failure as failed } from '../../../../shared/runner/model/runner-error';
import type { Saved } from '../../../../shared/saved-file/types/saved-file.types';
import { stepsWanted } from '../../../sessions/device/capture/model/record-steps';
import { recordStream } from '../model/record-stream';

const recorderType = () => ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type)) ?? '';

/** Records any live picture (canvas or captured window) and saves it through the core into dataDir/recordings. */
export function useRecorder({ sessionId, name, source, setNotice, setSaved }: { sessionId?: string; name: string; source: () => MediaStream | null; setNotice: (text: string) => void; setSaved: (saved: Saved) => void }) {
  const owner = sessionId ? { sessionId } : {};
  const [recording, setRecording] = useState<{ recorder: MediaRecorder; started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  /** From the first request until the file is saved: as of now, not as of the last render, so two requests never open two recorders. */
  const busy = useRef(false);
  const running = useRef<MediaRecorder | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => { if (!document.hidden) setElapsed(Math.floor((Date.now() - recording.started) / 1000)); }, 500);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => { gone.current = false; return () => { gone.current = true; if (running.current?.state === 'recording') running.current.stop(); }; }, []);
  const saving = useRef<Promise<Saved> | null>(null);
  /** Starts and answers once it is recording; the agent asks for it the same way the button does. */
  async function begin(steps = stepsWanted()) {
    if (busy.current) throw failed('RECORDING_ALREADY_RUNNING');
    busy.current = true;
    let stream: MediaStream | null = null, checked = false;
    try {
      const mimeType = recorderType();
      if (!mimeType) throw failed('CORE_FAILURE');
      await invoke('recording.check', { ...owner, ...(sessionId ? { steps } : {}) });
      checked = true;
      stream = gone.current ? null : source();
      if (!stream) throw failed('CORE_FAILURE');
      start(stream, mimeType);
    } catch (error) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      busy.current = false;
      // Saving nothing tells the core this recording is over.
      if (checked) void invoke('recording.save', { ...owner, id: crypto.randomUUID(), extension: 'mp4', name }).catch(() => {});
      throw error;
    }
  }
  /** Stops and answers with the file. */
  async function finish() {
    const done = saving.current, recorder = running.current;
    if (!recorder || !done) throw failed('RECORDING_NOT_RUNNING');
    if (recorder.state === 'recording') recorder.stop();
    return done;
  }
  function toggle() {
    if (running.current) { void finish().catch(() => {}); return; }
    if (!busy.current) void begin().catch(error => setNotice(explain(error)));
  }
  function start(stream: MediaStream, mimeType: string) {
    const { recorder, saved } = recordStream({ stream, mimeType, owner, name, setNotice, setSaved,
      onStop: { stopped: () => { setRecording(null); setElapsed(0); }, done: () => { running.current = null; busy.current = false; } } });
    saving.current = saved;
    running.current = recorder;
    setNotice(''); setRecording({ recorder, started: Date.now() });
  }
  return { recording, elapsed, toggle, begin, finish };
}
