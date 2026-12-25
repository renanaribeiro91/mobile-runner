import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const status = await readFile(new URL('../../../docs/operacao/status.md', import.meta.url), 'utf8');
const matrix = status.split('## Matriz')[1].split('\n## ')[0].split('\n').filter(line => line.startsWith('|'));
const cells = line => line.split('|').slice(1, -1).map(cell => cell.trim());
const COLUMNS = ['Capacidade', 'Navegador', 'Android emulador', 'Android físico', 'Simulador', 'iPhone físico', 'macOS', 'Windows', 'Linux'];

test('status.md é uma matriz capacidade por plataforma, sem texto corrido', () => {
  assert.deepEqual(cells(matrix[0]), COLUMNS);
  const rows = matrix.slice(2).map(cells);
  assert.ok(rows.length >= 20);
  for (const row of rows) assert.equal(row.length, COLUMNS.length, row[0]);
});

test('cada célula é real (data, evidência), teste (arquivo que existe), owner valida ou não se aplica', async () => {
  for (const row of matrix.slice(2).map(cells)) {
    for (const [index, cell] of row.slice(1).entries()) {
      const where = `${row[0]} / ${COLUMNS[index + 1]}`;
      if (cell === 'owner valida' || cell === '—') continue;
      const real = /^real \((\d{4}-\d{2}-\d{2}|[^)]*sem data registrada)[^)]*\)$/.exec(cell);
      if (real) continue;
      const proof = /^teste \((tests\/[\w./-]+(?:, tests\/[\w./-]+)*)\)$/.exec(cell);
      assert.ok(proof, `${where}: "${cell}" não é real (data, evidência), teste (arquivo) nem owner valida`);
      for (const file of proof[1].split(', ')) await access(new URL(`../../../${file}`, import.meta.url));
    }
  }
});
