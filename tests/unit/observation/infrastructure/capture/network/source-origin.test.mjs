import test from 'node:test';
import assert from 'node:assert/strict';
import { mapAddressOf, originalPosition, parseSourceMap } from '../../../../../../src/contexts/observation/domain/inspector/source-map.mjs';
import { createOriginResolver } from '../../../../../../src/contexts/observation/infrastructure/capture/network/source-origin.mjs';

// "AAAA" maps generated 1:1 to src/a.ts 1:1; "SAAS" moves 9 columns on both sides (line 1), ";AACA" is generated line 2 -> source line 2, same column as before.
const MAP = JSON.stringify({ version: 3, sources: ['webpack:///./src/app/a.ts'], mappings: 'AAAA,SAAS;AACA' });

test('a posição do arquivo servido vira arquivo e linha do código', () => {
  const map = parseSourceMap(MAP);
  assert.deepEqual(originalPosition(map, 1, 1), { file: 'src/app/a.ts', line: 1, column: 1 });
  assert.deepEqual(originalPosition(map, 1, 12), { file: 'src/app/a.ts', line: 1, column: 10 });
  assert.deepEqual(originalPosition(map, 2, 1), { file: 'src/app/a.ts', line: 2, column: 10 });
  assert.equal(originalPosition(map, 9, 1), null);
  assert.equal(parseSourceMap('{"version":2}'), null);
  assert.equal(parseSourceMap('não é json'), null);
});

test('o endereço do mapa vem do fim do script', () => {
  assert.equal(mapAddressOf('code();\n//# sourceMappingURL=main.js.map\n'), 'main.js.map');
  assert.equal(mapAddressOf('code();'), null);
});

test('o resolvedor lê o .map do servidor da sessão uma vez e deixa o quadro como está quando não há mapa', async () => {
  const asked = [];
  const files = { 'http://127.0.0.1:4200/main.js.map': MAP };
  const resolver = createOriginResolver({ fetchText: async (address, known) => { asked.push(address); return files[address] ? (known === 'v1' ? { same: true } : { text: files[address], validator: 'v1' }) : null; } });
  const frames = [{ function: 'go', url: 'http://10.0.2.2:4200/main.js', line: 2, column: 1 }, { function: 'x', url: 'http://externo/lib.js', line: 1, column: 1 }];
  const [mapped, other] = await resolver.resolve(frames, 'http://127.0.0.1:4200');
  assert.deepEqual(mapped.source, { file: 'src/app/a.ts', line: 2, column: 10 });
  assert.equal(other.source, undefined);
  await resolver.resolve(frames, 'http://127.0.0.1:4200');
  assert.equal(asked.filter(address => address.endsWith('/main.js.map')).length, 2, 'a segunda leitura só confere o validador');
  assert.ok(asked.every(address => address.startsWith('http://127.0.0.1:4200/')));
  assert.deepEqual(await resolver.resolve(frames, undefined), frames);
});

test('o mapa embutido no script também vale', async () => {
  const inline = `code();\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(MAP).toString('base64')}`;
  const resolver = createOriginResolver({ fetchText: async address => address === 'http://h/m.js' ? { text: inline } : null });
  const [frame] = await resolver.resolve([{ url: 'http://h/m.js', line: 1, column: 1 }], 'http://h');
  assert.equal(frame.source.file, 'src/app/a.ts');
});

test('sem mapa a nova tentativa só vem depois de um tempo', async () => {
  let at = 0, asked = 0;
  const resolver = createOriginResolver({ fetchText: async () => { asked++; return null; }, now: () => at });
  const frame = [{ url: 'http://h/m.js', line: 1, column: 1 }];
  await resolver.resolve(frame, 'http://h'); await resolver.resolve(frame, 'http://h');
  const first = asked;
  at = 60_000; await resolver.resolve(frame, 'http://h');
  assert.ok(asked > first && first === 2);
});

test('mapa velho depois de um rebuild: o validador novo troca o mapa, e o mesmo não é lido de novo', async () => {
  const REBUILT = JSON.stringify({ version: 3, sources: ['webpack:///./src/app/b.ts'], mappings: 'AAAA,SAAS;AACA' });
  let current = { text: MAP, validator: 'v1' };
  const resolver = createOriginResolver({ fetchText: async (address, known) => address.endsWith('main.js.map') ? (known === current.validator ? { same: true } : current) : null });
  const frame = [{ url: 'http://h/main.js', line: 1, column: 1 }];
  assert.equal((await resolver.resolve(frame, 'http://h'))[0].source.file, 'src/app/a.ts');
  assert.equal((await resolver.resolve(frame, 'http://h'))[0].source.file, 'src/app/a.ts');
  current = { text: REBUILT, validator: 'v2' };
  assert.equal((await resolver.resolve(frame, 'http://h'))[0].source.file, 'src/app/b.ts');
});

test('um mapa maior que o limite não é lido', async () => {
  const big = new Response(new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(8 * 1024 * 1024)); } }));
  const original = globalThis.fetch;
  globalThis.fetch = async () => big;
  try {
    const resolver = createOriginResolver();
    const [frame] = await resolver.resolve([{ url: 'http://h/m.js', line: 1, column: 1 }], 'http://h');
    assert.equal(frame.source, undefined);
  } finally { globalThis.fetch = original; }
});
