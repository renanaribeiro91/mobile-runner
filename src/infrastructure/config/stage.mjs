// @ts-check
import { readFile } from 'node:fs/promises';
import { requireCondition, freeze } from '../../domain/errors.mjs';
import { relevantRequirements } from './values.mjs';
import { parseTypeScript, findNodes, editSource, sourceHash } from '../overlays/typescript-ast.mjs';

// Explicit input only. Never discover .env files or serialize supplied values in plans.
export async function readStageConfiguration(file, selection, catalog) {
  if (!file) return { values: {}, blockers: [{ code: 'CONFIG_INPUT_REQUIRED' }] };
  let input;
  try { input = JSON.parse(await readFile(file, 'utf8')); }
  catch { requireCondition(false, 'CONFIG_INPUT_INVALID'); }
  return validateStageConfiguration(input, selection, catalog);
}
export function validateStageConfiguration(input, selection, catalog) {
  requireCondition(input?.schemaVersion === 1 && input.host === selection.host && input.stage === selection.backendStage && input.variant === selection.variant, 'CONFIG_SELECTION_MISMATCH');
  requireCondition(input.values && typeof input.values === 'object' && !Array.isArray(input.values), 'CONFIG_INPUT_INVALID');
  const requirements = relevantRequirements(catalog, selection).filter(r => r.host === selection.host && /^[\w$.]+$/.test(r.field));
  const definitions = new Map(requirements.map(r => [r.field, r]));
  const values = Object.create(null);
  for (const [key, value] of Object.entries(input.values)) {
    const rule = definitions.get(key);
    requireCondition(rule && !key.split('.').some(k => ['__proto__', 'constructor', 'prototype'].includes(k)), 'CONFIG_KEY_UNKNOWN');
    requireCondition(typeof value === rule.type, 'CONFIG_TYPE_INVALID', { key });
    // Empty legacy inputs are allowed only when explicitly provided by the operator.
    // They disable that credential-dependent feature; never fabricate credentials or default them.
    requireCondition(rule.securityScope === 'PUBLIC_BROWSER_CONFIG' || (rule.securityScope === 'LEGACY_CLIENT_EXPOSED' && value === ''), 'SENSITIVE_PUBLIC_SINK', { key });
    if (/^https?:/i.test(value)) {
      const url = new URL(value);
      requireCondition(!url.username && !url.password && !url.search && !url.hash, 'CONFIG_URL_UNSAFE');
    }
    values[key] = value;
  }
  requireCondition(values.production === undefined || values.production === false, 'PRD_AUTHORIZATION_REQUIRED');
  const blockers = requirements.filter(r => r.whenRequired === 'AT_BOOTSTRAP' && !Object.hasOwn(values, r.field)).map(r => ({ code: 'CONFIG_MISSING', key: r.field, consumer: r.host }));
  const routes = input.routes ?? [];
  requireCondition(Array.isArray(routes) && routes.length <= 12 && routes.every(route => typeof route === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(route) && !route.startsWith('//')), 'ROUTE_INVALID');
  const networkOrigins = input.networkOrigins ?? [];
  requireCondition(Array.isArray(networkOrigins) && networkOrigins.length <= 32 && networkOrigins.every(origin => {
    try { const url = new URL(origin); return url.protocol === 'https:' && url.origin === origin && !url.username && !url.password && !/(^|[./-])(prd|prod|production)([./-]|$)/i.test(url.hostname); } catch { return false; }
  }), 'NETWORK_ORIGIN_INVALID');
  return freeze({ values, blockers, routes, networkOrigins });
}
export function overlayEnvironment(ts, source, values) {
  const tree = parseTypeScript(ts, source);
  const declarations = findNodes(ts, tree, n => ts.isVariableDeclaration(n) && n.name.getText(tree) === 'environment');
  requireCondition(declarations.length === 1 && ts.isObjectLiteralExpression(declarations[0].initializer), 'CONTRACT_DRIFT');
  const edits = [];
  for (const [key, value] of Object.entries(values)) {
    let object = declarations[0].initializer; const parts = key.split('.');
    for (let i = 0; i < parts.length; i++) {
      const entries = object.properties.filter(p => ts.isPropertyAssignment(p) && (p.name.text ?? p.name.getText(tree)) === parts[i]);
      requireCondition(entries.length === 1, 'CONTRACT_DRIFT', { contract: 'environment-field', key });
      const property = entries[0];
      if (i === parts.length - 1) edits.push({ start: property.initializer.getStart(tree), end: property.initializer.end, text: JSON.stringify(value) });
      else { requireCondition(ts.isObjectLiteralExpression(property.initializer), 'CONTRACT_DRIFT'); object = property.initializer; }
    }
  }
  return editSource(ts, source, edits, sourceHash(source));
}
export function assertNoEmbeddedCredentials(ts, source) {
  const tree = parseTypeScript(ts, source);
  for (const property of findNodes(ts, tree, ts.isPropertyAssignment)) {
    const name = property.name.text ?? property.name.getText(tree);
    if (!/(secret|private.?key|password|signKey|encryptKey|^csc$)/i.test(name)) continue;
    requireCondition(ts.isStringLiteral(property.initializer) && property.initializer.text === '', 'SENSITIVE_PUBLIC_SINK', { key: name });
  }
}
