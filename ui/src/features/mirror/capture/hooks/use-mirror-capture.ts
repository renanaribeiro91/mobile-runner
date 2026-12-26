import { useEffect, useState } from 'react';
import { failure } from '../../../../shared/runner/model/runner-error';
import { useRecorder } from '../../../live-screen/recording/hooks/use-recorder';
import { saveFile } from '../../../../shared/saved-file/model/save-file';
import { useSaved } from '../../../../shared/saved-file/hooks/use-saved';
import { waitFor } from '../../../../shared/timing/model/wait-for';
import { useWindowTask } from '../../../../shared/window/hooks/use-window-task';
import { phonesImage, phonesStream } from '../../stage/model/compose';
import { LIVE_WAIT_MS, SHOW_WAIT_MS } from '../constants/use-mirror-capture.constants.ts';
import type { Options } from '../types/use-mirror-capture.types';

/** One image or one video of every phone on screen, asked by the buttons or by the agent. */
export function useMirrorCapture({ stage, read, setNotice }: Options) {
  const [held, setHeld] = useState(0);
  const [saved, setSaved] = useSaved();
  const { recording, elapsed, toggle, begin, finish } = useRecorder({ name: 'espelhamento-gravacao', source: () => phonesStream(stage.ordered), setNotice, setSaved });
  const empty = stage.on.length === 0;
  useEffect(() => { if (empty && recording) void finish().catch(() => {}); }, [empty, recording, finish]);
  async function capture() {
    const file = await saveFile(undefined, 'png', 'espelhamento-captura', await phonesImage(stage.ordered()));
    setSaved(file); setNotice('');
    return file;
  }
  async function show(device: unknown) {
    const found = await read();
    const phone = found?.phones.find(item => item.id === device);
    if (!found || !phone) throw failure('DEVICE_UNREACHABLE');
    if (!stage.has(phone.id)) {
      if (stage.count() >= found.limit) throw failure('MIRROR_LIMIT');
      stage.add(phone);
    }
    await waitFor(() => stage.isLive(phone.id), SHOW_WAIT_MS);
    return stage.showing();
  }
  // The agent asks for the same actions the buttons run.
  useWindowTask('mirror', async payload => {
    if (payload.action === 'show') return show(payload.device);
    if (payload.action === 'hide') { stage.remove(String(payload.device)); return stage.showing(); }
    if (payload.action === 'record_stop') return finish();
    setHeld(count => count + 1);
    try {
      if (!await waitFor(stage.allLive, LIVE_WAIT_MS)) throw failure(stage.count() ? 'MIRROR_NOT_LIVE' : 'MIRROR_EMPTY');
      if (payload.action === 'capture') return await capture();
      await begin();
      return { recording: true };
    } finally { setHeld(count => count - 1); }
  });
  return { recording: Boolean(recording), elapsed, toggle, capture, saved, keep: Boolean(recording) || held > 0 };
}
