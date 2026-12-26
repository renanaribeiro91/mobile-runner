import test from 'node:test';
import assert from 'node:assert/strict';
import { staysInProject } from '../../../../../src/contexts/source/domain/links/project-links.mjs';

test('só um link que fica dentro do projeto é aceito', () => {
  for (const [location, target] of [['atalho', 'a.txt'], ['ios/links/p', '../../node_modules/p'], ['a/b', './c/d'], ['a/b', '../c']]) assert.equal(staysInProject(location, target), true, `${location} -> ${target}`);
  for (const [location, target] of [['a', '../x'], ['a/b', '../../x'], ['a', '/etc/passwd'], ['a', 'C:/x'], ['a', '..\\x'], ['a/b/c/d', 'outro/../../../../../x'], ['a', ''], ['a/b', '..'], ['a', '.']]) assert.equal(staysInProject(location, target), false, `${location} -> ${target}`);
});
