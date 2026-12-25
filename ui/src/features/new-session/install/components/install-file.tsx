import { invoke, pathOf } from '../../../../shared/runner/runner';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Upload } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { messageFor, explain } from '../../../../shared/runner/runner-error';
import { startInstall } from '../../../installs/model/installs';
import { watchDevices } from '../../../../shared/model/device-watch';
import type { Installer } from '../../../requirements/components/install-tool';
import { MissingPhone } from '../../../phone-setup/components/PhoneSetup';
import { CreateDevice, DeleteDevice } from '../../devices/components/virtual-devices';

export type DeviceState = 'ATTACHED' | 'BOOTABLE' | 'IMAGE_MISSING' | 'DISCONNECTED' | 'UNAVAILABLE' | 'UNAUTHORIZED' | 'OFFLINE' | 'CONNECTING' | 'NO_PERMISSIONS';
type Device = { id: string; name: string; state: DeviceState; created?: boolean; connection?: 'usb' | 'wifi'; view?: { available: boolean; reason?: string } };
type Checked = { platform: 'android' | 'ios'; appId: string | null; name: string; problem: string | null };

type Platform = 'android' | 'ios';
const extensions: Record<Platform, string[]> = { android: ['apk'], ios: ['ipa', 'app'] };
const accepted: Record<Platform, string> = { android: 'um .apk', ios: 'um .ipa ou .app' };
const noDevice: Record<Platform, string> = { android: 'Nenhum aparelho Android disponível. Ligue um emulador ou conecte um aparelho.', ios: 'Nenhum iPhone ou Simulador disponível. Abra um Simulador ou conecte um iPhone.' };
const platformOf = (path: string): Platform | null => /\.apk$/i.test(path) ? 'android' : /\.(ipa|app)\/?$/i.test(path) ? 'ios' : null;
const baseName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path;
const notes: Record<DeviceState, string> = { ATTACHED: ' (conectado)', BOOTABLE: ' (liga sozinho)', IMAGE_MISSING: ' (emulador não instalado)', DISCONNECTED: '', UNAVAILABLE: ' (sem conexão)', UNAUTHORIZED: ' (toque em Permitir no celular)', OFFLINE: ' (sem conexão)', CONNECTING: ' (conectando)', NO_PERMISSIONS: ' (libere o USB no Linux)' };
export const deviceNote = (state: DeviceState) => notes[state] ?? '';
/** The device name with how it is connected right now (a phone moved from the cable to Wi-Fi is the same phone). */
export const deviceLabel = (device: { name: string; connection?: 'usb' | 'wifi' }) => device.connection ? `${device.name} (${device.connection === 'usb' ? 'USB' : 'Wi-Fi'})` : device.name;
export const deviceUsable = (state: DeviceState) => !['IMAGE_MISSING', 'UNAVAILABLE', 'UNAUTHORIZED', 'OFFLINE', 'CONNECTING', 'NO_PERMISSIONS'].includes(state);

