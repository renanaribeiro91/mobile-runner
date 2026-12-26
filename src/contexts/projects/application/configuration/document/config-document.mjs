// The configuration file that travels between machines: what it may hold, and the canonical form of a Git address.
import Ajv from 'ajv';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { CONFIGURATION_NAME } from '../../../domain/layout/angular-names.constants.mjs';

const name = { type: 'string', minLength: 1, maxLength: 120, pattern: '^[A-Za-z0-9_][A-Za-z0-9_.-]*$' };
const id = { type: 'string', maxLength: 120, pattern: '^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$' };
const stage = { type: 'string', pattern: '^(?!(?:web|android|ios|default)$)[a-z][a-z0-9-]{0,30}$' };
const stageValue = { type: 'object', additionalProperties: false, required: ['angularConfiguration'], properties: {
  angularConfiguration: { anyOf: [{ type: 'null' }, { type: 'string', pattern: CONFIGURATION_NAME.source }] },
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
export const fail = () => { throw new RunnerError('CONFIG_INVALID'); };

// Canonical form intentionally excludes userinfo and rejects query/fragment/local transports; an ssh port says nothing about where the code lives, so it is dropped.
export function remote(value) {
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
export function validate(document) {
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

/** The settings that travel with the file; the others belong to each machine. */
export function projectedSettings(settings) {
  return { registryUrl: settings.registryUrl, remoteHostAllowlist: settings.remoteHostAllowlist, allowRegistryTlsRelaxation: settings.allowRegistryTlsRelaxation };
}
