// @ts-check
import { optionList } from '../../../../shared/domain/values/choice/resolution.mjs';

/** @typedef {import('../../tools/catalog/tool.d.mts').Call} Call */

/** The options a missing field can take, from the Runner: the lines that say them and the choices when one pick is enough. @param {string} field @param {any} schema @param {any} args @param {Call} call @param {any} tool @returns {Promise<{ lines: string[], options?: { id: string, name?: string }[] }>} */
export async function optionsFor(field, schema, args, call, tool) {
  const known = tool.choices?.[field];
  if (known) return { lines: [`${field}: ${optionList(known)}`], options: known };
  if (schema?.enum) return { lines: [`${field}: ${schema.enum.join(', ')}`], options: schema.enum.map((/** @type {string} */ id) => ({ id })) };
  if (field === 'project') { const projects = /** @type {any[]} */ (await call('catalog.list', {})); const options = projects.map(project => ({ id: project.id, name: project.manifest?.displayName })); return { lines: [`Projetos: ${optionList(options)}`], options }; }
  if (field === 'environment' && args.project) {
    const options = await call('session.options', { repositoryId: args.project, sourceMode: 'local' }).catch(() => null);
    const names = options?.contract?.names?.environments ?? {};
    const choices = Object.keys(options?.stages ?? {}).map(id => ({ id, name: names[id] }));
    return choices.length ? { lines: [`Ambientes de ${args.project}: ${optionList(choices)}`], options: choices } : { lines: [] };
  }
  if (field === 'device' && ['android', 'ios'].includes(args.platform)) {
    const devices = /** @type {any[]} */ (await call('devices.list', { platform: args.platform }).catch(() => []));
    return { lines: [`Aparelhos (${args.platform}): ${devices.length ? optionList(devices) : 'nenhum'}`], options: devices };
  }
  if (field === 'planDigest') return { lines: ['planDigest vem de session_plan: chame session_plan com project, environment e platform e use o digest dele.'] };
  return { lines: [] };
}
