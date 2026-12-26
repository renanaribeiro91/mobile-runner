import { mkdir, writeFile } from 'node:fs/promises';
import { signingTeams } from '../../../../contexts/devices/infrastructure/ios/device/signing/team-certificates.mjs';
import { exportEnvText, importEnvFile, resolveConfiguration } from '../../../../contexts/projects/application/configuration/document/configuration.mjs';
import { withProjectFields } from '../../../../contexts/projects/application/contract/reading/contract-fields.mjs';
import { loadConfigurationContract, loadRepositoryManifest } from '../../../../contexts/projects/infrastructure/contracts/config-contracts.mjs';
import { getSettings, setSettings } from '../../../../contexts/settings/infrastructure/preferences/settings.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** The variables of the version on screen, exactly as a session of that version would see them. */
async function shownContract({ repositoryId, stage: _stage, path: _path, ...selection }) {
  const { readProjectContract } = await import('../../../../contexts/projects/application/contract/reading/contract-file.mjs');
  const { contract, version } = await readProjectContract({ repositoryId, ...selection });
  requireCondition(contract, 'CONFIG_INVALID');
  return { contract: withProjectFields(await loadConfigurationContract(repositoryId), contract, { owns: true }), version };
}

/** Preferences and the variables of each project. */
export const settingsCommands = core => ({
  'settings.get': async payload => ({ ...await getSettings(), ...(payload?.signingTeams ? { signingTeams: await signingTeams().catch(() => []) } : {}) }),
  'settings.set': payload => setSettings(payload),
  'secrets.set': async payload => { await core.window.secretBridge.set(payload.scope, payload.key, payload.value); return { saved: true }; },
  'secrets.importEnv': async payload => importEnvFile({ ...await shownContract(payload), stage: payload.stage, secretBridge: core.window.secretBridge, file: payload.path }),
  'secrets.exportEnv': async payload => {
    const { contract, version } = await shownContract(payload);
    const { text, count, skipped } = await exportEnvText({ contract, stage: payload.stage, secretBridge: core.window.secretBridge });
    await mkdir(await ownedPath(dataDir, 'exports'), { recursive: true, mode: 0o700 });
    const file = await ownedPath(dataDir, `exports/${[payload.repositoryId, version.branch ?? version.sha?.slice(0, 12), payload.stage].filter(Boolean).join('-').replace(/[^\w.-]/g, '-')}.env`);
    await writeFile(file, text, { mode: 0o600 });
    return { file, count, skipped };
  },
  'secrets.reveal': async payload => ({ value: await core.window.secretBridge.get(payload.scope, payload.key) ?? '' }),
  'secrets.status': async payload => {
    requireCondition(payload?.repositoryId, 'COMMAND_INVALID');
    const manifest = await loadRepositoryManifest(payload.repositoryId);
    const contract = await loadConfigurationContract(payload.repositoryId);
    const { status } = await resolveConfiguration({ manifest, contract, selection: payload, secretBridge: core.window.secretBridge, env: {} });
    return { fields: status };
  },
});
