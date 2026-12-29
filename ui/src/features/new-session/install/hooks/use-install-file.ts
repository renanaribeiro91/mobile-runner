import { useCallback, useEffect, useRef, useState } from 'react';
import { pathName } from '../../../../../../src/shared/domain/values/text/path-name.mjs';
import { watchDevices } from '../../../../shared/devices/model/device-watch';
import { ask } from '../../../../shared/runner/model/runner';
import { explain, messageFor } from '../../../../shared/runner/model/runner-error';
import { startInstall } from '../../../installs/model/installs';
import { deviceUsable } from '../model/device-label';
import { noFile } from '../model/file-choice';
import { accepted, pickable, platformOf } from '../model/package-file';
import type { Checked, Device, FileChoice, Platform } from '../types/install-file.types';

/** The install of a package (.apk, or .ipa/.app) on a device with no session; the compatibility is read from the file before anything is sent. */
export function useInstallFile(platform: Platform, onPlatform: (platform: Platform) => void) {
  const [choice, setChoice] = useState<FileChoice>(() => noFile(platform));
  // A file belongs to one platform: choosing another starts clean.
  if (choice.platform !== platform) setChoice(noFile(platform));
  const { file, device, devices, problem, checking } = choice;
  const asks = useRef(0);
  const answer = (asked: number, found: Partial<FileChoice>) => setChoice(current => current.asked === asked ? { ...current, ...found } : current);

  const readDevices = useCallback(async (of: Platform = platform) => {
    const found = await ask<Device[]>('devices.list', { platform: of }).then(list => ({ devices: list.filter(item => item.state !== 'IMAGE_MISSING'), listFailed: false }), listError => ({ devices: [], listFailed: true, listError }));
    setChoice(current => current.platform === of ? { ...current, ...found } : current);
    return found.devices;
  }, [platform]);
  const watched = Boolean(file) && platformOf(file) === platform;
  useEffect(() => watched ? watchDevices(() => { void readDevices(); }, platform) : undefined, [watched, platform, readDevices]);

  async function choose(path: string) {
    const known = platformOf(path), target = known ?? platform, asked = ++asks.current;
    setChoice({ ...noFile(target), file: path, asked, problem: known ? '' : `Escolha ${accepted[platform]}.` });
    // A file of the other platform takes the whole form there.
    if (target !== platform) onPlatform(target);
    if (!known) return;
    const usable = (await readDevices(target)).filter(item => deviceUsable(item.state));
    if (usable.length === 1 && asks.current === asked) await selectDevice(usable[0].id, path);
  }
  async function pick() {
    const { paths } = await ask<{ paths?: string[] }>('files.pick', { kind: 'file', extensions: pickable });
    if (paths?.[0]) await choose(paths[0]);
  }
  async function selectDevice(id: string, path = file) {
    const asked = ++asks.current;
    setChoice(current => current.file === path ? { ...current, device: id, asked, problem: '', checking: Boolean(id) } : current);
    if (!id) return;
    try {
      const checked = await ask<Checked>('install.check', { path, device: id });
      answer(asked, { checking: false, appName: checked.name, problem: checked.problem ? messageFor(checked.problem) : '' });
    } catch (error) { answer(asked, { checking: false, problem: explain(error) }); }
  }
  async function install() {
    const refused = (text: string) => setChoice(current => ({ ...current, problem: text }));
    refused('');
    try { return (await startInstall({ path: file, device })).id; }
    catch (error) { refused(explain(error)); return ''; }
  }
  const name = file ? pathName(file) : '';
  return { ...choice, name, appName: choice.appName || name, deviceName: devices?.find(item => item.id === device)?.name ?? '',
    ready: Boolean(file && device && !problem && !checking), choose, pick, selectDevice, install, readDevices };
}
export type InstallFileState = ReturnType<typeof useInstallFile>;
