import test from 'node:test';
import assert from 'node:assert/strict';
import { accessUrls, androidGroups, androidIdentity, createAgentAccess, createIphoneReader, iphoneGroups, macItems, mirroringGap, readIphones, windowsName } from '../../electron/agent-access.mjs';

const fakeExec = outputs => async (file, args) => { const key = `${file} ${args.join(' ')}`; const found = Object.entries(outputs).find(([prefix]) => key.startsWith(prefix)); return found ? found[1] : null; };

test('no Mac: "Neste Mac" traz o que é do Mac (ferramentas, equipe Apple, Gravação de Tela), o iPhone e o Android vêm depois, só com estado real', async () => {
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, signingTeam: async () => true, screenRecording: () => true, exec: fakeExec({ '/usr/bin/sw_vers': '26.1', '/usr/sbin/DevToolsSecurity -status': 'Developer mode is currently enabled.' }) });
  const { groups } = await access.status();
  assert.deepEqual(groups.map(group => group.name), ['Neste Mac · macOS 26.1', 'iPhone', 'Android']);
  assert.deepEqual(groups[0].items.map(item => [item.id, item.state]), [['developer-tools', 'ok']], 'sem iPhone físico, equipe Apple e Gravação de Tela não aparecem');
  assert.ok(groups[1].empty && groups[1].items.length === 0 && groups[2].empty, 'sem aparelho é estado vazio, não item de falha');
  const off = await createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/sbin/DevToolsSecurity -status': 'Developer mode is currently disabled.' }) }).status();
  assert.equal(off.groups[0].items[0].state, 'missing');
  
});

test('Liberar ferramentas de desenvolvedor usa a janela de senha do próprio macOS; cancelar não marca como liberado', async () => {
  const calls = [];
  const access = createAgentAccess({ platform: 'darwin', exec: async (file, args) => { calls.push([file, ...args]); return null; } });
  assert.deepEqual(await access.grant('developer-tools'), { granted: false });
  assert.match(calls[0].join(' '), /^\/usr\/bin\/osascript -e do shell script "\/usr\/sbin\/DevToolsSecurity -enable" with administrator privileges$/);
});

