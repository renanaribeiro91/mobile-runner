import test from 'node:test';
import assert from 'node:assert/strict';
import { liveReloadOf } from '../../../../../src/contexts/source/domain/live-reload/live-reload.mjs';
import { errorMessages } from '../../../../../src/shared/domain/errors/error-messages.mjs';

const running = { state: 'RUNNING' };
const cases = [
  ['Branch nativa instalada: indisponível, o app é completo no aparelho', 'android', { ...running, sourceMode: 'ref', live: undefined }, { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_BRANCH_APP' }],
  ['Branch no iPhone: o mesmo estado', 'ios', { ...running, sourceMode: 'ref' }, { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_BRANCH_APP' }],
  ['Branch na web: o mesmo estado', 'web', { ...running, sourceMode: 'ref' }, { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_BRANCH_APP' }],
  ['Testar uma branch no celular com a rota no ar: ativo, como a pasta', 'ios', { ...running, sourceMode: 'ref', live: 'ACTIVE' }, { state: 'ACTIVE' }],
  ['Testar uma branch no celular ainda subindo: configurado', 'android', { state: 'STARTING', sourceMode: 'ref' }, { state: 'CONFIGURED' }],
  ['pasta local ainda subindo: configurado', 'android', { state: 'STARTING', sourceMode: 'local' }, { state: 'CONFIGURED' }],
  ['pasta local ainda subindo na web: configurado', 'web', { state: 'STARTING', sourceMode: 'local' }, { state: 'CONFIGURED' }],
  ['pasta local com a rota no ar: ativo', 'ios', { ...running, sourceMode: 'local', live: 'ACTIVE' }, { state: 'ACTIVE' }],
  ['pasta local na web com a sincronização no ar: ativo', 'web', { state: 'APP_READY', sourceMode: 'local', live: 'ACTIVE' }, { state: 'ACTIVE' }],
  ['pasta local sem servidor web no ambiente: indisponível, sem rota', 'android', { ...running, sourceMode: 'local' }, { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_NO_ROUTE' }],
  ['a rota fechou depois de 12 horas: falhou, com a ação de recomeçar', 'ios', { ...running, sourceMode: 'local', live: 'ACTIVE', liveIssue: 'DEVICE_ROUTE_EXPIRED' }, { state: 'FAILED', code: 'DEVICE_ROUTE_EXPIRED', action: 'restart' }],
  ['o app nunca pediu a primeira tela: falhou', 'android', { ...running, sourceMode: 'local', live: 'ACTIVE', liveIssue: 'APP_FIRST_SCREEN_TIMEOUT', deviceRequests: 0 }, { state: 'FAILED', code: 'APP_FIRST_SCREEN_TIMEOUT', action: 'restart' }],
  ['o app pediu a tela depois do aviso: voltou a ativo', 'android', { ...running, sourceMode: 'local', live: 'ACTIVE', liveIssue: 'APP_FIRST_SCREEN_TIMEOUT', deviceRequests: 4 }, { state: 'ACTIVE' }],
  ['sessão que terminou não tem Live Reload a dizer', 'ios', { state: 'STOPPED', sourceMode: 'local', live: 'ACTIVE' }, undefined],
  ['sessão parando não tem Live Reload a dizer', 'android', { state: 'STOPPING', sourceMode: 'local', live: 'ACTIVE' }, undefined],
  ['parada que falhou não tem Live Reload a dizer', 'ios', { state: 'STOP_FAILED', sourceMode: 'local', live: 'ACTIVE', liveIssue: 'DEVICE_ROUTE_EXPIRED' }, undefined],
];

for (const [name, platform, session, expected] of cases) {
  test(`${platform}: ${name}`, () => assert.deepEqual(liveReloadOf(session), expected));
}

test('todo motivo do Live Reload tem uma frase de produto no catálogo', () => {
  for (const [, , session] of cases) {
    const code = liveReloadOf(session)?.code;
    if (code) assert.ok(errorMessages[code], code);
  }
});
