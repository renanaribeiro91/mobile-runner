import { requiredFields } from '../infrastructure/config-contracts.mjs';
import { resolveCliSecrets } from '../infrastructure/secrets.mjs';
import { envLine, readEnvFile } from '../infrastructure/config/project-env-files.mjs';
import { requireCondition } from '../domain/errors.mjs';

// Values remain in the core; status is safe to return to the renderer.
export async function resolveConfiguration({ manifest, contract, selection, secretBridge, env, root }) {
  const fields = requiredFields(contract, { ...selection, manifest });
  const scope = `${manifest.id}/${selection.stage}`;
  const values = await resolveCliSecrets(scope, fields.map(field => field.key), { env, root });
  if (secretBridge) {
    for (const field of fields) {
      if (Object.hasOwn(values, field.key)) continue;
      const value = await secretBridge.get(scope, field.key);
      if (typeof value === 'string' && value.length) values[field.key] = value;
    }
  }
  const status = fields.map(field => ({ ...field, present: Object.hasOwn(values, field.key) }));
  return { values, status };
}

const present = value => (typeof value === 'string' && value.length > 0) ||
  typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean';
export function missingRunProfileFields({ fields, values }) {
  return fields.filter(field => !field.optional && !present(values[field.key])).map(field => field.key);
}
/** Every declared variable without a value, optional ones included: when the app fails to open, any of them may be the cause. */
export const emptyFields = ({ fields, values }) => fields.filter(field => !present(values[field.key])).map(field => field.key);

const stageNames = (contract, stage) => {
  requireCondition(contract.stageProfiles.includes(stage), 'STAGE_UNSUPPORTED');
  return [...new Set(contract.fieldDefinitions.filter(field => !field.stages.length || field.stages.includes(stage)).map(field => field.name))];
};

/**
 * Saves what a .env the person chose holds for the environment's variables: importing is editing, so a saved value is replaced.
 * Names the file holds but the contract does not declare never reach a session, so they come back to be declared or removed.
 */
export async function importEnvFile({ contract, stage, secretBridge, file }) {
  const names = stageNames(contract, stage), scope = `${contract.repositoryId}/${stage}`;
  const values = await readEnvFile(file);
  const imported = [];
  for (const name of names.filter(item => Object.hasOwn(values, item))) { await secretBridge.set(scope, name, values[name]); imported.push(name); }
  const declared = new Set(contract.fieldDefinitions.map(field => field.name));
  return { imported, undeclared: Object.keys(values).filter(name => !declared.has(name)).sort() };
}

/** The environment's saved values as a .env, ready to import here or on another computer. */
export async function exportEnvText({ contract, stage, secretBridge }) {
  const lines = [], skipped = [];
  for (const name of stageNames(contract, stage)) {
    const value = await secretBridge.get(`${contract.repositoryId}/${stage}`, name);
    if (!value) continue;
    const line = envLine(name, value);
    if (line) lines.push(line); else skipped.push(name);
  }
  return { text: lines.length ? `${lines.join('\n')}\n` : '', count: lines.length, skipped };
}
