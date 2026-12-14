// @ts-check
import { createHash } from 'node:crypto';
import { requireCondition } from '../../domain/errors.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');

export function parseTypeScript(ts, source) {
  const tree = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  requireCondition(tree.parseDiagnostics.length === 0, 'CONTRACT_DRIFT', { contract: 'typescript-syntax' });
  return tree;
}
export function findNodes(ts, tree, predicate) {
  const matches = [];
  function visit(node) { if (predicate(node)) matches.push(node); ts.forEachChild(node, visit); }
  visit(tree); return matches;
}
export function editSource(ts, source, edits, expectedHash) {
  requireCondition(hash(source) === expectedHash, 'CONTRACT_DRIFT', { contract: 'input-fingerprint' });
  let boundary = source.length; let output = source;
  // At an equal offset replace the token before inserting an import at that offset.
  for (const edit of [...edits].sort((a, b) => b.start - a.start || b.end - a.end)) {
    requireCondition(edit.start >= 0 && edit.end >= edit.start && edit.end <= boundary, 'OVERLAY_OVERLAP');
    output = output.slice(0, edit.start) + edit.text + output.slice(edit.end); boundary = edit.start;
  }
  parseTypeScript(ts, output);
  return { source: output, inputHash: expectedHash, outputHash: hash(output), edits: edits.length };
}
export { hash as sourceHash };
