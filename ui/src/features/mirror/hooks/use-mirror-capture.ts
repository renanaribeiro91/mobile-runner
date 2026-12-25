import { useEffect, useState } from 'react';
import { failure } from '../../../shared/runner/runner-error';
import { useRecorder } from '../../live-screen/hooks/use-recorder';
import { saveFile, useSaved } from '../../../shared/components/saved-file';
import { waitFor } from '../../../shared/model/wait-for';
import { useWindowTask } from '../../../shared/model/window-tasks';
import { phonesImage, phonesStream } from '../model/compose';
import type { usePhones } from './use-phones';
import type { Stage } from './use-stage';

const LIVE_WAIT_MS = 30000;
const SHOW_WAIT_MS = 6000;

type Options = { stage: Stage; read: ReturnType<typeof usePhones>['read']; setNotice: (text: string) => void };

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
