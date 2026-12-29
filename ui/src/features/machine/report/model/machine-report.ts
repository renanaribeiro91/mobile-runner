import { INSTALLABLE_TOOLS } from '../../../../../../src/shared/domain/devices/installable-tools.mjs';
import { targetFor } from '../../../requirements/tools/model/install-target';
import type { InstallTarget } from '../../../requirements/tools/types/install-tool.types';
import { hostIsMac, iosToolIds } from '../../../../shared/platforms/model/platform-labels';
import type { Prerequisite } from '../types/machine.types';
import { DEPENDENCY_DOWNLOAD } from '../../../../../../src/contexts/toolchain/domain/check-copy.constants.mjs';

const toolNames: Record<string, string> = { git: 'Git', node: 'Node.js', npm: 'npm', android: 'Android SDK', sdk: 'Android SDK', adb: 'Conexão com o aparelho Android', emulator: 'Emulador Android', 'android-studio': 'Android Studio', xcode: 'Xcode', 'apple-account': 'Conta Apple no Xcode', cocoapods: 'CocoaPods', simctl: 'Simulador do iPhone', registry: DEPENDENCY_DOWNLOAD, disk: 'Espaço em disco', java: 'Java', jdk: 'Java', acceleration: 'Aceleração do emulador', unzip: 'unzip' };
// Web is required to run anything; Android and iPhone only matter for the platforms the person uses.
const toolGroups = [
  { id: 'web', title: 'Para rodar no navegador', ids: ['git', 'node', 'npm', 'registry', 'disk'] },
  { id: 'android', title: 'Para rodar no Android', ids: ['java', 'jdk', 'android', 'sdk', 'adb', 'emulator', 'acceleration', 'unzip', 'android-studio'] },
  { id: 'ios', title: 'Para rodar no iPhone', ids: [...iosToolIds] },
];
const rank = (item: Prerequisite) => item.status === 'ok' ? 2 : item.optional ? 1 : 0;
const idOf = (item: Prerequisite) => item.id.toLowerCase();
export const titleOf = (item: Prerequisite) => toolNames[idOf(item)] ?? item.prerequisite?.title ?? item.id;
export const isPending = (item: Prerequisite) => item.status !== 'ok' && item.status !== 'warn';
/** Something outside the app (VPN, proxy, Wi-Fi) that may clear itself. */
export const isNetworkPending = (item: Prerequisite) => ['project-network', 'proxy', 'corporate-ca'].includes(idOf(item)) && item.status !== 'ok';
/** A lasting warning (a firewall on) does not keep the machine busy; with no report yet, the reading is still owed. */
export const owesReading = (items: Prerequisite[]) => items.length === 0 || items.some(item => isPending(item) && idOf(item) !== 'browser');

/** What Ajustes shows: by what each tool is for, what needs attention first. The CLI-only browser probe is not something the person can act on; two ids for the same tool show once, the one that needs attention. */
export function machineReport(items: Prerequisite[]) {
  const shown = [...new Map(items.filter(item => idOf(item) !== 'browser' && (hostIsMac || !iosToolIds.has(idOf(item))))
    .sort((a, b) => Number(b.status === 'ok') - Number(a.status === 'ok')).map(item => [titleOf(item), item])).values()];
  const known = new Set(toolGroups.flatMap(group => group.ids));
  const groups = [...toolGroups, { id: 'other', title: 'Rede e segurança', ids: [] as string[] }].map(({ id, title, ids }) => ({
    id, title, items: shown.filter(item => id === 'other' ? !known.has(idOf(item)) : ids.includes(idOf(item)))
      .sort((a, b) => rank(a) - rank(b) || ids.indexOf(idOf(a)) - ids.indexOf(idOf(b))) })).filter(group => group.items.length > 0);
  // What is optional and not here is not something this computer owes: it stays out of the count.
  return { groups, total: shown.filter(item => !item.optional).length, ready: shown.filter(item => item.status === 'ok').length };
}
/**
 * Everything that is missing for the person's projects (or, with none yet, for this computer), in the order it has to be installed: what "Instalar o que falta" offers.
 * What only the person can finish comes after what the Runner does alone, and what depends on it waits for it to be there.
 */
export function missingTools({ groups }: ReturnType<typeof machineReport>, usedPlatforms: string[]): InstallTarget[] {
  const items = groups.filter(group => !usedPlatforms.length || group.id === 'web' || group.id === 'other' || usedPlatforms.includes(group.id)).flatMap(group => group.items)
    .filter(item => isPending(item) || item.optional || item.code === 'JAVA_PROJECT_VERSION');
  const targets = new Map<string, InstallTarget>(items.flatMap(item => { const target = targetFor(item.prerequisite?.installId, item.version); return target ? [[target.id, { ...target, optional: item.optional === true }] as const] : []; }));
  if (['xcode', 'xcode-open', 'xcode-terms'].some(id => targets.has(id))) targets.delete('ios-simulator-runtime');
  if (items.some(item => idOf(item) !== 'jdk' && INSTALLABLE_TOOLS[item.prerequisite?.installId ?? '']?.needsJava) && items.some(item => idOf(item) === 'jdk' && item.code !== 'JAVA_SLOW')) targets.set('jdk', targets.get('jdk') ?? targetFor('jdk') as InstallTarget);
  return [...targets.values()].sort((a, b) => (INSTALLABLE_TOOLS[a.id]?.order ?? 0) - (INSTALLABLE_TOOLS[b.id]?.order ?? 0));
}
/** What stops a session: the web tools and the platforms some project runs on. */
export const blockingCount = ({ groups }: ReturnType<typeof machineReport>, usedPlatforms: string[]) =>
  groups.filter(group => group.id === 'web' || group.id === 'other' || usedPlatforms.includes(group.id)).flatMap(group => group.items).filter(isPending).length;