test('no Windows e no Linux: sem grupo do computador nem de iPhone; só o Android, que vem do adb', async () => {
  for (const platform of ['win32', 'linux']) {
    const { groups } = await createAgentAccess({ platform, adb: async () => '/sdk/adb', exec: fakeExec({ '/sdk/adb devices': 'List of devices attached\nA1\tno permissions (user in plugdev group)\nB2\tdevice' }) }).status();
    assert.deepEqual(groups.map(group => group.name), ['A1 · Android', 'B2 · Android'], platform);
    assert.equal(groups[0].items[0].state, 'missing');
    assert.ok(Object.values(accessUrls).includes(groups[0].items[0].url));
  }
  assert.deepEqual((await createAgentAccess({ platform: 'linux', adb: async () => null, exec: fakeExec({}) }).status()).groups.map(group => group.id), ['android']);
  await assert.rejects(createAgentAccess({ platform: 'linux' }).grant('developer-tools'), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(createAgentAccess({ platform: 'win32' }).grant('screen-recording'), { code: 'ARGUMENT_INVALID' });
});

const phone = (overrides = {}) => ({ identifier: 'CORE-1', hardwareProperties: { reality: 'physical', platform: 'iOS', udid: 'UDID-1' },
  deviceProperties: { name: 'iPhone Teste', osVersionNumber: '27.2', developerModeStatus: 'enabled', ...overrides }, connectionProperties: { transportType: 'localNetwork', tunnelState: 'connected' } });
const devicectl = (...devices) => JSON.stringify({ result: { devices } });
const itemsOf = async access => Object.fromEntries((await access.status()).groups.flatMap(group => group.items.map(item => [`${group.id}/${item.id}`, item])));

test('cada aparelho conectado é um grupo com o nome dele; autorizar, offline e Xiaomi têm o passo certo e o título não repete o nome', async () => {
  const access = createAgentAccess({ platform: 'darwin', adb: async () => '/sdk/adb', exec: fakeExec({
    '/sdk/adb devices': 'List of devices attached\nR58M123\tunauthorized\nXM0001\tdevice\nOFF01\toffline\nemulator-5554\tdevice',
    '/sdk/adb -s XM0001': 'm=Xiaomi\nn=Redmi Note 12', '/usr/bin/xcrun devicectl': devicectl(phone({ developerModeStatus: 'disabled' })) }) });
  const { groups } = await access.status();
  assert.deepEqual(groups.map(group => group.name).slice(1), ['iPhone Teste · iPhone', 'R58M123 · Android', 'Redmi Note 12 · Android', 'OFF01 · Android']);
  const items = await itemsOf(access);
  const pick = serial => items[`android:${serial}/android-debugging`];
  assert.equal(pick('R58M123').state, 'missing');
  assert.match(pick('R58M123').steps[0], /toque em Permitir/);
  assert.equal(pick('R58M123').steps.length, 1);
  assert.equal(pick('XM0001').state, 'ok');
  assert.equal(pick('XM0001').title, 'Depuração USB');
  assert.equal(pick('OFF01').state, undefined);
  assert.equal(pick('OFF01').label, 'Não conectado');
  assert.match(pick('OFF01').detail, /não responde/);
  assert.equal(pick('emulator-5554'), undefined);
  assert.equal(items['iphone:UDID-1/iphone-developer-mode'].state, 'missing');
  assert.equal(items['iphone:UDID-1/iphone-developer-mode'].title, 'Modo Desenvolvedor');
});

test('o passo extra de Xiaomi, Redmi e POCO só aparece nesses aparelhos', () => {
  const steps = manufacturer => androidGroups([{ serial: 'A1', state: 'unauthorized', manufacturer }])[0].items[0].steps;
  for (const maker of ['Xiaomi', 'Redmi', 'POCO']) assert.match(steps(maker).join(' '), /Xiaomi, Redmi e POCO/, maker);
  assert.equal(steps('samsung').length, 1);
  assert.equal(steps(null).length, 1);
});

test('sem aparelho, iPhone e Android são estado vazio curto que diz o que conectar; nada de item de falha', async () => {
  const access = createAgentAccess({ platform: 'darwin', adb: async () => '/sdk/adb', exec: fakeExec({ '/sdk/adb devices': 'List of devices attached\n', '/usr/bin/xcrun devicectl': devicectl() }) });
  const [, iphone, android] = (await access.status()).groups;
  for (const group of [iphone, android]) assert.deepEqual(group.items, [], group.id);
  assert.match(iphone.empty.text, /Nenhum iPhone conectado.*Wi-Fi/);
  assert.match(android.empty.text, /Nenhum Android conectado/);
  assert.match(android.empty.steps.join(' '), /Depuração USB/);
});

test('Automação de Interface vem da evidência por aparelho: o controle abriu é ligada; o aparelho pediu é falta; sem evidência é conferir no aparelho', () => {
  const phones = [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: true }, { id: 'C2', udid: 'U2', name: 'iPhone B', developerMode: 'enabled', connected: true }, { id: 'C3', udid: 'U3', name: 'iPhone C', developerMode: 'enabled', connected: true }];
  const by = Object.fromEntries(iphoneGroups(phones, { U1: { automation: 'ok', at: Date.UTC(2026, 11, 3, 15, 4) }, U2: { automation: 'missing', at: 1 } }).map(group => [group.name.replace(' · iPhone', ''), Object.fromEntries(group.items.map(item => [item.id, item]))]));
  assert.equal(by['iPhone A']['iphone-ui-automation'].state, 'ok');
  assert.equal(by['iPhone B']['iphone-ui-automation'].state, 'missing');
  assert.match(by['iPhone B']['iphone-ui-automation'].steps[0], /Desenvolvedor › Ativar Automação de Interface/);
  assert.equal(by['iPhone C']['iphone-ui-automation'].state, undefined);
  assert.equal(by['iPhone C']['iphone-ui-automation'].label, 'Conferir no aparelho');
  assert.equal(by['iPhone C']['iphone-developer-mode'].state, 'ok');
});

