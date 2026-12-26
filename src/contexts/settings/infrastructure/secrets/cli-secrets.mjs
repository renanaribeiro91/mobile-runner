import { STAGE_SOURCE } from '../../../../shared/domain/sessions/pipeline/stage.constants.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';

export function envKey(scope, key) {
  requireCondition(typeof scope === 'string' && new RegExp(`^[a-z0-9][a-z0-9._-]*\\/${STAGE_SOURCE}$`).test(scope), 'CONFIG_INVALID');
  requireCondition(typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key), 'CONFIG_INVALID');
  return `MR_SECRET_${scope.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}_${key.toUpperCase()}`;
}

// Values come from the environment of the process. Callers must not return values to renderer.
export async function resolveCliSecrets(scope, keys, { env = process.env } = {}) {
  requireCondition(Array.isArray(keys) && new Set(keys).size === keys.length, 'CONFIG_INVALID');
  const result = Object.create(null);
  for (const key of keys) {
    const qualified = envKey(scope, key);
    const value = env[qualified];
    if (typeof value === 'string' && value.length) result[key] = value;
  }
  return result;
}
