// Varredura sintática dos lançadores e dos literais presentes no código de produção.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

const CODE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(name));
    else if (/\.(mjs|cjs|js)$/.test(entry.name) && !/\.test\.(mjs|cjs|js)$/.test(entry.name)) files.push(name);
  }
  return files;
}

export function scanSource(source, file) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (tree.parseDiagnostics.length) throw new Error(`Não foi possível analisar ${file}: ${tree.parseDiagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, ' ')).join('; ')}`);
  const thrown = new Set();
  const literals = new Set();
  const values = (node) => {
    if (!node) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (CODE.test(node.text)) thrown.add(node.text);
    } else if (ts.isParenthesizedExpression(node)) values(node.expression);
    else if (ts.isConditionalExpression(node)) { values(node.whenTrue); values(node.whenFalse); }
    else if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) {
      values(node.left); values(node.right);
    }
  };
  const visit = (node) => {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && CODE.test(node.text)) literals.add(node.text);
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'RunnerError') values(node.arguments?.[0]);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === 'requireCondition') values(node.arguments[1]);
      if (node.expression.text === 'toolFailure' || node.expression.text === 'ipcError') values(node.arguments[0]);
    }
    // Object.assign(new Error(...), { code }) e variações: o código vai na propriedade do erro.
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'Object.assign' &&
        node.arguments[0] && ts.isNewExpression(node.arguments[0]) && node.arguments[0].expression.getText(tree).endsWith('Error')) {
      for (const argument of node.arguments.slice(1)) {
        if (!ts.isObjectLiteralExpression(argument)) continue;
        for (const property of argument.properties) {
          if (ts.isPropertyAssignment(property) && property.name.getText(tree) === 'code') values(property.initializer);
        }
      }
    }
    // O comando supervisionado guarda o código antes de lançar RunnerError(failure).
    if (file.replaceAll('\\', '/').endsWith('/shared/process/execution/child/supervised-command.mjs') &&
        ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(node.left) && node.left.text === 'failure') values(node.right);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { thrown, literals };
}

/** @returns {Promise<Map<string, string[]>>} código -> arquivos onde é lançado */
export async function thrownCodes(root, directories = ['src', 'electron']) {
  const found = new Map();
  for (const directory of directories) {
    for (const file of await sourceFiles(path.join(root, directory))) {
      const relative = path.relative(root, file);
      for (const code of scanSource(await readFile(file, 'utf8'), relative).thrown) {
        found.set(code, [...(found.get(code) ?? []), relative]);
      }
    }
  }
  return found;
}
