import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { forHost, markerProblems } from '../../../../ui/src/features/help/content/model/host-text.ts';

const guides = path.resolve(import.meta.dirname, '../../../../docs/guias');
const files = (await readdir(guides, { recursive: true })).filter(name => name.endsWith('.md') && !name.endsWith('iphone-e-simulator.md'));
const iosWords = /iPhone|Simulator|Xcode|CocoaPods/i;

test('marcador mal formado é apontado', () => {
  assert.deepEqual(markerProblems('a\n<!--mac-->\nb\n<!--/mac-->\n'), []);
  assert.equal(markerProblems('a <!--mac-->b<!--/mac-->').length, 1);
  assert.equal(markerProblems('<!--mac-->\n<!--mac-->\nx\n<!--/mac-->\n').length, 1);
  assert.equal(markerProblems('<!--mac-->\nx\n').length, 1);
  assert.equal(markerProblems('x\n<!--/mac-->\n').length, 1);
});

test('forHost mantém o bloco no Mac e remove fora dele', () => {
  const text = 'a\n<!--mac-->\nb\n<!--/mac-->\nc\n';
  assert.equal(forHost(text, true), 'a\nb\nc\n');
  assert.equal(forHost(text, false), 'a\nc\n');
});

const consecutive = text => {
  let previous = 0;
  for (const line of text.split('\n')) {
    const number = /^(\d+)\. /.exec(line)?.[1];
    if (number === undefined) { if (/^#/.test(line)) previous = 0; continue; }
    assert.ok(Number(number) === 1 || Number(number) === previous + 1, `lista numerada pula de ${previous} para ${number}: ${line.slice(0, 60)}`);
    previous = Number(number);
  }
};
const links = text => [...text.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);

for (const name of files) {
  test(`guia ${name} fora do Mac não cita iPhone nem deixa conectivo solto`, async () => {
    const source = await readFile(path.join(guides, name), 'utf8');
    assert.deepEqual(markerProblems(source), []);
    const text = forHost(source, false);
    assert.ok(!text.includes('<!--'), 'marcador restou');
    assert.ok(!iosWords.test(text), `cita iOS: ${text.match(iosWords)?.[0]}`);
    for (const line of text.split('\n').map(item => item.trim())) assert.ok(!/(^|\s)(ou|e)[.,;:]?$/.test(line) && !/^(ou|e)\s/.test(line), `conectivo solto: ${line.slice(0, 80)}`);
    consecutive(text);
  });

  test(`guia ${name} no Mac mantém todo o conteúdo`, async () => {
    const source = await readFile(path.join(guides, name), 'utf8');
    const text = forHost(source, true);
    assert.ok(!text.includes('<!--'), 'marcador restou');
    assert.equal(text, source.split('\n').filter(line => line !== '<!--mac-->' && line !== '<!--/mac-->').join('\n'));
    assert.deepEqual(links(text), links(source));
    consecutive(text);
  });
}
