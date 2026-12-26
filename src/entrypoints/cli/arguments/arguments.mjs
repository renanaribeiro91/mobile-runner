import path from 'node:path';
import { parseArgs } from 'node:util';
import { ANDROID_USER_CHOICE } from '../../../contexts/devices/infrastructure/android/app/android-profiles.constants.mjs';
import { findRepository } from '../../../contexts/projects/application/registration/catalog.mjs';
import { REMOVABLE_GROUPS } from '../../../shared/domain/values/size/disk-groups.constants.mjs';
import { requireCondition, RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { COMMANDS, COMMAND_OPTIONS, GROUPED, ONLY_FOR, TEXT_OPTIONS } from './arguments.constants.mjs';

export function parseArguments(args) {
  let parsed;
  try { parsed = parseArgs({ args, options: { ...Object.fromEntries(TEXT_OPTIONS.map(key => [key, { type: 'string' }])), json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, share: { type: 'boolean' }, follow: { type: 'boolean' }, yes: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, checkout: { type: 'string', multiple: true }, 'link': { type: 'string', multiple: true } }, allowPositionals: true, strict: true }); }
  catch { throw new RunnerError('ARGUMENT_INVALID'); }
  const command = parsed.positionals.length === 2 && GROUPED.includes(parsed.positionals[0])
    ? parsed.positionals.join('.') : parsed.positionals.length === 1 ? parsed.positionals[0] : '';
  if (parsed.values.help || command === 'help' || args.length === 0) return { command: 'help', options: {} };
  requireCondition(COMMANDS.includes(command), 'COMMAND_INVALID');
  const { values } = parsed, given = Object.keys(values), allowed = COMMAND_OPTIONS[command];
  requireCondition(!allowed || given.every(option => allowed.includes(option)), 'ARGUMENT_INVALID');
  requireCondition(given.every(option => !ONLY_FOR[option] || ONLY_FOR[option] === command), 'ARGUMENT_INVALID');
  requireCondition(values.groups === undefined || values.groups.split(',').every(group => REMOVABLE_GROUPS.includes(group)), 'ARGUMENT_INVALID');
  requireCondition(values['max-age-days'] === undefined || /^[1-9]\d{0,3}$/.test(values['max-age-days']), 'ARGUMENT_INVALID');
  return { command, options: values };
}

export function sourceRoots(options) {
  const ids = new Set([...Object.keys(process.env).filter(key => key !== 'MR_DATA_DIR' && /^MR_[A-Z0-9]+_DIR$/.test(key)).map(key => key.slice(3, -4).toLowerCase()), ...Object.keys(options).filter(key => key.endsWith('-root')).map(key => key.slice(0, -5))]);
  return Object.fromEntries([...ids].map(id => [id, path.resolve(options[id + '-root'] ?? process.env['MR_' + id.toUpperCase() + '_DIR'])]));
}

export async function sessionIntent(options) {
  requireCondition(typeof options.repo === 'string' && typeof options.stage === 'string', 'ARGUMENT_INVALID');
  const source = options.source ?? 'branch';
  requireCondition(['local', 'branch'].includes(source), 'ARGUMENT_INVALID');
  const mode = source === 'local' ? 'local' : 'ref';
  requireCondition(options['android-user'] === undefined || ANDROID_USER_CHOICE.test(options['android-user']), 'ARGUMENT_INVALID');
  const repository = await findRepository(dataDir, options.repo, { optional: true });
  const ref = mode === 'local' ? undefined : options.ref ?? repository?.defaultBranch;
  requireCondition(mode !== 'local' || options.ref === undefined, 'ARGUMENT_INVALID');
  return { repositoryId: options.repo, stage: options.stage, platform: options.platform ?? 'web', variant: options.variant ?? '', sourceMode: mode, ...(ref ? { ref } : {}), ...(options.device ? { device: options.device } : {}),
    ...(options['android-user'] ? { androidUser: options['android-user'] } : {}),
    // <projeto>[@<ref>]: sem @ é a pasta do projeto.
    ...(options.link ? { links: options.link.map(text => { const [repositoryId, ...ref] = text.split('@'); return ref.length ? { repositoryId, sourceMode: 'ref', ref: ref.join('@') } : { repositoryId, sourceMode: 'local' }; }) } : {}) };
}
