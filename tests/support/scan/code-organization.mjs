import ts from 'typescript';

const SCRIPT_KINDS = { '.tsx': ts.ScriptKind.TSX, '.ts': ts.ScriptKind.TS };

function isLiteral(node) {
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return isLiteral(node.expression);
  if (ts.isPrefixUnaryExpression(node)) return isLiteral(node.operand);
  if (ts.isBinaryExpression(node)) return isLiteral(node.left) && isLiteral(node.right);
  if (ts.isStringLiteralLike(node)) return node.getText().split('\n').length <= 4;
  return ts.isNumericLiteral(node) || ts.isRegularExpressionLiteral(node);
}

/** `ReturnType<typeof useX>`: the function is the definition, so its name for the type stays with it. */
const isInferred = type => ts.isTypeReferenceNode(type) && type.typeName.getText() === 'ReturnType' && ts.isTypeQueryNode(type.typeArguments?.[0]);

/** What a file declares at its top level that belongs in a `*.constants` or `*.types` file: literal values and, in the interface, types. */
export function misplacedDeclarations(source, file) {
  const extension = file.slice(file.lastIndexOf('.'));
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, SCRIPT_KINDS[extension] ?? ts.ScriptKind.JS);
  const found = { constants: [], types: [] };
  for (const statement of parsed.statements) {
    if ((ts.isTypeAliasDeclaration(statement) && !isInferred(statement.type)) || ts.isInterfaceDeclaration(statement)) found.types.push(statement.name.text);
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) if (ts.isIdentifier(name) && initializer && isLiteral(initializer)) found.constants.push(name.text);
  }
  return found;
}
