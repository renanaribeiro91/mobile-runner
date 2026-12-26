import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { getSettings, setSettings } from '../../../../src/contexts/settings/infrastructure/preferences/settings.mjs';

test('settings guarda só o que o Runner usa e recusa chaves desconhecidas, inclusive o antigo vínculo de arquivo de variáveis', async t => {
  const root = await fixture(t);
  await setSettings({ logMaxBytes: 1024 }, root);
  const saved = await readFile(path.join(root, 'settings.json'), 'utf8');
  assert.deepEqual(Object.keys(await getSettings(root)).sort(), ['agentMayAct', 'allowRegistryTlsRelaxation', 'iosSigningTeam', 'logMaxBytes', 'registryUrl', 'remoteHostAllowlist', 'schemaVersion']);
  await assert.rejects(setSettings({ linkedEnvFiles: {} }, root), { code: 'CONFIG_INVALID' });
  await assert.rejects(setSettings({ registryUrl: 'https://user:secret@example.invalid/' }, root), { code: 'CONFIG_INVALID' });
  assert.equal(await readFile(path.join(root, 'settings.json'), 'utf8'), saved);
});

test('ajuste que sumiu do esquema é descartado e valor inválido volta ao padrão, regravando o arquivo, sem bloquear', async t => {
  const root = await fixture(t), file = path.join(root, 'settings.json');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(file, JSON.stringify({ schemaVersion: 1, registryUrl: 'http://inseguro.invalid/', corporateCaFile: null, allowRegistryTlsRelaxation: true, remoteHostAllowlist: ['ok.example'], logMaxBytes: 2048, linkedEnvFiles: { 'a/dsv': '/x' }, outroDeOutraVersao: 1 }));
  const seen = await getSettings(root);
  assert.equal(seen.registryUrl, null);
  assert.deepEqual(seen.remoteHostAllowlist, ['ok.example']);
  assert.equal(seen.logMaxBytes, 2048);
  assert.equal('linkedEnvFiles' in seen, false);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(Object.keys(saved).sort(), ['agentMayAct', 'allowRegistryTlsRelaxation', 'iosSigningTeam', 'logMaxBytes', 'registryUrl', 'remoteHostAllowlist', 'schemaVersion']);
  await writeFile(file, 'isto não é json');
  assert.equal((await getSettings(root)).logMaxBytes, 52428800);
});

test('a equipe de assinatura do iPhone é só um id de equipe ou nada, e a escolha vale quando existe entre as equipes do Mac', async t => {
  const root = await fixture(t);
  assert.equal((await getSettings(root)).iosSigningTeam, null);
  assert.equal((await setSettings({ iosSigningTeam: 'ZZ99YY88XX' }, root)).iosSigningTeam, 'ZZ99YY88XX');
  await assert.rejects(setSettings({ iosSigningTeam: 'time com espaço' }, root), { code: 'CONFIG_INVALID' });
  assert.equal((await getSettings(root)).iosSigningTeam, 'ZZ99YY88XX');
  const { chooseTeam } = await import('../../../../src/contexts/devices/infrastructure/ios/device/signing/signing-team.mjs');
  assert.equal(chooseTeam([{ id: 'AB12CD34EF' }, { id: 'ZZ99YY88XX' }], 'ZZ99YY88XX'), 'ZZ99YY88XX');
  assert.equal(chooseTeam([{ id: 'AB12CD34EF' }], 'ZZ99YY88XX'), 'AB12CD34EF', 'a equipe escolhida que saiu do chaveiro não trava: vale a primeira');
  assert.equal((await setSettings({ iosSigningTeam: null }, root)).iosSigningTeam, null);
});

test('quem acompanha os ajustes é avisado a cada gravação, e um ouvinte que falha não impede salvar', async t => {
  const { onSettingsChanged } = await import('../../../../src/contexts/settings/infrastructure/preferences/settings.mjs');
  const root = await fixture(t), seen = [];
  const stopFailing = onSettingsChanged(() => { throw new Error('ouvinte ruim'); });
  const stop = onSettingsChanged(value => seen.push(value.logMaxBytes));
  t.after(() => { stop(); stopFailing(); });
  await setSettings({ logMaxBytes: 4096 }, root);
  assert.deepEqual(seen, [4096]);
  assert.equal((await getSettings(root)).logMaxBytes, 4096);
});
