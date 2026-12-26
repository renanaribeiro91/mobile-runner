// @ts-check
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { folderNeeds } from '../../../build/application/native-needs.mjs';
import { listRepositories } from '../../../projects/application/registration/catalog.mjs';

/** @typedef {{ name: string } & import('../../../build/application/native-needs.mjs').NativeNeeds} ProjectNeeds */

/** What the registered projects need of this computer, read from their folders without starting any program; a project that cannot be read says nothing. @returns {Promise<{ android: ProjectNeeds[], ios: ProjectNeeds[] }>} */
export async function projectNeeds({ root = dataDir, list = listRepositories, needs = folderNeeds, platform = process.platform } = {}) {
  const repositories = await list(root).catch(() => []);
  const of = async (/** @type {'android' | 'ios'} */ target) => (await Promise.all(repositories.filter(repository => repository.manifest?.platforms?.[target])
    .map(repository => needs(repository, target).then(found => [{ name: repository.manifest.displayName ?? repository.id, ...found }], () => [])))).flat();
  const [android, ios] = await Promise.all([of('android'), platform === 'darwin' ? of('ios') : []]);
  return { android, ios };
}
