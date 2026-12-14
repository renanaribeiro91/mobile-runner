import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parseTypeScript, findNodes } from './overlays/typescript-ast.mjs';
import { requireCondition } from '../domain/errors.mjs';
import { typescript } from './typescript.mjs';

export async function readProducerExposesFromSource(readSource, angularProject, configuration) {
  const ts = typescript();
  const angular = JSON.parse(await readSource('angular.json'));
  const architect = angular.projects?.[angularProject]?.architect;
  requireCondition(architect, 'CONTRACT_DRIFT');
  const config = architect.serve?.configurations?.[configuration]?.extraWebpackConfig ??
    architect.serve?.options?.extraWebpackConfig ?? architect.build?.configurations?.[configuration]?.extraWebpackConfig ??
    architect.build?.options?.extraWebpackConfig;
  requireCondition(typeof config === 'string' && !path.posix.isAbsolute(config) && !config.includes('\\'), 'CONTRACT_DRIFT');
  async function parseFile(relative) {
    const file = path.posix.normalize(relative);
    requireCondition(file && file !== '.' && file !== '..' && !file.startsWith('../') && !path.posix.isAbsolute(file) && !file.includes('\\'), 'CONTRACT_DRIFT');
    return { file, tree: parseTypeScript(ts, await readSource(file)) };
  }
  let { file, tree } = await parseFile(config);
  const visited = new Set([file]);
  for (let depth = 0; ; depth++) {
    const reexports = findNodes(ts, tree, n => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      n.left.getText(tree) === 'module.exports' && ts.isCallExpression(n.right) && ts.isIdentifier(n.right.expression) &&
      n.right.expression.text === 'require' && n.right.arguments.length === 1 && ts.isStringLiteral(n.right.arguments[0]));
    if (!reexports.length) break;
    requireCondition(reexports.length === 1 && depth < 8, 'CONTRACT_DRIFT');
    let target = reexports[0].right.arguments[0].text;
    requireCondition(target.startsWith('./') || target.startsWith('../'), 'CONTRACT_DRIFT');
    if (!target.endsWith('.js')) target += '.js';
    ({ file, tree } = await parseFile(path.posix.join(path.posix.dirname(file), target)));
    requireCondition(!visited.has(file), 'CONTRACT_DRIFT');
    visited.add(file);
  }
  const plugins = findNodes(ts, tree, n => (ts.isCallExpression(n) || ts.isNewExpression(n)) &&
    ((ts.isIdentifier(n.expression) && ['withModuleFederationPlugin', 'ModuleFederationPlugin'].includes(n.expression.text)) ||
      (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'ModuleFederationPlugin')));
  requireCondition(plugins.length === 1 && plugins[0].arguments?.length && ts.isObjectLiteralExpression(plugins[0].arguments[0]), 'CONTRACT_DRIFT');
  const props = plugins[0].arguments[0].properties;
  const property = name => props.find(p => ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name);
  const name = property('name'), exposes = property('exposes');
  requireCondition(name && ts.isStringLiteral(name.initializer) && exposes && ts.isObjectLiteralExpression(exposes.initializer), 'CONTRACT_DRIFT');
  const result = {};
  for (const entry of exposes.initializer.properties) {
    requireCondition(ts.isPropertyAssignment(entry) && (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)) && ts.isStringLiteral(entry.initializer), 'CONTRACT_DRIFT');
    requireCondition(!Object.hasOwn(result, entry.name.text), 'CONTRACT_DRIFT');
    Object.defineProperty(result, entry.name.text, { value: entry.initializer.text, enumerable: true });
  }
  return { name: name.initializer.text, exposes: result };
}

export async function readProducerExposes(workspace, angularProject, configuration) {
  const root = await realpath(workspace);
  return readProducerExposesFromSource(async relative => {
    const file = path.resolve(root, ...relative.split('/'));
    const canonical = await realpath(file);
    const rel = path.relative(root, canonical);
    requireCondition(rel && !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel) && canonical === file, 'CONTRACT_DRIFT');
    return readFile(file, 'utf8');
  }, angularProject, configuration);
}

export async function readConsumerExposes(workspace) {
  const ts = typescript();
  const base = path.join(workspace, 'src');
  const consumers = [], warnings = [];
  async function visit(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) { await visit(file); continue; }
      if (!entry.isFile() || !entry.name.endsWith('.ts') || entry.name.endsWith('.spec.ts') || path.relative(base, file) === 'jest.setup.ts') continue;
      const source = await readFile(file, 'utf8');
      if (!source.includes('loadRemoteModule')) continue;
      const tree = parseTypeScript(ts, source);
      const calls = findNodes(ts, tree, n => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'loadRemoteModule');
      for (const call of calls) {
        const arg = call.arguments[0];
        if (!arg || !ts.isObjectLiteralExpression(arg)) continue;
        const property = arg.properties.find(p => ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === 'exposedModule');
        if (!property) continue;
        const location = { file: path.relative(workspace, file).split(path.sep).join('/'), line: tree.getLineAndCharacterOfPosition(call.getStart(tree)).line + 1 };
        if (ts.isStringLiteral(property.initializer)) consumers.push({ exposedModule: property.initializer.text, ...location });
        else warnings.push({ code: 'REMOTE_CONSUMER_DYNAMIC', ...location });
      }
    }
  }
  try { await visit(base); } catch (error) { if (error.code !== 'ENOENT' || error.path !== base) throw error; }
  return { consumers, warnings };
}

export function compare(consumers, exposes) {
  const provided = new Set(exposes);
  return consumers.filter(consumer => !provided.has(consumer.exposedModule));
}
