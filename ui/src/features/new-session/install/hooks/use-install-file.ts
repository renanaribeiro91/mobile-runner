import { invoke, pathOf } from '../../../../shared/runner/model/runner';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { messageFor, explain } from '../../../../shared/runner/model/runner-error';
import { startInstall } from '../../../installs/model/installs';
import { watchDevices } from '../../../../shared/devices/model/device-watch';
import { deviceUsable } from '../model/device-label';
import { pathName } from '../../../../../../src/shared/domain/values/text/path-name.mjs';
import { accepted, pickable, platformOf } from '../model/package-file';
import type { Device, Checked, Platform } from '../types/install-file.types';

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
    const picked = await invoke('files.pick', { kind: 'file', extensions: pickable }) as { paths?: string[] };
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
  return { platform, file, name: file ? pathName(file) : '', appName: appName || (file ? pathName(file) : ''), devices, device, deviceName: devices?.find(item => item.id === device)?.name ?? '', problem, listFailed, over, setOver,
    ready: Boolean(file && device && !problem && !checking), pick, drop, selectDevice, install, readDevices };
}
export type InstallFileState = ReturnType<typeof useInstallFile>;

