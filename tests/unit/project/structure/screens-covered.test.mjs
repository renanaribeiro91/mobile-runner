import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8');

test('toda página do menu tem foto e conferência de layout antes de publicar', () => {
  const pages = [...read('ui/src/app/navigation/constants/pages.constants.ts').matchAll(/\{ id: '\w+', icon: \w+, label: '([^']+)'/g)].map(match => match[1]);
  const scenes = read('tests/ui/capture/capture-visual.mjs');
  assert.ok(pages.length >= 7);
  assert.deepEqual(pages.filter(page => !scenes.includes(`nav('${page}')`)), [], 'crie a cena da página em tests/ui/capture/capture-visual.mjs');
  assert.match(read('scripts/release/release.mjs'), /\['typecheck', 'screens'\]/);
  assert.match(read('package.json'), /"screens": "npm run build && node tests\/ui\/capture\/capture-visual\.mjs"/);
});
