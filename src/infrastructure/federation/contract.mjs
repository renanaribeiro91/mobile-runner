// @ts-check
import { requireCondition } from '../../domain/errors.mjs';
import { parseTypeScript, findNodes } from '../overlays/typescript-ast.mjs';

export function inspectFederation(ts, source, expectedExposes) {
  const tree = parseTypeScript(ts, source);
  const calls = findNodes(ts, tree, n => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'withModuleFederationPlugin');
  requireCondition(calls.length === 1 && calls[0].arguments.length === 1 && ts.isObjectLiteralExpression(calls[0].arguments[0]), 'CONTRACT_DRIFT');
  const options = calls[0].arguments[0];
  const exposes = options.properties.filter(n => ts.isPropertyAssignment(n) && n.name.text === 'exposes');
  requireCondition(exposes.length === 1 && ts.isObjectLiteralExpression(exposes[0].initializer), 'EXPOSE_MISSING');
  const entries = exposes[0].initializer.properties;
  const result = {};
  for (const expected of expectedExposes) {
    const entry = entries.filter(n => ts.isPropertyAssignment(n) && n.name.text === expected);
    requireCondition(entry.length === 1 && ts.isStringLiteral(entry[0].initializer), 'EXPOSE_MISSING');
    const target = entry[0].initializer.text;
    requireCondition(target.startsWith('./') && !target.split('/').includes('..'), 'CONTRACT_PATH_ESCAPE');
    result[expected] = target;
  }
  return result;
}
