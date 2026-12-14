import test from 'node:test';
import assert from 'node:assert/strict';
import { pinRemote } from '../../src/domain/remote-contract.mjs';
import { resolvePublicValues, nestedPublicConfig, environmentSource } from '../../src/infrastructure/config/values.mjs';
import { parseArguments } from '../../src/cli.mjs';

test('public values: precedence, peers, typing and denied sensitive getters', () => {
  const req = [{ field: 'firebase.apiKey', sourceName: 'API_KEY', type: 'string', securityScope: 'PUBLIC_BROWSER_CONFIG' }];
  assert.equal(resolvePublicValues(req, [[{ API_KEY: 'public-key' }], [{ API_KEY: 'lower' }]])['firebase.apiKey'], 'public-key');
  assert.throws(() => resolvePublicValues(req, [[{ API_KEY: 'a' }, { API_KEY: 'b' }]]), { code: 'CONFIG_CONFLICT' });
  assert.throws(() => resolvePublicValues(req, [[{ API_KEY: false }]]), { code: 'CONFIG_TYPE_INVALID' });
  assert.throws(() => resolvePublicValues(req), { code: 'CONFIG_MISSING' });
  let accessed = false;
  assert.throws(() => resolvePublicValues([{ ...req[0], securityScope: 'LEGACY_CLIENT_EXPOSED' }], [[{ get API_KEY() { accessed = true; return 'secret'; } }]]), { code: 'SENSITIVE_PUBLIC_SINK' });
  assert.equal(accessed, false);
});
test('nested config never flattens same leaf names or allows prototype pollution', () => {
  const output = nestedPublicConfig({ 'a.key': 'one', 'b.key': 'two' });
  assert.equal(output.a.key, 'one'); assert.equal(output.b.key, 'two');
  assert.throws(() => nestedPublicConfig({ '__proto__.polluted': 'yes' }), { code: 'CONFIG_PATH_INVALID' });
  assert.throws(() => nestedPublicConfig({ a: 'one', 'a.key': 'two' }), { code: 'CONFIG_CONFLICT' });
  assert(environmentSource({ 'a.key': 'safe' }).includes('export const environment'));
});
test('remote pin rejects secrets/query/mutable published versions', () => {
  assert.equal(pinRemote({ url: 'https://example.test/1.2.3/remoteEntry.js', version: '1.2.3', source: 'published' }).version, '1.2.3');
  for (const url of ['https://user:secret@example.test/1.2.3/remoteEntry.js', 'https://example.test/remoteEntry.js?token=secret', 'file:///remoteEntry.js']) {
    assert.throws(() => pinRemote({ url, version: '1.2.3', source: 'published' }));
  }
  assert.throws(() => pinRemote({ url: 'https://example.test/latest/remoteEntry.js', version: 'latest', source: 'published' }));
});
test('CLI rejects arbitrary command/unknown args without reflecting values', () => {
  assert.throws(() => parseArguments(['session', 'start', '--command', 'secret']), { code: 'ARGUMENT_INVALID' });
  assert.throws(() => parseArguments(['run', 'extra']), { code: 'COMMAND_INVALID' });
  for (const command of ['dry', 'run', 'status', 'stop', 'cleanup', 'recover', 'gate-zero']) {
    assert.throws(() => parseArguments([command]), { code: 'COMMAND_INVALID' });
  }
  assert.throws(() => parseArguments(['doctor', '--unknown-flag', 'value']), { code: 'ARGUMENT_INVALID' });
  assert.equal(parseArguments(['session', 'plan', '--repo', 'example', '--json']).options.repo, 'example');
});
