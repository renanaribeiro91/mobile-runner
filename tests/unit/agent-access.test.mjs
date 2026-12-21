import test from 'node:test';
import assert from 'node:assert/strict';
import { accessUrls, androidIdentity, androidItems, createAgentAccess, createIphoneReader, iphoneItems, readIphones, windowsName } from '../../electron/agent-access.mjs';

const fakeExec = outputs => async (file, args) => { const key = `${file} ${args.join(' ')}`; const found = Object.entries(outputs).find(([prefix]) => key.startsWith(prefix)); return found ? found[1] : null; };

test('no Mac: o computador aparece com o nome do sistema, ferramentas de desenvolvedor com o estado real, e o iPhone antes do Android', async () => {
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/sw_vers': '26.1', '/usr/sbin/DevToolsSecurity -status': 'Developer mode is currently enabled.' }) });
  const { groups } = await access.status();
  assert.deepEqual(groups.map(group => group.name), ['Neste computador · macOS 26.1', 'No iPhone', 'No Android']);
  assert.deepEqual(groups[0].items.map(item => [item.id, item.state]), [['developer-tools', 'ok']]);
  const off = await createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/sbin/DevToolsSecurity -status': 'Developer mode is currently disabled.' }) }).status();
  assert.equal(off.groups[0].items[0].state, 'missing');
});

test('Liberar ferramentas de desenvolvedor usa a janela de senha do próprio macOS; cancelar não marca como liberado', async () => {
  const calls = [];
  const access = createAgentAccess({ platform: 'darwin', exec: async (file, args) => { calls.push([file, ...args]); return null; } });
  assert.deepEqual(await access.grant('developer-tools'), { granted: false });
  assert.match(calls[0].join(' '), /^\/usr\/bin\/osascript -e do shell script "\/usr\/sbin\/DevToolsSecurity -enable" with administrator privileges$/);
});

test('no Windows e no Linux: sem itens de Mac nem de iPhone; o Android pede o driver ou a permissão de USB do sistema', async () => {
  const windows = (await createAgentAccess({ platform: 'win32', adb: async () => null, exec: fakeExec({}) }).status()).groups;
  assert.deepEqual(windows.map(group => group.id), ['computer', 'android']);
  assert.deepEqual(windows[0].items.map(item => item.id), ['android-driver']);
  const linux = (await createAgentAccess({ platform: 'linux', adb: async () => null, exec: fakeExec({}) }).status()).groups;
  assert.deepEqual(linux[0].items.map(item => item.id), ['android-usb']);
  await assert.rejects(createAgentAccess({ platform: 'linux' }).grant('developer-tools'), { code: 'ARGUMENT_INVALID' });
});

const phone = (overrides = {}) => ({ identifier: 'CORE-1', hardwareProperties: { reality: 'physical', platform: 'iOS', udid: 'UDID-1' },
  deviceProperties: { name: 'iPhone Teste', osVersionNumber: '27.2', developerModeStatus: 'enabled', ...overrides }, connectionProperties: { transportType: 'localNetwork', tunnelState: 'connected' } });
const devicectl = (...devices) => JSON.stringify({ result: { devices } });
const itemsOf = async access => Object.fromEntries((await access.status()).groups.flatMap(group => group.items).map(item => [item.id, item]));

test('cada aparelho conectado diz o estado dele pelo nome; autorizar, offline e Xiaomi têm o passo certo', async () => {
  const access = createAgentAccess({ platform: 'darwin', adb: async () => '/sdk/adb', exec: fakeExec({
    '/sdk/adb devices': 'List of devices attached\nR58M123\tunauthorized\nXM0001\tdevice\nOFF01\toffline\nemulator-5554\tdevice',
    '/sdk/adb -s XM0001': 'm=Xiaomi\nn=Redmi Note 12', '/usr/bin/xcrun devicectl': devicectl(phone({ developerModeStatus: 'disabled' })) }) });
  const items = await itemsOf(access);
  assert.equal(items['android-debugging:R58M123'].state, 'missing');
  assert.match(items['android-debugging:R58M123'].steps[0], /toque em Permitir/);
  assert.equal(items['android-debugging:R58M123'].steps.length, 1);
  assert.equal(items['android-debugging:XM0001'].state, 'ok');
  assert.match(items['android-debugging:XM0001'].title, /^Redmi Note 12: /);
  assert.equal(items['android-debugging:OFF01'].state, undefined);
  assert.equal(items['android-debugging:OFF01'].label, 'Sem conexão');
  assert.match(items['android-debugging:OFF01'].detail, /offline/);
  assert.equal(items['android-debugging:emulator-5554'], undefined);
  assert.equal(items['iphone-developer-mode:UDID-1'].state, 'missing');
  assert.match(items['iphone-developer-mode:UDID-1'].title, /^iPhone Teste: /);
});

