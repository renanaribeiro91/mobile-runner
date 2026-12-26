import { LoaderCircle } from 'lucide-react';
import { messageFor } from '../../../../shared/runner/model/runner-error';
import { installStatus } from '../../../installs/model/install-status';
import { isActive, type InstallOperation } from '../../../../../../src/contexts/installs/domain/install-operation.mjs';

/** What an install did, read from the operation itself: its step while it runs, then how it ended and the warning when the app did not stay open. */
export function InstallResult({ operation, app, waiting = false, onOpen }: { operation: InstallOperation; app: string; waiting?: boolean; onOpen?: (id: string) => void }) {
  const [label] = installStatus(operation);
  const note = operation.state === 'DONE' || operation.state === 'UNKNOWN' ? operation.warning : operation.error;
  if (isActive(operation)) return <div className="notice" data-tone="warn" role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" />{waiting ? `Aguardando a instalação em ${operation.device.name} terminar.` : `${app}: ${label.toLowerCase()} em ${operation.device.name}.`}{onOpen && <> <button type="button" className="link" onClick={() => onOpen(operation.id)}>Ver em Sessões</button></>}</div>;
  if (operation.state === 'DONE') return <div className="notice" data-tone={operation.warning || operation.cleanupFailed ? 'warn' : 'ok'} role="status">{app} instalado em {operation.device.name}. Funciona sem o Runner.{operation.warning && <> {messageFor(operation.warning)}</>}{operation.cleanupFailed && <> {messageFor('INSTALL_CLEANUP_FAILED')}</>}</div>;
  return <div className="notice" data-tone={operation.state === 'FAILED' ? 'danger' : 'warn'} role={operation.state === 'FAILED' ? 'alert' : 'status'}>{app}: {label.toLowerCase()} em {operation.device.name}.{note && <> {messageFor(note)}{operation.state === 'FAILED' && operation.errorDetail ? ` Causa: ${operation.errorDetail}` : ''}</>}</div>;
}
