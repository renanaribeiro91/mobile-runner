import { useEffect, useRef, useState } from 'react';
import { explain, failure } from '../../../../../shared/runner/model/runner-error';
import { useRecorder } from '../../../../live-screen/recording/hooks/use-recorder';
import { saveFile } from '../../../../../shared/saved-file/model/save-file';
import { useSaved } from '../../../../../shared/saved-file/hooks/use-saved';
import { waitFor } from '../../../../../shared/timing/model/wait-for';
import { useWindowTask } from '../../../../../shared/window/hooks/use-window-task';
import { LIVE_WAIT_MS } from '../constants/use-screen-capture.constants.ts';
import type { Options } from '../types/use-screen-capture.types';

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
