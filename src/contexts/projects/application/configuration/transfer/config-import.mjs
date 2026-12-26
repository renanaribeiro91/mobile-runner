// Importing a configuration file: first what would change and what conflicts, then only what the person chose, with a backup.
import { readFile } from 'node:fs/promises';
import { listRepositories } from '../../registration/catalog.mjs';
import { setRepositoryStages } from '../document/project-stages.mjs';
import { addRepository } from '../../registration/register-project.mjs';
import { getSettings, setSettings } from '../../../../settings/infrastructure/preferences/settings.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { acquireRunnerLock } from '../../../../../shared/files/locks/runner-lock.mjs';
import { backupConfiguration } from '../../../../settings/infrastructure/preferences/config-backup.mjs';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { checkoutRemote, projectRemote } from '../remote/checkout-remote.mjs';
import { fail, projectedSettings, validate } from '../document/config-document.mjs';

export async function readConfigFile(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { throw new RunnerError('CONFIG_INVALID'); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export async function planImport({ root = dataDir, document }) {
  validate(document);
  const local = await listRepositories(root);
  const remotes = await Promise.all(local.map(async repo => ({ repo, remote: await projectRemote(repo).catch(() => null) })));
  const conflicts = [];
  const projects = document.projects.map(project => {
    const matches = remotes.filter(item => item.remote === project.git.remoteUrl);
    requireCondition(matches.length <= 1, 'CONFIG_INVALID');
    const repo = matches[0]?.repo;
    if (repo) {
      const add = (field, kind, current, incoming) => {
        if (!same(current, incoming)) conflicts.push({ id: `${project.id}:${field}`, projectId: project.id, field, kind, description: field });
      };
      if (repo.manifest.kind === 'app') for (const [key, value] of Object.entries(project.manifest.stages)) {
        if (!Object.hasOwn(value, 'configSection')) add(`stage.${key}`, 'environments', repo.manifest.stages[key] ?? null, value);
      }
    }
    return { id: project.id, name: project.displayName, needsPath: !repo, localId: repo?.id ?? null };
  });
  const settings = projectedSettings(await getSettings(root));
  for (const key of Object.keys(settings)) if (!same(settings[key], document.settings[key])) conflicts.push({ id: `settings:${key}`, projectId: null, field: key, kind: 'settings', description: key });
  return { projects, conflicts };
}

/** What the person answered must be about this import only. */
function checkChoices(choices, plan) {
  const plain = value => value && typeof value === 'object' && !Array.isArray(value);
  requireCondition(plain(choices) && Object.keys(choices).every(k => ['paths', 'conflicts'].includes(k)), 'CONFIG_INVALID');
  const paths = choices.paths ?? {}, selected = choices.conflicts ?? {};
  requireCondition(plain(paths) && plain(selected), 'CONFIG_INVALID');
  requireCondition(Object.keys(paths).every(id => plan.projects.some(p => p.id === id && p.needsPath)) &&
    Object.entries(selected).every(([id, value]) => plan.conflicts.some(c => c.id === id) && ['local', 'file'].includes(value)), 'CONFIG_INVALID');
  return { paths, takes: conflict => selected[conflict.id] === 'file' };
}

/** Everything the import will change, checked before the first change. */
async function importOperations({ root, document, plan, paths, takes }) {
  const repositories = await listRepositories(root);
  const operations = [];
  for (const project of document.projects) {
    const planned = plan.projects.find(item => item.id === project.id);
    const repo = repositories.find(item => item.id === planned.localId);
    if (planned.needsPath) {
      requireCondition(Object.hasOwn(paths, project.id) && Object.values(project.manifest.stages).every(stage => !Object.hasOwn(stage, 'configSection')), 'CONFIG_INVALID');
      requireCondition(await checkoutRemote(paths[project.id]) === project.git.remoteUrl, 'CONFIG_INVALID');
      operations.push({ kind: 'add', project, checkout: paths[project.id] });
    }
    if (!repo) continue;
    for (const conflict of plan.conflicts.filter(c => c.projectId === project.id && takes(c))) {
      if (conflict.field.startsWith('stage.')) {
        const key = conflict.field.slice(6), value = project.manifest.stages[key];
        requireCondition(repo.manifest.kind === 'app' && !Object.hasOwn(value, 'configSection'), 'CONFIG_INVALID');
        operations.push({ kind: 'stage', repo, key, value });
      } else fail();
    }
  }
  const patch = {};
  for (const conflict of plan.conflicts.filter(c => c.kind === 'settings' && takes(c))) patch[conflict.field] = document.settings[conflict.field];
  if (Object.keys(patch).length) operations.push({ kind: 'settings', patch });
  return operations;
}

async function runOperations(root, operations) {
  const changedStages = new Map();
  for (const operation of operations) {
    if (operation.kind === 'add') {
      requireCondition(await checkoutRemote(operation.checkout) === operation.project.git.remoteUrl, 'CONFIG_INVALID');
      const added = await addRepository(operation.checkout, root);
      const saved = (await listRepositories(root)).find(repo => repo.id === added.id);
      requireCondition(saved, 'CONFIG_INVALID');
      if (saved.manifest.kind === 'app') changedStages.set(saved.id, { ...saved.manifest.stages, ...operation.project.manifest.stages });
    } else if (operation.kind === 'stage') {
      const stages = changedStages.get(operation.repo.id) ?? { ...operation.repo.manifest.stages };
      stages[operation.key] = operation.value; changedStages.set(operation.repo.id, stages);
    } else await setSettings(operation.patch, root);
  }
  for (const [id, stages] of changedStages) await setRepositoryStages(id, stages, root);
}

async function applyLocked({ root, document, choices, lock }) {
  validate(document);
  const plan = await planImport({ root, document });
  const operations = await importOperations({ root, document, plan, ...checkChoices(choices, plan) });
  if (!operations.length) return { applied: false, projects: plan.projects };
  await backupConfiguration(root, 1, { lock });
  await runOperations(root, operations);
  return { applied: true, projects: (await planImport({ root, document })).projects };
}

export async function applyImport({ root = dataDir, document, choices = {}, lock } = {}) {
  const ownedLock = lock ?? await acquireRunnerLock(root);
  try { return await applyLocked({ root, document, choices, lock: ownedLock }); }
  finally { if (!lock) await ownedLock.release(); }
}
