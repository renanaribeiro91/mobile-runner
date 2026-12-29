import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSigningTeam, chooseTeam } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/signing/signing-team.mjs';
import { xcodeAccounts } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/signing/xcode-accounts.mjs';
import { parseIdentities, signingTeams, teamNameOfSubject, teamOfSubject } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/signing/team-certificates.mjs';

const LISTING = `  1) 4755D8FB79F970072708A220F631C598BF5A3493 "Apple Development: Pessoa Exemplo (ABCD123456)"
  2) 0123456789ABCDEF0123456789ABCDEF01234567 "iPhone Developer: Outra Pessoa (EFGH123456)"
  3) 89ABCDEF0123456789ABCDEF0123456789ABCDEF "Developer ID Application: Empresa (ZZZZ999999)"
     3 valid identities found`;
const subjectOf = ou => `subject=C=US,O=Empresa Exemplo,OU=${ou},CN=Apple Development: Pessoa Exemplo (ABCD123456),UID=1A2B3C4D5E`;

test('só identidades de desenvolvimento valem; o time vem do OU do certificado, não do código entre parênteses do nome', () => {
  assert.deepEqual(parseIdentities(LISTING).map(item => item.name), ['Apple Development: Pessoa Exemplo (ABCD123456)', 'iPhone Developer: Outra Pessoa (EFGH123456)']);
  assert.equal(teamOfSubject(subjectOf('TEAM123456')), 'TEAM123456');
  assert.equal(teamOfSubject('subject=C=US,CN=sem time'), undefined);
  assert.equal(teamNameOfSubject(subjectOf('TEAM123456')), 'Empresa Exemplo');
  assert.equal(teamNameOfSubject('subject=C=US,O=Empresa\\, Filial,OU=TEAM123456,CN=x'), 'Empresa, Filial');
  assert.equal(teamNameOfSubject('subject=C=US,CN=sem time'), undefined);
});

test('lê os times do chaveiro sem pedir senha: um comando para listar, um por certificado, e o time único sai ordenado e sem repetição', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  const calls = [];
  const teams = await signingTeams({ run: async (file, args, input) => {
    calls.push([file.split('/').at(-1), ...args]);
    if (args[0] === 'find-identity') return LISTING;
    if (args[0] === 'find-certificate') return `-----BEGIN CERTIFICATE-----\n${args[2]}\n-----END CERTIFICATE-----`;
    return subjectOf(input.includes('Outra') ? 'TEAM222222' : 'TEAM111111');
  } });
  assert.deepEqual(teams, [{ id: 'TEAM111111', name: 'Empresa Exemplo' }, { id: 'TEAM222222', name: 'Empresa Exemplo' }]);
  assert.deepEqual(calls[0], ['security', 'find-identity', '-v', '-p', 'codesigning']);
  assert.ok(calls.filter(call => call[1] === 'find-certificate').every(call => call[2] === '-c' && call[4] === '-p'));
});

test('sem certificado de desenvolvimento não há time: WDA_NO_SIGNING_TEAM; com vários, vale o escolhido, senão o primeiro', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  assert.deepEqual(await signingTeams({ run: async () => '     0 valid identities found' }), []);
  const two = [{ id: 'A' }, { id: 'B' }];
  assert.throws(() => chooseTeam([]), { code: 'WDA_NO_SIGNING_TEAM' });
  assert.equal(chooseTeam(two), 'A');
  assert.equal(chooseTeam(two, 'B'), 'B');
  assert.equal(chooseTeam(two, 'C'), 'A');
});

test('nesta máquina, a leitura real do chaveiro responde sem erro (a lista pode ser vazia)', async t => {
  if (process.platform !== 'darwin') { t.skip('só no macOS'); return; }
  const teams = await signingTeams();
  assert.ok(teams.every(team => /^[A-Z0-9]{10}$/.test(team.id)));
});

test('o build do iPhone assina com a equipe escolhida, senão a do certificado do Mac, e sem certificado não inventa equipe', async () => {
  assert.equal(await buildSigningTeam(undefined, { run: async () => '     0 valid identities found' }), null);
});

test('a equipe do build é o Team ID: a escolhida, senão paga com certificado, senão paga da conta, e a Personal Team por último', async () => {
  const listing = n => `  1) ${'A'.repeat(40)} "Apple Development: Fulano (X${n})"\n     1 valid identities found`;
  const account = teams => JSON.stringify({ 'conta-1': teams.map(([teamID, free]) => ({ teamID, teamName: `Equipe ${teamID}`, isFreeProvisioningTeam: free })) });
  const stub = ({ certified, teams }) => async (file, args) => {
    if (file === '/usr/bin/defaults') return '<plist/>';
    if (file === '/usr/bin/plutil') return account(teams);
    if (args[0] === 'find-identity') return certified ? listing(1) : '     0 valid identities found';
    if (args[0] === 'find-certificate') return 'PEM';
    return `subject=CN=Apple Development: Fulano (X1),OU=${certified},O=Empresa`;
  };
  const both = [['PERSONAL01', true], ['PAGATEAM01', false]];
  assert.deepEqual((await buildSigningTeam(undefined, { run: stub({ certified: 'PAGATEAM01', teams: both }) }))?.id, 'PAGATEAM01');
  assert.equal((await buildSigningTeam(undefined, { run: stub({ certified: null, teams: both }) }))?.id, 'PAGATEAM01');
  assert.equal((await buildSigningTeam(undefined, { run: stub({ certified: null, teams: [['PERSONAL01', true]] }) }))?.id, 'PERSONAL01');
  assert.equal((await buildSigningTeam('PERSONAL01', { run: stub({ certified: 'PAGATEAM01', teams: both }) }))?.id, 'PERSONAL01');
});

test('contas do Xcode: conectada, com equipes no formato novo ou antigo, sem conta e ilegível são respostas diferentes', async () => {
  const mac = records => ({ run: async (file, args) => {
    if (file === '/usr/bin/defaults') { if (!records) throw new Error('negado'); return '<plist/>'; }
    if (!(args[1] in records)) throw new Error('sem a chave');
    return JSON.stringify(records[args[1]]);
  } });
  const team = [{ teamID: 'PAGATEAM01', teamName: 'Empresa', isFreeProvisioningTeam: false }], read = { id: 'PAGATEAM01', name: 'Empresa', free: false };
  assert.deepEqual(await xcodeAccounts(mac({ IDEProvisioningTeamByIdentifier: { a: team } })), { signedIn: true, teams: [read] });
  assert.deepEqual(await xcodeAccounts(mac({ IDEProvisioningTeams: { 'pessoa@exemplo.com': team } })), { signedIn: true, teams: [read] });
  assert.deepEqual(await xcodeAccounts(mac({ DVTDeveloperAccountManagerAppleIDLists: { 'IDE.Identifiers.Prod': [{ identifier: 'pessoa@exemplo.com' }] } })), { signedIn: true, teams: [] });
  assert.deepEqual(await xcodeAccounts(mac({ DVTDeveloperAccountManagerAppleIDLists: { 'IDE.Identifiers.Prod': [] } })), { signedIn: false, teams: [] });
  assert.deepEqual(await xcodeAccounts(mac(null)), { signedIn: undefined, teams: [] });
});
