import { InstallTool, targetFor } from '../../../requirements/components/install-tool';
import type { Installer } from '../../../requirements/model/install-tool.types';
import { MissingPhone } from '../../../phone-setup/components/PhoneSetup';
import { deviceLabel, deviceNote, deviceUsable } from '../../install/components/install-file';
import { Segmented } from '../../components/Segmented';
import type { Objective } from '../../model/session-choice.types';
import type { SessionChoice } from '../../hooks/use-session-choice';
import type { TargetDevices } from '../hooks/use-target-devices';
import { CreateDevice, DeleteDevice } from './virtual-devices';

const nothingListed = (objective: Objective, platform: 'android' | 'ios') => objective === 'branch' ? 'Nenhum aparelho conectado. O Runner só vai gerar o app.'
  : `Nenhum aparelho disponível. ${platform === 'ios' ? 'Abra um Simulador ou conecte um iPhone' : 'Ligue um emulador ou conecte um aparelho'}${objective === 'dev' ? ' para usar o Live Reload' : ''}.`;

/** The device the app goes to: the list, what to do when it is empty or could not be read, and the Android profile when there is a choice. */
export function DeviceField({ platform, target, choice: { selection, objective, changeField }, installer }: { platform: 'android' | 'ios'; target: TargetDevices; choice: SessionChoice; installer?: Installer }) {
  const { devices, used, listed, reread } = target;
  const chosen = selection.device;
  const emulator = platform === 'android' && devices?.some(device => device.state === 'IMAGE_MISSING') ? targetFor('android-emulator') : null;
  const tools = <span className="device-tools-row">
    <CreateDevice platform={platform} {...(installer ? { installer } : {})} onCreated={(device, { select }) => { if (select) changeField('device', device.id); reread(); }} />
    {listed?.created && <DeleteDevice platform={platform} device={listed} onDeleted={() => { changeField('device', ''); reread(); }} />}</span>;
  const severalUsable = (devices?.filter(device => deviceUsable(device.state)).length ?? 0) > 1;
  return <>
    {target.failed ? <div className="notice" data-tone="warn" role="alert">O Runner não conseguiu listar os aparelhos.{' '}
      <button type="button" className="link" onClick={reread}>Tentar de novo</button></div>
      : devices?.length === 0 ? <p className="hint">{nothingListed(objective, platform)}{' '}{tools}</p>
      : <div className="field"><label htmlFor="new-session-device">Aparelho</label>
        <select id="new-session-device" value={chosen} disabled={devices === null} onChange={event => changeField('device', event.target.value)}>
          <option value="">{devices === null ? 'Procurando…' : !chosen && used && severalUsable ? `Automático (${used.name})` : 'Automático'}</option>
          {devices && chosen && !listed && <option value={chosen} disabled>Aparelho escolhido (indisponível agora)</option>}
          {devices?.map(device => <option key={device.id} value={device.id} disabled={!deviceUsable(device.state)}>{deviceLabel(device)}{deviceNote(device.state)}</option>)}
        </select>
        {emulator && installer && <InstallTool target={emulator} installer={installer} />}
        {tools}</div>}
    {devices && !target.failed && <MissingPhone platform={platform} devices={devices} />}
    {target.hasWorkProfile && <Segmented name="new-session-android-user" label="Instalar no perfil" value={target.androidUser} onChange={value => changeField('androidUser', value)}
      options={[{ value: 'work', label: 'Trabalho' }, { value: 'personal', label: 'Pessoal' }]} />}
  </>;
}
