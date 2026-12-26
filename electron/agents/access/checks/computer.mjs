// @ts-check
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { devicePaths } from '../../../../src/shared/domain/devices/device-paths.mjs';
import { run } from './run-text.mjs';

/** @typedef {import('../report/access.types.d.mts').AccessItem} AccessItem */
/** @typedef {import('../report/access.types.d.mts').AccessGroup} AccessGroup */

/** Windows 11 still reports itself as Windows 10 in its product name; the build number tells them apart. */
export const windowsName = (/** @type {string} */ release) => Number(release.split('.')[2]) >= 22000 ? 'Windows 11' : 'Windows 10';

/** The computer's system as people know it: "macOS 26.1", "Windows 11", "Ubuntu 24.04 LTS". */
export async function systemName(/** @type {NodeJS.Platform} */ platform, exec = run) {
  if (platform === 'darwin') { const version = await exec('/usr/bin/sw_vers', ['-productVersion']); return version ? `macOS ${version}` : 'macOS'; }
  if (platform === 'win32') return windowsName(os.release());
  const release = await readFile('/etc/os-release', 'utf8').catch(() => '');
  return /^PRETTY_NAME="?([^"\n]+)"?/m.exec(release)?.[1] ?? 'Linux';
}

/** What this Mac lacks for iPhone Mirroring, only when it can be told: the macOS version and the app. The Apple Account cannot be read, so it is never claimed. @param {string} system "macOS 26.1" @param {boolean} appPresent */
export function mirroringGap(system, appPresent) {
  const major = Number(/macOS (\d+)/.exec(system)?.[1]);
  if (major < 15) return `O Espelhamento do iPhone precisa do macOS 15 ou mais novo; este Mac está no macOS ${major}.`;
  return appPresent ? null : 'O app iPhone Mirroring não está neste Mac.';
}

/**
 * What this Mac allows the agent, each item with what was read (allowed or missing). Developer Tools matter only with Xcode installed (it is what asks for the password). Screen Recording shows only when a physical
 * iPhone is connected and the Mac has no usable signing team: then the iPhone Mirroring is the control, and it needs the permission. The signing team itself is the Runner's business, never listed.
 * @param {{ tools: string | null, xcode: boolean, signingTeam: boolean | undefined, screenRecording: boolean | undefined, mirroringGap?: string | null, physicalIphone?: boolean }} read @returns {AccessItem[]}
 */
export function macItems({ tools, xcode, signingTeam, screenRecording, mirroringGap: gap = null, physicalIphone = true }) {
  /** @type {AccessItem[]} */
  const items = [];
  if (xcode && tools !== null) {
    const ready = /\benabled\b/i.test(tools);
    items.push({ id: 'developer-tools', title: 'Ferramentas de desenvolvedor', purpose: 'Sem isso, o Mac pede sua senha toda vez que o Runner abre o controle do iPhone ou do Simulador.', where: 'No Mac', state: ready ? 'ok' : 'missing', ...(ready ? {} : { action: 'Liberar' }) });
  }
  if (physicalIphone && signingTeam === false && screenRecording !== undefined) items.push({ id: 'screen-recording', title: 'Gravação de Tela', purpose: 'Sem equipe de assinatura, o Runner vê e toca no iPhone pelo Espelhamento do iPhone, que precisa desta permissão.', where: 'No Mac', state: screenRecording ? 'ok' : 'missing',
    ...screenRecording ? {} : { action: 'Abrir ajuste', steps: [`Abra ${devicePaths.macScreenRecording}. Se o Mobile Runner já aparece ligado de uma versão anterior, remova-o da lista (botão −) e adicione de novo uma vez (as próximas atualizações mantêm o ajuste); depois abra o Runner de novo.`, ...gap ? [gap] : []] } });
  return items;
}
