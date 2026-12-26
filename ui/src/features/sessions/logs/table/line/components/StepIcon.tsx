import { CircleX, Loader } from 'lucide-react';
import { stepLabels } from '../../../reading/constants/log-labels.constants';
import type { Step } from '../../../reading/types/log-model.types';

export function StepIcon({ state }: { state: Step['state'] }) {
  if (state === 'done') return <span className="log-level"><span className="sr-only">{stepLabels[state]}</span></span>;
  const Icon = state === 'failed' ? CircleX : Loader;
  return <span className="log-level" data-level={state === 'failed' ? 'error' : undefined} role="img" aria-label={stepLabels[state]}><Icon size={14} aria-hidden="true" /></span>;
}
