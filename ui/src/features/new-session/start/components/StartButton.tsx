import { LoaderCircle } from 'lucide-react';
import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import { LOOKS } from '../constants/start-button.constants.ts';
import type { StartState } from '../types/start-button.types';

/** The one button of the screen: it says what pressing it does now, or what is being done. */
export function StartButton({ state, busy, disabled, onPress }: { state: StartState; busy: boolean; disabled: boolean; onPress: () => void }) {
  const { label, icon: Icon } = LOOKS[state];
  return <button className="primary" type="button" onClick={onPress} disabled={disabled} aria-busy={busy}>
    {Icon ? <Icon size={iconSize.md} aria-hidden="true" /> : <LoaderCircle size={16} className="spin" aria-hidden="true" />}{label}</button>;
}
