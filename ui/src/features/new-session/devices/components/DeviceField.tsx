import { InstallTool } from '../../../requirements/tools/components/InstallTool';
import { targetFor } from '../../../requirements/tools/model/install-target';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';
import { MissingPhone } from '../../../phone-setup/components/MissingPhone';
import { deviceUsable } from '../../install/model/device-label';
import { DeviceOptions } from './DeviceOptions';
import { DeviceTools } from './DeviceTools';
import { Segmented } from '../../choice/components/Segmented';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';
import type { TargetDevices } from '../hooks/use-target-devices';
import { nothingListed } from '../model/device-text';

/** The device the app goes to: the list, what to do when it is empty or could not be read, and the Android profile when there is a choice. */
export function DeviceField({ platform, target, choice: { selection, objective, changeField }, installer }: { platform: 'android' | 'ios'; target: TargetDevices; choice: SessionChoice; installer?: Installer }) {
  const { devices, used, listed, reread } = target;
  const chosen = selection.device;
  const emulator = platform === 'android' && devices?.some(device => device.state === 'IMAGE_MISSING') ? targetFor('android-emulator') : null;
  const tools = <DeviceTools platform={platform} {...(installer ? { installer } : {})} onCreated={(device, { select }) => { if (select) changeField('device', device.id); reread(); }}
    deletable={listed?.created ? listed : undefined} onDeleted={() => { changeField('device', ''); reread(); }} />;
  const severalUsable = (devices?.filter(device => deviceUsable(device.state)).length ?? 0) > 1;
  return <>
    {target.failed ? <div className="notice" data-tone="warn" role="alert">O Runner não conseguiu listar os aparelhos.{' '}
      <button type="button" className="link" onClick={reread}>Tentar de novo</button></div>
      : devices?.length === 0 ? <p className="hint">{nothingListed(objective, platform)}{' '}{tools}</p>
      : <div className="field"><label htmlFor="new-session-device">Aparelho</label>
        <select id="new-session-device" value={chosen} disabled={devices === null} onChange={event => changeField('device', event.target.value)}>
          <option value="">{devices === null ? 'Procurando…' : !chosen && used && severalUsable ? `Automático (${used.name})` : 'Automático'}</option>
          {devices && chosen && !listed && <option value={chosen} disabled>Aparelho escolhido (indisponível agora)</option>}
          {devices && <DeviceOptions devices={devices} />}
        </select>
        {emulator && installer && <InstallTool target={emulator} installer={installer} />}
        {tools}</div>}
    {devices && !target.failed && <MissingPhone platform={platform} devices={devices} />}
    {target.hasWorkProfile && <Segmented name="new-session-android-user" label="Instalar no perfil" value={target.androidUser} onChange={value => changeField('androidUser', value)}
      options={[{ value: 'work', label: 'Trabalho' }, { value: 'personal', label: 'Pessoal' }]} />}
  </>;
}
