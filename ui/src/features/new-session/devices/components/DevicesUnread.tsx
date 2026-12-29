import { useRunner } from '../../../../shared/runner/hooks/use-runner';
import { errorOf, explain } from '../../../../shared/runner/model/runner-error';
import { SOLVED_IN_SETTINGS } from '../constants/devices-unread.constants';

/** The devices could not be listed: why, the way to Ajustes when it is solved there, and the list read again once something is installed or accepted. */
export function DevicesUnread({ error, onSettings, onRetry }: { error: unknown; onSettings: () => void; onRetry: () => void }) {
  const inSettings = SOLVED_IN_SETTINGS.includes(errorOf(error).code);
  useRunner('doctor.install', payload => { if (inSettings && payload?.status === 'installed') onRetry(); });
  return <div className="notice" data-tone="warn" role="alert">
    <span>O Runner não conseguiu listar os aparelhos.{inSettings ? ` ${explain(error)}` : ''}</span>
    {inSettings && <button type="button" onClick={onSettings}>Abrir Ajustes</button>}
    <button type="button" className="link" onClick={onRetry}>Tentar de novo</button></div>;
}
