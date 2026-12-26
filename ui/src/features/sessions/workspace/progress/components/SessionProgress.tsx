import { isUncertain } from '../../../../../../../src/shared/domain/sessions/states/session-states.mjs';
import type { Session } from '../../../shared/state/types/session.types';
import { LINKED_STEP, PHASE_STEPS } from '../constants/session-phases.constants';
import { readiness } from '../../../shared/state/model/session-text';
import { terminalStates } from '../../../shared/state/model/status';
import { useDuration } from '../../../shared/time/hooks/use-duration';
import { pollStalledText } from '../../../shared/polling/constants/use-poll-health.constants.ts';
import { useSessionPhases } from '../hooks/use-session-phases';

/** One quiet line while the session gets ready: where it is among copy, dependencies, prepare and start, with how long it has taken and what it is doing now. */
export function SessionProgress({ session }: { session: Session }) {
  const waiting = !terminalStates.has(session.state) && !isUncertain(session) && session.state !== 'APP_READY' && !readiness(session);
  const { codes, linkedNotes, phaseNote, showNotice } = useSessionPhases(session.id, waiting);
  const elapsed = useDuration({ createdAt: session.createdAt, ended: false }, waiting);
  if (!waiting) return null;
  const steps = linkedNotes.length ? [...PHASE_STEPS.slice(0, 3), LINKED_STEP, ...PHASE_STEPS.slice(3)] : PHASE_STEPS;
  const current = Math.max(0, ...steps.map(([, group], index) => codes.some(code => group.includes(code)) ? index : 0));
  return <><ol className="steps" aria-label="Etapas da sessão">{steps.map(([label], index) =>
    <li key={label} data-state={index < current ? 'done' : index === current ? 'active' : 'todo'} aria-current={index === current ? 'step' : undefined}>{label}</li>)}</ol>
    {(elapsed || phaseNote) && <p className="hint" data-testid="phase-progress">{[phaseNote, elapsed && `em andamento há ${elapsed}`].filter(Boolean).join(' · ')}</p>}
    {linkedNotes.length > 0 && <p className="hint" role="status" data-testid="linked-progress">{linkedNotes.at(-1)}</p>}
    {showNotice && <p className="hint" role="status">{pollStalledText}</p>}</>;
}
