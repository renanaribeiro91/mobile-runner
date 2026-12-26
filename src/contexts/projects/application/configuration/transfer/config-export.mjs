import { listRepositories } from '../../registration/catalog.mjs';
import { getSettings } from '../../../../settings/infrastructure/preferences/settings.mjs';
import { loadConfigurationContract } from '../../../infrastructure/contracts/config-contracts.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { projectRemote } from '../remote/checkout-remote.mjs';
import { projectedSettings, validate } from '../document/config-document.mjs';

/** `skipped` receives the projects left out because their folder could not be read. */
export async function exportConfiguration({ root = dataDir, projectIds, skipped = [] } = {}) {
  const repositories = await listRepositories(root);
  if (projectIds !== undefined) requireCondition(Array.isArray(projectIds) && projectIds.length <= 100 && new Set(projectIds).size === projectIds.length && projectIds.every(id => repositories.some(r => r.id === id)), 'CONFIG_INVALID');
  const settings = await getSettings(root);
  const projects = [];
  for (const repo of repositories.filter(r => !projectIds || projectIds.includes(r.id))) {
    let remoteUrl;
    try { remoteUrl = await projectRemote(repo); }
    catch (error) { skipped.push({ id: repo.id, name: repo.manifest.displayName, code: error.code }); continue; }
    const contract = await loadConfigurationContract(repo.id, root);
    projects.push({ id: repo.id, displayName: repo.manifest.displayName, git: { remoteUrl, defaultBranch: repo.defaultBranch },
      manifest: { stages: repo.manifest.stages, platforms: repo.manifest.platforms, variants: repo.manifest.variants },
      requiredSecretKeys: [...new Set(contract.fieldDefinitions.filter(f => f.sensitivity === 'secret' && !f.optional && f.stages.length).map(f => f.name))].sort() });
  }
  const document = { kind: 'mobile-runner-config', schemaVersion: 1, exportedAt: new Date().toISOString(), projects, settings: projectedSettings(settings) };
  validate(document); return document;
}
