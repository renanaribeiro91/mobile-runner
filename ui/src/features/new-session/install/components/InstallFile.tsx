import { Upload } from 'lucide-react';
import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';
import { MissingPhone } from '../../../phone-setup/components/MissingPhone';
import { DeviceOptions } from '../../devices/components/DeviceOptions';
import { DevicesUnread } from '../../devices/components/DevicesUnread';
import { DeviceTools } from '../../devices/components/DeviceTools';
import { useFileDrop } from '../hooks/use-file-drop';
import type { InstallFileState } from '../hooks/use-install-file';
import { accepted } from '../model/package-file';
import { noDevice } from '../model/device-label';

/** The file and device pickers of the install from a file; the button that installs and the result are the summary's. */
export function InstallFile({ state, installer, onSettings }: { state: InstallFileState; installer?: Installer; onSettings: () => void }) {
  const { platform, file, name, devices, device, problem, listFailed, choose, pick, selectDevice, readDevices } = state;
  const { over, handlers } = useFileDrop(path => { void choose(path); });
  const chosen = devices?.find(item => item.id === device);
  const tools = <DeviceTools platform={platform} {...(installer ? { installer } : {})} onCreated={(created, { select }) => { void readDevices().then(() => select ? selectDevice(created.id) : undefined); }}
    deletable={chosen?.created ? chosen : undefined} onDeleted={() => { void selectDevice(''); void readDevices(); }} />;
  return <fieldset className="install-file" aria-label="Instalar arquivo" data-over={over} {...handlers}>
    <p className="hint">Escolha ou arraste {accepted[platform]} já gerado.</p>
    <div className="actions"><button type="button" onClick={() => { void pick(); }}><Upload size={iconSize.md} aria-hidden="true" />Escolher arquivo…</button>
      {file && <span className="install-file-name" title={file}>{name}</span>}</div>
    {file && listFailed && <DevicesUnread error={state.listError} onSettings={onSettings} onRetry={() => { void readDevices(); }} />}
    {file && devices !== null && !listFailed && (devices.length === 0
      ? <p className="hint">{noDevice[platform]} {tools}</p>
      : <div className="field"><label htmlFor="install-file-device">Aparelho</label>
        <select id="install-file-device" value={device} onChange={event => { void selectDevice(event.target.value); }}>
          <option value="">Escolha um aparelho</option>
          <DeviceOptions platform={platform} devices={devices} />
        </select>
        {tools}</div>)}
    {file && devices !== null && !listFailed && <MissingPhone platform={platform} devices={devices} />}
    {problem && <p role="alert">{problem}</p>}
  </fieldset>;
}
