import ts from 'typescript';

const isFunction = node => Boolean(node) && (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || (ts.isCallExpression(node) && node.arguments.some(isFunction)));
const declared = statement => ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) ? [statement.name?.text ?? 'default']
  : ts.isVariableStatement(statement) ? statement.declarationList.declarations.filter(item => isFunction(item.initializer)).map(item => item.name.getText()) : [];

/** The functions (and the error boundary, a class) a file of the interface declares at its top, and how many states it keeps. */
export function interfacePieces(source, file) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let states = 0;
  (function walk(node) { if (ts.isCallExpression(node) && node.expression.getText() === 'useState') states++; ts.forEachChild(node, walk); })(tree);
  return { functions: tree.statements.flatMap(declared), states };
}
