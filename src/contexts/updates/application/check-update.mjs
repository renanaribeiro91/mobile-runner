// @ts-check
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { compareVersions } from '../domain/versions.mjs';
import { defaultGit, sourceOf } from '../infrastructure/update-tools.mjs';
import { VERSION } from '../domain/versions.constants.mjs';

/**
 * Latest vX.Y.Z tag on the product's repository, with its annotation as release notes.
 * @param {{ install?: any, git?: typeof defaultGit }} [options]
 */
export async function checkForUpdate({ install, git = defaultGit } = {}) {
  if (!install?.sourceDir || !install.installedVersion) throw new RunnerError('UPDATE_NOT_INSTALLED');
  const current = install.installedVersion;
  const refs = await git(['-C', install.sourceDir, 'ls-remote', '--tags', '--refs', sourceOf(install), 'refs/tags/v*'], { install });
  const versions = refs.split('\n').map(line => line.split('refs/tags/v')[1]?.trim()).filter(value => VERSION.test(value ?? ''));
  const latest = versions.sort(compareVersions).at(-1) ?? current;
  const available = compareVersions(latest, current) > 0;
  let notes = '';
  if (available) {
    await git(['-C', install.sourceDir, 'fetch', '--quiet', '--no-tags', sourceOf(install), `+refs/tags/v${latest}:refs/tags/v${latest}`], { install });
    notes = (await git(['-C', install.sourceDir, 'tag', '-l', '--format=%(contents)', `v${latest}`], { install })).trim();
  }
  return { current, latest, notes, available };
}