/** The install of a package (.apk, or .ipa/.app) on a device with no session; the compatibility is read from the file before anything is sent. */
export function useInstallFile(platform: Platform, onPlatform: (platform: Platform) => void) {
  const [file, setFile] = useState('');
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [device, setDevice] = useState('');
  const [problem, setProblem] = useState('');
  // The name the app shows, as the check reads it from the file: the same the list of installs shows.
  const [appName, setAppName] = useState('');
  const [listFailed, setListFailed] = useState(false);
  const [over, setOver] = useState(false);
  const [checking, setChecking] = useState(false);
  // Only the answer to the latest choice counts: switching devices or files drops the one still on its way.
  const checkId = useRef(0);
  // A file of the other platform switches the platform, which starts clean: the file is chosen again once it has switched.
  const switching = useRef('');

  const readDevices = useCallback(async () => {
    try {
      const list = (await invoke('devices.list', { platform }) as Device[]).filter(item => item.state !== 'IMAGE_MISSING');
      setDevices(list); setListFailed(false);
      return list;
    } catch { setDevices([]); setListFailed(true); return []; }
  }, [platform]);
  useEffect(() => (file && platformOf(file) === platform ? watchDevices(() => { void readDevices(); }, platform) : undefined), [file, platform, readDevices]);
  // A file belongs to one platform: choosing another starts clean.
// biome-ignore lint/correctness/useExhaustiveDependencies: só a troca de plataforma recomeça; `choose` lê o estado da vez.
  useEffect(() => {
    checkId.current += 1; setChecking(false); setFile(''); setDevice(''); setDevices(null); setProblem(''); setAppName(''); setListFailed(false);
    const path = switching.current; switching.current = '';
    if (path) void choose(path);
  }, [platform]);

  async function choose(path: string) {
    const other = platformOf(path);
    if (other && other !== platform) { switching.current = path; onPlatform(other); return; }
    checkId.current += 1; setChecking(false);
    setProblem(''); setDevice(''); setDevices(null); setAppName(''); setListFailed(false); setFile(path);
    if (!other) { setProblem(`Escolha ${accepted[platform]}.`); return; }
    const usable = (await readDevices()).filter(item => deviceUsable(item.state));
    if (usable.length === 1) await selectDevice(usable[0].id, path);
  }
  async function pick() {
    const picked = await invoke('files.pick', { kind: 'file', extensions: [...extensions.android, ...extensions.ios] }) as { paths?: string[] };
    if (picked.paths?.[0]) await choose(picked.paths[0]);
  }
  function drop(event: DragEvent) {
    event.preventDefault(); setOver(false);
    const dropped = event.dataTransfer.files[0];
    const path = dropped && pathOf(dropped);
    if (path) void choose(path);
  }
  async function selectDevice(id: string, path = file) {
    const mine = ++checkId.current;
    setDevice(id); setProblem(''); setChecking(Boolean(id));
    if (!id) return;
    try {
      const checked = await invoke('install.check', { path, device: id }) as Checked;
      if (mine !== checkId.current) return;
      setAppName(checked.name);
      if (checked.problem) setProblem(messageFor(checked.problem));
    } catch (error) { if (mine === checkId.current) setProblem(explain(error)); }
    finally { if (mine === checkId.current) setChecking(false); }
  }
  async function install() {
    setProblem('');
    try { return (await startInstall({ path: file, device })).id; }
    catch (error) { setProblem(explain(error)); return ''; }
  }
  return { platform, file, name: file ? baseName(file) : '', appName: appName || (file ? baseName(file) : ''), devices, device, deviceName: devices?.find(item => item.id === device)?.name ?? '', problem, listFailed, over, setOver,
    ready: Boolean(file && device && !problem && !checking), pick, drop, selectDevice, install, readDevices };
}
export type InstallFileState = ReturnType<typeof useInstallFile>;

/** The file and device pickers of the install from a file; the button that installs and the result are the summary's. */
export function InstallFile({ state, installer }: { state: InstallFileState; installer?: Installer }) {
  const { platform, file, name, devices, device, problem, listFailed, over, setOver, pick, drop, selectDevice, readDevices } = state;
  const chosen = devices?.find(item => item.id === device);
  const tools = <span className="device-tools-row">
    <CreateDevice platform={platform} {...(installer ? { installer } : {})} onCreated={(created, { select }) => { void readDevices().then(() => select ? selectDevice(created.id) : undefined); }} />
    {chosen?.created && <DeleteDevice platform={platform} device={chosen} onDeleted={() => { void selectDevice(''); void readDevices(); }} />}</span>;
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
          {devices.map(item => <option key={item.id} value={item.id} disabled={!deviceUsable(item.state)}>{deviceLabel(item)}{deviceNote(item.state)}</option>)}
        </select>
        {tools}</div>)}
    {file && devices !== null && !listFailed && <MissingPhone platform={platform} devices={devices} />}
    {problem && <p role="alert">{problem}</p>}
  </fieldset>;
}
