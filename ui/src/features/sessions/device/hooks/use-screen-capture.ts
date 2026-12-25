import { useEffect, useRef, useState, type RefObject } from 'react';
import { explain, failure } from '../../../../shared/runner/runner-error';
import { useRecorder } from '../../../live-screen/hooks/use-recorder';
import type { ScreenStatus } from '../../../live-screen/hooks/use-live-screen';
import { saveFile, useSaved } from '../../../../shared/components/saved-file';
import { waitFor } from '../../../../shared/model/wait-for';
import { useWindowTask } from '../../../../shared/model/window-tasks';

const LIVE_WAIT_MS = 30000;

type Options = { sessionId: string; fileName: string; canvas: RefObject<HTMLCanvasElement | null>; status: ScreenStatus; shot: () => Promise<Uint8Array | null>; onKeep: (keep: boolean) => void; setNotice: (text: string) => void };

/** The picture of the device saved as an image or a video, asked by the buttons or by the agent. `onKeep` holds the picture on while it records and while the agent waits for it. */
export function useScreenCapture({ sessionId, fileName, canvas, status, shot, onKeep, setNotice }: Options) {
  const [held, setHeld] = useState(0);
  const [saved, setSaved] = useSaved();
  const { recording, elapsed, toggle, begin, finish } = useRecorder({ sessionId, name: `${fileName}-gravacao`, source: () => canvas.current?.captureStream(30) ?? null, setNotice, setSaved });
  const keep = Boolean(recording) || held > 0;
  useEffect(() => onKeep(keep), [keep, onKeep]);
  const live = useRef(false);
  live.current = status === 'live';
  useWindowTask(`session.record:${sessionId}`, async payload => {
    if (payload.action === 'stop') return finish();
    setHeld(count => count + 1);
    try {
      if (!await waitFor(() => live.current, LIVE_WAIT_MS)) throw failure('SCREEN_STREAM_FAILED');
      await begin(payload.steps === true);
      return { recording: true };
    } finally { setHeld(count => count - 1); }
  });
  const capture = () => {
    setNotice('');
    void shot().then(bytes => { if (!bytes) throw failure('CORE_FAILURE'); return saveFile(sessionId, 'png', `${fileName}-captura`, bytes); }).then(setSaved, error => setNotice(explain(error)));
  };
  return { recording: Boolean(recording), elapsed, toggle, capture, saved };
}