test('o passo extra de Xiaomi, Redmi e POCO só aparece nesses aparelhos', () => {
  const steps = manufacturer => androidItems([{ serial: 'A1', state: 'unauthorized', manufacturer }])[0].steps;
  for (const maker of ['Xiaomi', 'Redmi', 'POCO']) assert.match(steps(maker).join(' '), /Xiaomi, Redmi e POCO/, maker);
  assert.equal(steps('samsung').length, 1);
  assert.equal(steps(null).length, 1);
});

test('sem aparelho, o item diz o que conectar em vez de Liberado ou Conferir sem contexto', async () => {
  const access = createAgentAccess({ platform: 'darwin', adb: async () => '/sdk/adb', exec: fakeExec({ '/sdk/adb devices': 'List of devices attached\n', '/usr/bin/xcrun devicectl': devicectl() }) });
  const items = await itemsOf(access);
  for (const id of ['android-debugging', 'iphone-developer-mode', 'iphone-ui-automation']) { assert.equal(items[id].state, undefined, id); assert.equal(items[id].label, 'Sem aparelho', id); }
  assert.match(items['android-debugging'].detail, /Sem um Android conectado.*Conecte um/);
});

test('Automação de Interface vem da evidência por aparelho: o controle abriu é ligada; o aparelho pediu é falta; sem evidência é conferir no iPhone', () => {
  const phones = [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: true }, { id: 'C2', udid: 'U2', name: 'iPhone B', developerMode: 'enabled', connected: true }, { id: 'C3', udid: 'U3', name: 'iPhone C', developerMode: 'enabled', connected: true }];
  const by = Object.fromEntries(iphoneItems(phones, { U1: { automation: 'ok', at: Date.UTC(2026, 11, 3, 15, 4) }, U2: { automation: 'missing', at: 1 } }).map(item => [item.id, item]));
  assert.equal(by['iphone-ui-automation:U1'].state, 'ok');
  assert.match(by['iphone-ui-automation:U1'].detail, /Ligada em iPhone A: o controle da tela abriu lá às/);
  assert.equal(by['iphone-ui-automation:U2'].state, 'missing');
  assert.match(by['iphone-ui-automation:U2'].steps[0], /Ativar Automação de Interface/);
  assert.equal(by['iphone-ui-automation:U3'].state, undefined);
  assert.equal(by['iphone-ui-automation:U3'].label, 'Conferir no iPhone');
  assert.equal(by['iphone-developer-mode:U3'].state, 'ok');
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
  assert.equal((await itemsOf(access))['android-debugging:A1'].state, 'ok');
});

test('o Android é nomeado pelo modelo e o iPhone pelo nome, e o que ainda não responde tem o mesmo rótulo nos dois', () => {
  assert.deepEqual(androidIdentity('m=samsung\nn=SM-A546\n'), { manufacturer: 'samsung', model: 'SM-A546' });
  assert.deepEqual(androidIdentity('n=Pixel 8\nm=Google\n'), { manufacturer: 'Google', model: 'Pixel 8' }, 'a ordem das linhas não importa');
  assert.deepEqual(androidIdentity('m=\nn=Pixel 8'), { manufacturer: null, model: 'Pixel 8' });
  assert.equal(androidIdentity('\n'), null, 'sem nada legível o aparelho segue sem nome e é perguntado de novo');
  assert.equal(androidIdentity(null), null);
  const offline = androidItems([{ serial: '192.168.0.9:5555', state: 'offline', model: 'Pixel 8' }])[0];
  const away = iphoneItems([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: false }])[0];
  assert.equal(offline.label, away.label);
  assert.match(offline.title, /^Pixel 8: /);
  assert.match(offline.detail, /^Pixel 8 /);
  assert.match(away.detail, /Wi-Fi/);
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
  assert.equal(items['iphone-developer-mode:UDID-1'].state, 'ok');
  assert.equal(items['iphone-ui-automation:UDID-1'].label, 'Conferir no iPhone');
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
  const labelled = iphoneItems([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'unknown', connected: true }])[0];
  assert.equal(labelled.state, undefined);
  assert.equal(labelled.label, 'Conferir no iPhone');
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
  assert.equal(items['iphone-developer-mode:U1'].state, 'ok');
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