test('o iPhone sai do devicectl só com o que o aparelho informa; iPhone de outra natureza e JSON inválido ficam de fora', () => {
  const simulator = { ...phone(), hardwareProperties: { reality: 'virtual', platform: 'iOS', udid: 'S' } };
  assert.deepEqual(readIphones(devicectl(phone(), simulator)), [{ id: 'CORE-1', udid: 'UDID-1', name: 'iPhone Teste', os: '27.2', developerMode: 'enabled', paired: true, connection: 'localNetwork', connected: true }]);
  assert.equal(readIphones('não é json'), null);
  assert.equal(readIphones(devicectl({ ...phone(), connectionProperties: { tunnelState: 'disconnected' } }))[0].connected, false);
});

test('com a vigia ligada o status usa o retrato dela e não abre processo para os aparelhos; o estado do computador fica em cache', async () => {
  const calls = [];
  const watch = { watching: () => true, snapshot: () => ({ android: [{ serial: 'A1', state: 'device', manufacturer: 'samsung' }], ios: [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: true }] }), subscribe: () => () => {}, refresh: async () => {} };
  const access = createAgentAccess({ platform: 'darwin', watch, adb: async () => { calls.push('adb'); return '/sdk/adb'; }, exec: async (file, args) => { calls.push(`${file} ${args[0]}`); return file.includes('sw_vers') ? '26.1' : 'enabled'; } });
  await access.status(); const first = calls.length; await access.status();
  assert.equal(calls.length, first);
  assert.ok(!calls.some(call => call === 'adb' || call.includes('xcrun')), calls.join('\n'));
  assert.equal((await itemsOf(access))['android:A1/android-debugging'].state, 'ok');
});

test('o Android é nomeado pelo modelo e o iPhone pelo nome, e o que ainda não responde tem o mesmo rótulo nos dois', () => {
  assert.deepEqual(androidIdentity('m=samsung\nn=SM-A546\n'), { manufacturer: 'samsung', model: 'SM-A546' });
  assert.deepEqual(androidIdentity('n=Pixel 8\nm=Google\n'), { manufacturer: 'Google', model: 'Pixel 8' }, 'a ordem das linhas não importa');
  assert.deepEqual(androidIdentity('m=\nn=Pixel 8'), { manufacturer: null, model: 'Pixel 8' });
  assert.equal(androidIdentity('\n'), null, 'sem nada legível o aparelho segue sem nome e é perguntado de novo');
  assert.equal(androidIdentity(null), null);
  const offline = androidGroups([{ serial: '192.168.0.9:5555', state: 'offline', model: 'Pixel 8' }])[0];
  const away = iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: false }])[0];
  assert.equal(offline.items[0].label, away.items[0].label);
  assert.equal(offline.name, 'Pixel 8 · Android');
  assert.equal(away.name, 'iPhone A · iPhone');
  assert.match(away.items[0].detail, /Wi-Fi/);
});

test('iPhone no cabo com o túnel ocioso conta como conectado e a vigia o entrega como item ok, não como Sem conexão', async () => {
  const idle = phone({ developerModeStatus: 'enabled' });
  idle.connectionProperties = { transportType: 'wired', tunnelState: 'disconnected' };
  assert.equal(readIphones(devicectl(idle))[0].connected, true);
  const none = phone(); none.connectionProperties = { tunnelState: 'disconnected' };
  assert.equal(readIphones(devicectl(none))[0].connected, false);
  const unreachable = phone(); unreachable.connectionProperties = { transportType: 'wired', tunnelState: 'unavailable' };
  assert.equal(readIphones(devicectl(unreachable))[0].connected, false);
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/xcrun devicectl list': devicectl(idle) }) });
  const items = await itemsOf(access);
  assert.equal(items['iphone:UDID-1/iphone-developer-mode'].state, 'ok');
  assert.equal(items['iphone:UDID-1/iphone-ui-automation'].label, 'Conferir no aparelho');
});

