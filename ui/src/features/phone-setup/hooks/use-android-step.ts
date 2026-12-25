import { useEffect, useState } from 'react';
import { invoke } from '../../../shared/runner/runner';
import { LOOK_MS } from '../model/use-android-step.constants.ts';
import type { Step } from '../model/use-android-step.types';

/** How far the Android phone near this computer got, followed while its steps are on the screen. */
export function useAndroidStep() {
  const [step, setStep] = useState<Step>('none');
  useEffect(() => {
    let live = true, timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const found = await invoke('devices.nearby', {}).catch(() => null) as { step?: Step } | null;
      if (!live) return;
      setStep(found?.step ?? 'none');
      timer = setTimeout(look, LOOK_MS);
    };
    void look();
    return () => { live = false; clearTimeout(timer); };
  }, []);
  return step;
}
