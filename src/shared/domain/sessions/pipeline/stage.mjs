// @ts-check
import { STAGE_SOURCE } from './stage.constants.mjs';

// Environments belong to each project: "dev", "staging", "product", "dsv"… The Runner only checks the name format.

export const stageName = new RegExp(`^${STAGE_SOURCE}$`);
// Names that would collide with platform-prefixed profile keys ("android:dev").
const reserved = new Set(['web', 'android', 'ios', 'default']);

export const isStageName = value => typeof value === 'string' && stageName.test(value) && !reserved.has(value);

/**
 * Environments suggested for a newly registered project, from what it already declares: Android
 * flavors and Angular build configurations, else one editable neutral environment.
 */
export function suggestStages({ flavors = [], angularConfigurations = [] } = {}) {
  const from = [...flavors, ...angularConfigurations];
  const names = [...new Set(from.map(name => String(name).toLowerCase()).filter(isStageName))].slice(0, 12);
  const list = names.length ? names : ['dev'];
  return Object.fromEntries(list.map(name => [name, {
    angularConfiguration: angularConfigurations.includes(name) ? name : null,
  }]));
}