test('Modo de Desenvolvimento ausente: a lista sai na hora, a leitura de detalhes vai ao fundo (10 s) e o modo chega pelo aviso, guardado até a conexão mudar', async () => {
  const unstated = phone(); delete unstated.deviceProperties.developerModeStatus;
  const calls = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const exec = async (file, args, timeout) => {
    calls.push([args.slice(0, 3).join(' '), timeout]);
    if (args[1] === 'list') return devicectl(unstated);
    await gate;
    return JSON.stringify({ result: { deviceProperties: { developerModeStatus: 'enabled' } } });
  };
  let told = 0;
  const read = createIphoneReader(exec, { onChange: () => { told++; } });
  assert.equal((await read())[0].developerMode, 'unknown', 'não espera pelos detalhes');
  assert.equal((await read())[0].developerMode, 'unknown');
  assert.equal(calls.filter(([call]) => call.startsWith('devicectl device')).length, 1, 'uma leitura por aparelho de cada vez');
  assert.equal(calls.find(([call]) => call.startsWith('devicectl device'))[1], 10_000);
  release(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(told, 1);
  assert.equal((await read())[0].developerMode, 'enabled');
  assert.equal(calls.filter(([call]) => call.startsWith('devicectl device')).length, 1);
  unstated.connectionProperties.transportType = 'wired';
  await read(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.filter(([call]) => call.startsWith('devicectl device')).length, 2, 'outra conexão, outra leitura');
  unstated.connectionProperties = { tunnelState: 'disconnected' };
  assert.equal((await read())[0].developerMode, 'unknown');
  assert.equal(calls.filter(([call]) => call.startsWith('devicectl device')).length, 2);
});

test('leitura de detalhes que falha ou volta sem o modo não fica guardada: tenta de novo numa leitura seguinte, depois de uma espera que cresce', async () => {
  const unstated = phone(); delete unstated.deviceProperties.developerModeStatus;
  let clock = 0, answer = null, details = 0;
  const exec = async (file, args) => { if (args[1] === 'list') return devicectl(unstated); details++; return answer; };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const read = createIphoneReader(exec, { now: () => clock, retryMs: 1000 });
  await read(); await settle(); assert.equal(details, 1);
  await read(); await settle(); assert.equal(details, 1, 'ainda dentro da espera');
  clock = 1000; await read(); await settle(); assert.equal(details, 2);
  clock = 2500; await read(); await settle(); assert.equal(details, 2, 'a espera dobrou: 2 s');
  clock = 3000; answer = JSON.stringify({ result: { deviceProperties: {} } }); await read(); await settle(); assert.equal(details, 3);
  clock = 9000; answer = JSON.stringify({ result: { deviceProperties: { developerModeStatus: 'disabled' } } }); await read(); await settle();
  assert.equal(details, 4);
  assert.equal((await read())[0].developerMode, 'disabled');
  const labelled = iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'unknown', connected: true }])[0].items[0];
  assert.equal(labelled.state, undefined);
  assert.equal(labelled.label, 'Conferir no aparelho');
});

test('Windows 11 é reconhecido pelo build, não pelo nome do produto', () => {
  assert.equal(windowsName('10.0.22631'), 'Windows 11');
  assert.equal(windowsName('10.0.19045'), 'Windows 10');
});

test('com a vigia ligada e a primeira leitura ainda a caminho, o status espera por ela e não abre um devicectl próprio', async () => {
  const calls = [];
  let ios = null;
  const watch = { watching: () => true, snapshot: () => ({ android: [], ios }), subscribe: () => () => {}, refresh: async () => { calls.push('refresh'); ios = [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: true }]; } };
  const access = createAgentAccess({ platform: 'darwin', watch, exec: async (file, args) => { calls.push(`${file} ${args[0]}`); return null; } });
  const items = await itemsOf(access);
  assert.equal(items['iphone:U1/iphone-developer-mode'].state, 'ok');
  assert.ok(!calls.some(call => call.includes('xcrun')), calls.join('\n'));
});

test('liberar ferramentas de desenvolvedor com sucesso limpa o cache do computador: a próxima leitura já vê Liberado', async () => {
  let enabled = false;
  const exec = async file => {
    if (file === '/usr/sbin/DevToolsSecurity') return enabled ? 'Developer mode is currently enabled.' : 'Developer mode is currently disabled.';
    if (file === '/usr/bin/osascript') { enabled = true; return ''; }
    return file.includes('sw_vers') ? '26.1' : null;
  };
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec });
  assert.equal((await access.status()).groups[0].items[0].state, 'missing');
  assert.deepEqual(await access.grant('developer-tools'), { granted: true });
  assert.equal((await access.status()).groups[0].items[0].state, 'ok');
});

test('iPhone sem conexão aberta não afirma o que o aparelho disse da última vez: diz Não conectado', () => {
  const [group] = iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: false }]);
  assert.deepEqual(group.items.map(item => [item.state, item.label]), [[undefined, 'Não conectado'], [undefined, 'Não conectado']]);
});

