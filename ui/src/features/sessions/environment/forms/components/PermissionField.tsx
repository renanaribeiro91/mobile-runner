import { useState } from 'react';
import { ENVIRONMENT_FIELDS, ENVIRONMENT_PERMISSIONS } from '../../../../../../../src/contexts/devices/domain/control/environment/environment-panel.constants.mjs';
import type { Platform } from '../../panel/types/environment-memory.types';
import type { Environment } from '../../panel/hooks/use-environment';

/** One permission of the app, given or taken; restoring them all is asked first. */
export function PermissionField({ platform, environment: { available, busy, run }, onReset }: { platform: Platform; environment: Environment; onReset: () => void }) {
  const permissions = ENVIRONMENT_PERMISSIONS[platform];
  const [permission, setPermission] = useState(permissions[0]?.[0] ?? '');
  const label = permissions.find(([id]) => id === permission)?.[1] ?? 'Permissão';
  return <div className="env-row"><span className="env-label">Permissão</span>
    <div className="env-field"><select aria-label="Permissão" value={permission} onChange={event => setPermission(event.target.value)}>{permissions.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
      <fieldset className="env-seg"><legend className="sr-only">Ação da permissão</legend>
        <button type="button" className="env-action" disabled={busy} onClick={() => void run(ENVIRONMENT_FIELDS.grant, { params: { permission }, said: `${label}: concedida` })}>Conceder</button>
        <button type="button" className="env-action" disabled={busy} onClick={() => void run(ENVIRONMENT_FIELDS.revoke, { params: { permission }, said: `${label}: retirada` })}>Retirar</button>
        {available(ENVIRONMENT_FIELDS.reset) && <button type="button" className="danger env-action" disabled={busy} onClick={onReset}>Restaurar</button>}</fieldset></div></div>;
}
