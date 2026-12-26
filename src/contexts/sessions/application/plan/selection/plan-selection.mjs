import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ANDROID_USER_CHOICE } from '../../../../devices/infrastructure/android/app/android-profiles.constants.mjs';
import { DEVICE_ID } from './plan-selection.constants.mjs';

const linkChoice = ({ repositoryId, sourceMode, ref }) => sourceMode === 'ref'
  ? { repositoryId, sourceMode, ...(typeof ref === 'string' ? { ref } : {}) } : { repositoryId, sourceMode: 'local' };

/** What the person chose, with only the fields a plan knows. */
export function planSelection(input) {
  const device = input?.device ?? '';
  requireCondition(device === '' || (typeof device === 'string' && DEVICE_ID.test(device)), 'COMMAND_INVALID', { field: 'device', reason: 'o identificador do aparelho tem caracteres que nenhum aparelho usa; escolha-o na lista de aparelhos.' });
  const { repositoryId, stage, platform, variant, sourceMode, ref, branchSide, androidUser, links } = input ?? {};
  return { repositoryId, stage, platform, variant: variant ?? '', sourceMode: sourceMode ?? 'local', ref,
    ...(['local', 'remote'].includes(branchSide) ? { branchSide } : {}),
    ...(device ? { device } : {}),
    ...(ANDROID_USER_CHOICE.test(String(androidUser)) ? { androidUser: String(androidUser) } : {}),
    ...(Array.isArray(links) && links.length ? { links: links.filter(link => typeof link?.repositoryId === 'string').map(linkChoice) } : {}),
  };
}