test('iPhone sem confiança mostra só a confiança; o que é do Mac nunca fica sob o iPhone', () => {
  const groups = iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: true, paired: true }, { id: 'C2', udid: 'U2', name: 'iPhone B', developerMode: 'enabled', connected: true, paired: false }]);
  assert.deepEqual(groups[1].items.map(item => item.id), ['iphone-trust']);
  assert.match(groups[1].items[0].steps[0], /toque em Confiar/);
  assert.deepEqual(groups[0].items.map(item => item.id), ['iphone-developer-mode', 'iphone-ui-automation']);
});

test('itens do Mac: estado vem da leitura; leitura vazia é Não conferido; Gravação de Tela é opcional, sem tom de falha, e cita os requisitos do Espelhamento', () => {
  const by = items => Object.fromEntries(items.map(item => [item.id, item]));
  const bad = by(macItems({ tools: 'Developer mode is currently disabled.', signingTeam: false, screenRecording: false }));
  assert.equal(bad['developer-tools'].state, 'missing');
  assert.equal(bad['iphone-signing-team'].state, 'missing');
  assert.match(bad['iphone-signing-team'].steps[0], /Xcode › Ajustes › Contas/);
  assert.equal(bad['screen-recording'].state, undefined, 'opcional não é falha');
  assert.equal(bad['screen-recording'].optional, true);
  assert.equal(bad['screen-recording'].label, 'Não liberado');
  assert.match(bad['screen-recording'].steps[0], /Ajustes do Sistema › Privacidade e Segurança › Gravação do Áudio do Sistema e da Tela.*remova-o da lista.*adicione de novo/);
  assert.match(bad['screen-recording'].steps[0], /de uma versão anterior.*próximas atualizações mantêm o ajuste/);
  assert.equal(bad['screen-recording'].steps.length, 1, 'requisitos atendidos não viram frase');
  assert.equal(bad['screen-recording'].action, 'Abrir ajuste');
  assert.deepEqual(macItems({ tools: '', signingTeam: true, screenRecording: false, physicalIphone: false }).map(item => item.id), ['developer-tools']);
  assert.match(macItems({ tools: '', signingTeam: true, screenRecording: false, mirroringGap: 'falta X' })[2].steps[1], /falta X/);
  assert.match(mirroringGap('macOS 14.7', true), /macOS 15 ou mais novo; este Mac está no macOS 14/);
  assert.match(mirroringGap('macOS 26.1', false), /iPhone Mirroring não está/);
  assert.equal(mirroringGap('macOS 26.1', true), null);
  const unknown = by(macItems({ tools: null, signingTeam: undefined, screenRecording: undefined }));
  for (const id of Object.keys(unknown)) assert.equal(unknown[id].label, 'Não conferido', id);
  assert.ok(Object.values(unknown).every(item => item.state === undefined));
});

test('Abrir ajuste abre a tela de Gravação de Tela do macOS pelo endereço conhecido', async () => {
  const opened = [];
  const access = createAgentAccess({ platform: 'darwin', exec: fakeExec({}), openSettings: url => { opened.push(url); } });
  await access.grant('screen-recording');
  assert.deepEqual(opened, ['x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture']);
});

test('com iPhone físico, a equipe de assinatura e a Gravação de Tela entram; a equipe é lida uma vez por janela de cache e a Gravação a cada status', async () => {
  const json = JSON.stringify({ result: { devices: [{ identifier: 'C1', hardwareProperties: { reality: 'physical', platform: 'iOS', udid: 'U1' }, deviceProperties: { name: 'iPhone A' }, connectionProperties: { transportType: 'wired', pairingState: 'unpaired' } }] } });
  assert.equal(readIphones(json)[0].paired, false);
  let reads = 0; let clock = 0; let recording = false;
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/xcrun devicectl': json }), signingTeam: async () => { reads += 1; return true; }, screenRecording: () => recording, now: () => clock });
  const screen = async () => (await access.status()).groups[0].items.find(item => item.id === 'screen-recording').state;
  assert.equal(await screen(), undefined);
  recording = true;
  assert.equal(await screen(), 'ok', 'liberar aparece sem esperar o cache');
  assert.equal(reads, 1);
  clock = 61_000; await screen();
  assert.equal(reads, 2);
});
