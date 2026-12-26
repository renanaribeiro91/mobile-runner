import { useState } from 'react';
import { KEY } from '../constants/record-steps.constants.ts';
import { stepsWanted } from '../model/record-steps';

export function useRecordSteps() {
  const [on, setOn] = useState(stepsWanted);
  return [on, () => { try { localStorage.setItem(KEY, on ? 'off' : 'on'); } catch { /* kept for this screen only */ } setOn(!on); }] as const;
}
