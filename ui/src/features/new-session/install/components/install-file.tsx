import { Upload } from 'lucide-react';
import { iconSize } from '../../../../shared/icons/components/icons';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';
import { MissingPhone } from '../../../phone-setup/components/PhoneSetup';
import { DeviceOptions } from '../../devices/components/DeviceOptions';
import { DeviceTools } from '../../devices/components/DeviceTools';
import type { InstallFileState } from '../hooks/use-install-file';
import { accepted } from '../model/package-file';
import type { Platform } from '../types/install-file.types';

const noDevice: Record<Platform, string> = { android: 'Nenhum aparelho Android disponível. Ligue um emulador ou conecte um aparelho.', ios: 'Nenhum iPhone ou Simulador disponível. Abra um Simulador ou conecte um iPhone.' };

/** The file and device pickers of the install from a file; the button that installs and the result are the summary's. */
export function InstallFile({ state, installer }: { state: InstallFileState; installer?: Installer }) {
  const { platform, file, name, devices, device, problem, listFailed, over, setOver, pick, drop, selectDevice, readDevices } = state;
  const chosen = devices?.find(item => item.id === device);
  const tools = <DeviceTools platform={platform} {...(installer ? { installer } : {})} onCreated={(created, { select }) => { void readDevices().then(() => select ? selectDevice(created.id) : undefined); }}
    deletable={chosen?.created ? chosen : undefined} onDeleted={() => { void selectDevice(''); void readDevices(); }} />;
  return <fieldset className="install-file" aria-label="Instalar arquivo" data-over={over}
    onDragOver={event => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
    <p className="hint">Escolha ou arraste {accepted[platform]} já gerado.</p>
    <div className="actions"><button type="button" onClick={() => { void pick(); }}><Upload size={iconSize.md} aria-hidden="true" />Escolher arquivo…</button>
      {file && <span className="install-file-name" title={file}>{name}</span>}</div>
    {file && listFailed && <div className="notice" data-tone="warn" role="alert">O Runner não conseguiu listar os aparelhos. <button type="button" className="link" onClick={() => { void readDevices(); }}>Tentar de novo</button></div>}
    {file && devices !== null && !listFailed && (devices.length === 0
      ? <p className="hint">{noDevice[platform]} {tools}</p>
      : <div className="field"><label htmlFor="install-file-device">Aparelho</label>
        <select id="install-file-device" value={device} onChange={event => { void selectDevice(event.target.value); }}>
          <option value="">Escolha um aparelho</option>
          <DeviceOptions devices={devices} />
        </select>
        {tools}</div>)}
    {file && devices !== null && !listFailed && <MissingPhone platform={platform} devices={devices} />}
    {problem && <p role="alert">{problem}</p>}
  </fieldset>;
}
