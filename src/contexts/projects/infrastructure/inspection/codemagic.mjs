// @ts-check
import { createHash } from 'node:crypto';
import yaml from 'js-yaml';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const safeId = /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/;
const safeDirectory = /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]*$/;
const allowed = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).every(key => keys.includes(key));

/** Public, read-only subset. Commands are hashed; they never become trusted steps. */
export function inspectCodemagic(source) {
  requireCondition(typeof source === 'string' && Buffer.byteLength(source) <= 256 * 1024, 'INSPECTION_LIMIT');
  let document;
  try { document = yaml.load(source, { schema: yaml.JSON_SCHEMA, json: false }); }
  catch { return { status: 'unsupported', code: 'UNSUPPORTED_WORKFLOW_FIELD', fields: ['yaml'] }; }
  const unsupported = [];
  if (!allowed(document, ['workflows']) || !allowed(document.workflows, Object.keys(document.workflows ?? {}))) {
    return { status: 'unsupported', code: 'UNSUPPORTED_WORKFLOW_FIELD', fields: ['root'] };
  }
  if (Object.keys(document.workflows).length > 32) return { status: 'unsupported', code: 'INSPECTION_LIMIT', fields: ['workflows'] };
  const workflows = [];
  for (const [id, workflow] of Object.entries(document.workflows)) {
    if (!safeId.test(id)) { unsupported.push('workflows.<invalid-id>'); continue; }
    if (!allowed(workflow, ['name', 'working_directory', 'scripts'])) {
      unsupported.push(`workflows.${id}`); continue;
    }
    if (workflow.name !== undefined && (typeof workflow.name !== 'string' || workflow.name.length > 120)) unsupported.push(`workflows.${id}.name`);
    if (workflow.working_directory !== undefined &&
      (typeof workflow.working_directory !== 'string' || !safeDirectory.test(workflow.working_directory) ||
        workflow.working_directory.split('/').includes('..'))) unsupported.push(`workflows.${id}.working_directory`);
    if (!Array.isArray(workflow.scripts) || !workflow.scripts.length || workflow.scripts.length > 32) {
      unsupported.push(`workflows.${id}.scripts`); continue;
    }
    const scripts = [];
    for (const [index, step] of workflow.scripts.entries()) {
      if (!allowed(step, ['name', 'script', 'ignore_failure']) || typeof step.script !== 'string' ||
        !step.script.trim() || step.script.length > 8192 || step.ignore_failure === true ||
        (step.ignore_failure !== undefined && step.ignore_failure !== false) ||
        (step.name !== undefined && (typeof step.name !== 'string' || step.name.length > 120))) {
        unsupported.push(`workflows.${id}.scripts.${index}`); continue;
      }
      scripts.push({ name: step.name ?? `step-${index + 1}`, scriptSha256: hash(step.script), trust: 'NEEDS_REVIEW' });
    }
    workflows.push({ id, name: workflow.name ?? id, workingDirectory: workflow.working_directory ?? '', scripts });
  }
  return unsupported.length ? { status: 'unsupported', code: 'UNSUPPORTED_WORKFLOW_FIELD', fields: unsupported.sort() }
    : { status: 'declarative', workflows };
}