test('iPhone sem conexão aberta não afirma o que o aparelho disse da última vez: pede para conectar', () => {
  const by = Object.fromEntries(iphoneItems([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: false }]).map(item => [item.id, item]));
  assert.equal(by['iphone-developer-mode:U1'].state, undefined);
  assert.equal(by['iphone-developer-mode:U1'].label, 'Sem conexão');
  assert.equal(by['iphone-ui-automation:U1'].label, 'Sem conexão');
});

test('todo link que o Windows e o Linux oferecem está nos endereços que a janela abre', async () => {
  for (const platform of ['win32', 'linux']) {
    const [computer] = (await createAgentAccess({ platform, adb: async () => null, exec: fakeExec({}) }).status()).groups;
    for (const item of computer.items) assert.ok(Object.values(accessUrls).includes(item.url), item.id);
  }
});

test('iPhone: confiança, equipe de assinatura e Gravação de Tela entram só quando o Mac informa; sem confiança o aparelho não mostra o resto', () => {
  const phones = [{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: true, paired: true }, { id: 'C2', udid: 'U2', name: 'iPhone B', developerMode: 'enabled', connected: true, paired: false }];
  const by = Object.fromEntries(iphoneItems(phones, {}, { signingTeam: false, screenRecording: true }).map(item => [item.id, item]));
  assert.equal(by['iphone-trust:U2'].state, 'missing');
  assert.match(by['iphone-trust:U2'].steps[0], /toque em Confiar/);
  assert.equal(by['iphone-developer-mode:U2'], undefined);
  assert.equal(by['iphone-signing-team'].state, 'missing');
  assert.match(by['iphone-signing-team'].steps[0], /Xcode › Ajustes › Contas/);
  assert.equal(by['iphone-screen-recording'].state, 'ok');
  assert.equal(Object.keys(Object.fromEntries(iphoneItems(phones).map(item => [item.id, 1]))).some(id => /signing|screen/.test(id)), false);
  assert.match(by['iphone-developer-mode:U1'].title, /Modo Desenvolvedor/);
});

test('o iPhone com pareamento recusado vem como não confiado; a equipe de assinatura é lida uma vez por janela de cache', async () => {
  const json = JSON.stringify({ result: { devices: [{ identifier: 'C1', hardwareProperties: { reality: 'physical', platform: 'iOS', udid: 'U1' }, deviceProperties: { name: 'iPhone A' }, connectionProperties: { transportType: 'wired', pairingState: 'unpaired' } }] } });
  assert.equal(readIphones(json)[0].paired, false);
  let reads = 0; let clock = 0;
  const connected = JSON.stringify({ result: { devices: [{ identifier: 'C1', hardwareProperties: { reality: 'physical', platform: 'iOS', udid: 'U1' }, deviceProperties: { name: 'iPhone A', developerModeStatus: 'enabled' }, connectionProperties: { transportType: 'wired', pairingState: 'paired' } }] } });
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/xcrun devicectl': connected }), signingTeam: async () => { reads += 1; return true; }, screenRecording: () => false, now: () => clock });
  const iphone = async () => (await access.status()).groups.find(group => group.id === 'iphone').items.map(item => item.id);
  assert.ok((await iphone()).includes('iphone-signing-team'));
  assert.ok((await iphone()).includes('iphone-screen-recording'));
  assert.equal(reads, 1);
  clock = 61_000; await iphone();
  assert.equal(reads, 2);
});
