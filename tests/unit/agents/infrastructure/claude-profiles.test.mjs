import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { claudeProfiles, profileEnv, recordClaudeProfile } from '../../../../src/contexts/agents/infrastructure/claude-profiles.mjs';

test('perfis do Claude: o padrão sempre, mais os que se ligaram ao Runner, sem repetir nem guardar o que não existe', async t => {
  const root = await fixture(t), work = path.join(root, 'perfil-trabalho');
  await mkdir(work);
  assert.deepEqual(await claudeProfiles(root), [null]);
  assert.equal(await recordClaudeProfile(root, work), true);
  assert.equal(await recordClaudeProfile(root, work), false, 'o mesmo perfil não entra duas vezes');
  assert.equal(await recordClaudeProfile(root, path.join(os.homedir(), '.claude')), false, 'o padrão já é o null');
  assert.equal(await recordClaudeProfile(root, 'relativo/perfil'), false);
  assert.equal(await recordClaudeProfile(root, path.join(root, 'nao-existe')), false);
  assert.equal(await recordClaudeProfile(root, ''), false, 'sem CLAUDE_CONFIG_DIR é o padrão');
  assert.deepEqual(await claudeProfiles(root), [null, work]);
  assert.equal(profileEnv(work, { CLAUDE_CONFIG_DIR: '/outro', PATH: '/bin' }).CLAUDE_CONFIG_DIR, work);
  assert.equal('CLAUDE_CONFIG_DIR' in profileEnv(null, { CLAUDE_CONFIG_DIR: '/outro' }), false, 'o padrão roda sem a variável, mesmo que o Runner a herde');
});
