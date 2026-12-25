import { exec } from '../../../../shared/process/execution/child.mjs';
import path from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import Ajv from 'ajv';
import { listRepositories } from '../registration/catalog.mjs';
import { setRepositoryStages } from './project-stages.mjs';
import { addRepository } from '../registration/register-project.mjs';
import { getSettings, setSettings } from '../../../settings/infrastructure/settings.mjs';
import { loadConfigurationContract } from '../../infrastructure/config-contracts.mjs';
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { acquireRunnerLock } from '../../../../shared/files/runner-lock.mjs';
import { backupConfiguration } from '../../../settings/infrastructure/config-backup.mjs';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';

const name = { type: 'string', minLength: 1, maxLength: 120, pattern: '^[A-Za-z0-9_][A-Za-z0-9_.-]*$' };
const id = { type: 'string', maxLength: 120, pattern: '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$' };
const stage = { type: 'string', pattern: '^(?!(?:web|android|ios|default)$)[a-z][a-z0-9-]{0,30}$' };
const stageValue = { type: 'object', additionalProperties: false, required: ['angularConfiguration'], properties: {
  angularConfiguration: { anyOf: [{ type: 'null' }, { type: 'string', pattern: '^[A-Za-z0-9_.-]{1,60}$' }] },
  configSection: { type: 'string', pattern: '^[a-z][a-z0-9_-]{0,30}$' },
} };
const schema = { type: 'object', additionalProperties: false, required: ['kind', 'schemaVersion', 'exportedAt', 'projects', 'settings'], properties: {
  kind: { const: 'mobile-runner-config' }, schemaVersion: { const: 1 }, exportedAt: { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z$' },
  projects: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false,
    required: ['id', 'displayName', 'git', 'manifest', 'requiredSecretKeys'], properties: {
      id, displayName: { type: 'string', minLength: 1, maxLength: 90, pattern: '^[\\p{L}\\p{N} ._()·-]+$' },
      git: { type: 'object', additionalProperties: false, required: ['remoteUrl', 'defaultBranch'], properties: {
        remoteUrl: { type: 'string', minLength: 1, maxLength: 512 }, defaultBranch: { type: 'string', maxLength: 200, pattern: '^[A-Za-z0-9][A-Za-z0-9._/-]*$' },
      } },
      manifest: { type: 'object', additionalProperties: false, required: ['stages', 'platforms', 'variants'], properties: {
        platforms: { type: 'object', additionalProperties: false, required: ['web', 'android', 'ios'], properties: {
          web: { anyOf: [{ type: 'null' }, { type: 'object', maxProperties: 0 }] },
          android: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['projectDir'], properties: { projectDir: { const: 'android' }, flavorByStage: { type: 'object', maxProperties: 32, propertyNames: stage, additionalProperties: name } } }] },
          ios: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['workspace', 'scheme'], properties: { workspace: { type: 'string', maxLength: 256, pattern: '^ios/[A-Za-z0-9_./-]+\\.(xcworkspace|xcodeproj)$' }, scheme: { type: 'string', maxLength: 80, pattern: '^[A-Za-z0-9 _.-]+$' } } }] },
        } },
        variants: { type: 'array', maxItems: 64, uniqueItems: true, items: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,60}$' } },
        stages: { type: 'object', minProperties: 1, maxProperties: 32, propertyNames: stage, additionalProperties: stageValue },
      } },
      requiredSecretKeys: { type: 'array', maxItems: 256, uniqueItems: true, items: { type: 'string', pattern: '^[A-Z][A-Z0-9_]{1,80}$' } },
    } } },
  settings: { type: 'object', additionalProperties: false, required: ['registryUrl', 'remoteHostAllowlist', 'allowRegistryTlsRelaxation'], properties: {
    registryUrl: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 512 }] },
    remoteHostAllowlist: { type: 'array', maxItems: 128, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 253, pattern: '^[A-Za-z0-9.-]+$' } },
    allowRegistryTlsRelaxation: { type: 'boolean' },
  } },
} };
const validDocument = new Ajv({ unicodeRegExp: true }).compile(schema);
const fail = () => { throw new RunnerError('CONFIG_INVALID'); };

// Canonical form intentionally excludes userinfo and rejects query/fragment/local transports; an ssh port says nothing about where the code lives, so it is dropped.
function remote(value) {
  if (typeof value !== 'string' || value.length > 512 || /[\0\r\n]/.test(value)) return fail();
  const scp = /^(?:git@)?([A-Za-z0-9.-]+):([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)$/.exec(value);
  let host, pathname;
  if (scp) { [, host, pathname] = scp; }
  else {
    let url; try { url = new URL(value); } catch { return fail(); }
    if (!['https:', 'ssh:'].includes(url.protocol) || url.search || url.hash || (url.port && url.protocol !== 'ssh:') || !url.hostname) return fail();
    host = url.hostname; pathname = url.pathname.replace(/^\//, '');
  }
  if (!/^[A-Za-z0-9.-]+$/.test(host) || !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(pathname) || pathname.split('/').some(p => p === '.' || p === '..')) return fail();
  return `https://${host.toLowerCase()}/${pathname.replace(/\.git$/i, '')}`;
}
function registry(value) {
  if (value === null) return;
  try { const u = new URL(value); if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return fail(); }
  catch { return fail(); }
}
function validate(document) {
  let size; try { size = Buffer.byteLength(JSON.stringify(document)); } catch { return fail(); }
  requireCondition(size <= 1024 * 1024 && validDocument(document), 'CONFIG_INVALID');
  registry(document.settings.registryUrl);
  const ids = new Set(), remotes = new Set();
  for (const project of document.projects) {
    const normalized = remote(project.git.remoteUrl);
    requireCondition(normalized === project.git.remoteUrl && !ids.has(project.id) && !remotes.has(normalized), 'CONFIG_INVALID');
    ids.add(project.id); remotes.add(normalized);
  }
}
async function git(checkout, args) {
  try {
    return (await exec(await resolveBinary('git'), ['-C', checkout, ...args], { timeout: 20000, maxBuffer: 65536,
      env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } })).stdout.trim();
  } catch { throw new RunnerError('GIT_REFERENCE_UNAVAILABLE'); }
}
async function checkoutRemote(checkout) {
  requireCondition(typeof checkout === 'string' && path.isAbsolute(checkout), 'CONFIG_INVALID');
  const dir = await realpath(checkout);
  const top = await realpath(await git(dir, ['rev-parse', '--show-toplevel']));
  requireCondition(dir === top, 'CONFIG_INVALID');
  return remote(await git(dir, ['remote', 'get-url', 'origin']));
}
/** The origin of a registered project, or why it cannot be read now (folder moved or deleted, no origin): one such project never decides for the others. */
async function projectRemote(repo) {
  try { return await checkoutRemote(repo.checkoutPath); }
  catch { throw new RunnerError('CONFIG_PROJECT_UNREADABLE', { projectId: repo.id }); }
}
function projectedSettings(settings) {
  return { registryUrl: settings.registryUrl, remoteHostAllowlist: settings.remoteHostAllowlist, allowRegistryTlsRelaxation: settings.allowRegistryTlsRelaxation };
}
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
