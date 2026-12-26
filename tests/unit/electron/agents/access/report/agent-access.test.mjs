import test from 'node:test';
import assert from 'node:assert/strict';
import { accessUrls, androidGroups, androidIdentity, createAgentAccess, createIphoneReader, iphoneGroups, macItems, mirroringGap, readIphones, windowsName } from '../../../../../../electron/agents/access/report/agent-access.mjs';

const fakeExec = outputs => async (file, args) => { const key = `${file} ${args.join(' ')}`; const found = Object.entries(outputs).find(([prefix]) => key.startsWith(prefix)); return found ? found[1] : null; };

const phone = (overrides = {}) => ({ identifier: 'CORE-1', hardwareProperties: { reality: 'physical', platform: 'iOS', udid: 'UDID-1' },
  deviceProperties: { name: 'iPhone Teste', osVersionNumber: '27.2', developerModeStatus: 'enabled', ...overrides }, connectionProperties: { transportType: 'localNetwork', tunnelState: 'connected' } });
const devicectl = (...devices) => JSON.stringify({ result: { devices } });
const itemsOf = async access => Object.fromEntries((await access.status()).groups.flatMap(group => group.items.map(item => [`${group.id}/${item.id}`, item])));

test('Liberar ferramentas de desenvolvedor usa a janela de senha do próprio macOS; cancelar não marca como liberado', async () => {
  const calls = [];
  const access = createAgentAccess({ platform: 'darwin', exec: async (file, args) => { calls.push([file, ...args]); return null; } });
  assert.deepEqual(await access.grant('developer-tools'), { granted: false });
  assert.match(calls[0].join(' '), /^\/usr\/bin\/osascript -e do shell script "\/usr\/sbin\/DevToolsSecurity -enable" with administrator privileges$/);
});

test('o passo extra de Xiaomi, Redmi e POCO só aparece nesses aparelhos', () => {
  const steps = manufacturer => androidGroups([{ serial: 'A1', state: 'unauthorized', manufacturer }])[0].items[0].steps;
  for (const maker of ['Xiaomi', 'Redmi', 'POCO']) assert.match(steps(maker).join(' '), /Xiaomi, Redmi e POCO/, maker);
  assert.equal(steps('samsung').length, 1);
  assert.equal(steps(null).length, 1);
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
  assert.deepEqual((await access.status()).groups.filter(group => group.id !== 'computer').map(group => [group.id, group.items.length]), [['iphone:U1', 3], ['android:A1', 1]]);
});

test('o Android é nomeado pelo modelo e o iPhone pelo nome; aparelho que não responde não gera grupo', () => {
  assert.deepEqual(androidIdentity('m=samsung\nn=SM-A546\n'), { manufacturer: 'samsung', model: 'SM-A546' });
  assert.deepEqual(androidIdentity('n=Pixel 8\nm=Google\n'), { manufacturer: 'Google', model: 'Pixel 8' }, 'a ordem das linhas não importa');
  assert.deepEqual(androidIdentity('m=\nn=Pixel 8'), { manufacturer: null, model: 'Pixel 8' });
  assert.equal(androidIdentity('\n'), null, 'sem nada legível o aparelho segue sem nome e é perguntado de novo');
  assert.equal(androidIdentity(null), null);
  assert.equal(androidGroups([{ serial: '192.168.0.9:5555', state: 'device', model: 'Pixel 8' }])[0].name, 'Pixel 8 · Android');
  assert.equal(iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'enabled', connected: true }])[0].name, 'iPhone A · iPhone');
  assert.deepEqual(androidGroups([{ serial: 'O1', state: 'offline' }, { serial: 'O2', state: 'connecting' }, { serial: 'emulator-5554', state: 'device' }].filter(item => !item.serial.startsWith('emulator'))), []);
  assert.deepEqual(iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'disabled', connected: false }], { U1: { automation: 'missing', at: 1 } }), [], 'iPhone sem conexão aberta não gera grupo nem item');
});
test('iPhone no cabo com o túnel ocioso conta como conectado e a vigia o entrega como grupo pronto', async () => {
  const idle = phone({ developerModeStatus: 'enabled' });
  idle.connectionProperties = { transportType: 'wired', tunnelState: 'disconnected' };
  assert.equal(readIphones(devicectl(idle))[0].connected, true);
  const none = phone(); none.connectionProperties = { tunnelState: 'disconnected' };
  assert.equal(readIphones(devicectl(none))[0].connected, false);
  const unreachable = phone(); unreachable.connectionProperties = { transportType: 'wired', tunnelState: 'unavailable' };
  assert.equal(readIphones(devicectl(unreachable))[0].connected, false);
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/xcrun devicectl list': devicectl(idle) }) });
  const items = await itemsOf(access);
  assert.deepEqual(Object.keys(items).map(key => items[key].state), ['ok', 'ok', 'unknown'], 'a automação só o iPhone diz ao abrir o controle');
  assert.ok((await access.status()).groups.some(group => group.id === 'iphone:UDID-1'));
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
  assert.equal(iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'unknown', connected: true }])[0].items.find(item => item.id === 'iphone-developer-mode').state, 'unknown', 'o que o iPhone não disse não é afirmado');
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
  assert.ok((await access.status()).groups.some(group => group.id === 'iphone:U1' && group.items.length === 3));
  assert.ok(!calls.some(call => call.includes('xcrun')), calls.join('\n'));
});

test('liberar ferramentas de desenvolvedor com sucesso limpa o cache do computador: a próxima leitura já não lista o item', async () => {
  let enabled = false;
  const exec = async file => {
    if (file === '/usr/sbin/DevToolsSecurity') return enabled ? 'Developer mode is currently enabled.' : 'Developer mode is currently disabled.';
    if (file === '/usr/bin/osascript') { enabled = true; return ''; }
    if (file === '/usr/bin/xcode-select') return '/Applications/Xcode.app/Contents/Developer';
    return file.includes('sw_vers') ? '26.1' : null;
  };
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec });
  assert.deepEqual((await access.status()).groups[0].items.map(item => [item.id, item.state]), [['developer-tools', 'missing']]);
  assert.deepEqual(await access.grant('developer-tools'), { granted: true });
  assert.deepEqual((await access.status()).groups[0].items.map(item => [item.id, item.state]), [['developer-tools', 'ok']]);
});
test('Abrir ajuste abre a tela de Gravação de Tela do macOS pelo endereço conhecido', async () => {
  const opened = [];
  const access = createAgentAccess({ platform: 'darwin', exec: fakeExec({}), openSettings: url => { opened.push(url); } });
  await access.grant('screen-recording');
  assert.deepEqual(opened, ['x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture']);
});

test('sem equipe e com iPhone físico, a Gravação de Tela entra; a equipe é lida uma vez por janela de cache e a Gravação a cada status', async () => {
  const json = JSON.stringify({ result: { devices: [{ identifier: 'C1', hardwareProperties: { reality: 'physical', platform: 'iOS', udid: 'U1' }, deviceProperties: { name: 'iPhone A' }, connectionProperties: { transportType: 'wired', pairingState: 'unpaired' } }] } });
  assert.equal(readIphones(json)[0].paired, false);
  let reads = 0; let clock = 0; let recording = false;
  const access = createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/xcrun devicectl': json }), signingTeam: async () => { reads += 1; return false; }, screenRecording: () => recording, now: () => clock });
  const screen = async () => (await access.status()).groups[0].items.find(item => item.id === 'screen-recording')?.state;
  assert.equal(await screen(), 'missing');
  recording = true;
  assert.equal(await screen(), 'ok', 'liberar vira Liberado sem esperar o cache');
  assert.equal(reads, 1);
  clock = 61_000; await screen();
  assert.equal(reads, 2);
});


const xcodeExec = (extra = {}) => fakeExec({ '/usr/bin/sw_vers': '26.1', '/usr/bin/xcode-select': '/Applications/Xcode.app/Contents/Developer', '/usr/sbin/DevToolsSecurity -status': 'Developer mode is currently enabled.', ...extra });

test('sem aparelho conectado e com o Mac pronto, o status traz só o grupo do Mac, com o item liberado; nada de grupo vazio por aparelho', async () => {
  const { groups } = await createAgentAccess({ platform: 'darwin', adb: async () => '/sdk/adb', signingTeam: async () => true, screenRecording: () => true, exec: xcodeExec({ '/sdk/adb devices': 'List of devices attached\n', '/usr/bin/xcrun devicectl': devicectl() }) }).status();
  assert.deepEqual(groups.map(group => [group.id, group.items.map(item => item.state)]), [['computer', ['ok']]]);
});

test('Ferramentas de desenvolvedor: só aparecem com Xcode instalado e leitura provada; desligadas viram item com Liberar, ligadas ficam Liberado', async () => {
  const off = { '/usr/sbin/DevToolsSecurity -status': 'Developer mode is currently disabled.' };
  const missing = await createAgentAccess({ platform: 'darwin', adb: async () => null, exec: xcodeExec(off) }).status();
  assert.deepEqual(missing.groups[0].items.map(item => [item.id, item.state, item.action]), [['developer-tools', 'missing', 'Liberar']]);
  const noXcode = await createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/xcode-select': '/Library/Developer/CommandLineTools', ...off }) }).status();
  assert.deepEqual(noXcode.groups[0].items, [], 'sem Xcode o Mac não pede senha por isso');
  const unread = await createAgentAccess({ platform: 'darwin', adb: async () => null, exec: fakeExec({ '/usr/bin/xcode-select': '/Applications/Xcode.app/Contents/Developer' }) }).status();
  assert.deepEqual(unread.groups[0].items, [], 'leitura vazia não vira bloqueio');
});

test('no Windows e no Linux: sem grupo do computador nem de iPhone; só o Android conectado, que vem do adb', async () => {
  for (const platform of ['win32', 'linux']) {
    const { groups } = await createAgentAccess({ platform, adb: async () => '/sdk/adb', exec: fakeExec({ '/sdk/adb devices': 'List of devices attached\nA1\tno permissions (user in plugdev group)\nB2\tdevice' }) }).status();
    assert.deepEqual(groups.map(group => group.name), ['A1 · Android', 'B2 · Android'], platform);
    assert.equal(groups[0].items[0].state, 'missing');
    assert.ok(Object.values(accessUrls).includes(groups[0].items[0].url));
    assert.deepEqual(groups[1].items.map(item => item.state), ['ok'], 'conectado e pronto: item liberado');
  }
  assert.deepEqual((await createAgentAccess({ platform: 'linux', adb: async () => null, exec: fakeExec({}) }).status()).groups, []);
  await assert.rejects(createAgentAccess({ platform: 'linux' }).grant('developer-tools'), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(createAgentAccess({ platform: 'win32' }).grant('screen-recording'), { code: 'ARGUMENT_INVALID' });
});

test('cada aparelho conectado é um grupo com o nome dele; autorizar e Xiaomi têm o passo certo; offline não gera grupo; pronto não tem item', async () => {
  const access = createAgentAccess({ platform: 'darwin', adb: async () => '/sdk/adb', exec: xcodeExec({
    '/sdk/adb devices': 'List of devices attached\nR58M123\tunauthorized\nXM0001\tdevice\nOFF01\toffline\nemulator-5554\tdevice',
    '/sdk/adb -s XM0001': 'm=Xiaomi\nn=Redmi Note 12', '/usr/bin/xcrun devicectl': devicectl(phone({ developerModeStatus: 'disabled' })) }) });
  const { groups } = await access.status();
  assert.deepEqual(groups.map(group => group.name).slice(1), ['iPhone Teste · iPhone', 'R58M123 · Android', 'Redmi Note 12 · Android']);
  const items = await itemsOf(access);
  assert.equal(items['android:R58M123/android-debugging'].state, 'missing');
  assert.match(items['android:R58M123/android-debugging'].steps[0], /toque em Permitir/);
  assert.equal(items['android:R58M123/android-debugging'].steps.length, 1);
  assert.equal(items['android:XM0001/android-debugging'].state, 'ok');
  assert.equal(items['iphone:UDID-1/iphone-developer-mode'].state, 'missing');
  assert.equal(items['iphone:UDID-1/iphone-developer-mode'].title, 'Modo Desenvolvedor');
});

test('todo iPhone lista Confiar, Modo Desenvolvedor e Automação de Interface; falta só quando o iPhone disse, e o que ele não disse é não conferido', () => {
  const base = { name: 'iPhone', connected: true };
  const groups = iphoneGroups([{ ...base, id: 'C1', udid: 'U1', developerMode: 'enabled' }, { ...base, id: 'C2', udid: 'U2', developerMode: 'disabled' }, { ...base, id: 'C3', udid: 'U3', developerMode: 'unknown' }, { ...base, id: 'C4', udid: 'U4', developerMode: 'enabled' }],
    { U1: { automation: 'ok', at: 1 }, U4: { automation: 'missing', at: Date.UTC(2026, 11, 3, 15, 4) } });
  const states = group => group.items.map(item => item.state);
  assert.deepEqual(groups[0].items.map(item => item.id), ['iphone-trust', 'iphone-developer-mode', 'iphone-ui-automation']);
  assert.deepEqual(groups.map(states), [['ok', 'ok', 'ok'], ['ok', 'missing', 'unknown'], ['ok', 'unknown', 'unknown'], ['ok', 'ok', 'missing']]);
  assert.match(groups[3].items[2].steps[0], /Desenvolvedor › Ativar Automação de Interface/);
  assert.match(groups[1].items[1].steps[0], /Modo Desenvolvedor/);
  assert.ok(groups.every(group => group.items.every(item => item.where === 'No iPhone')));
});

test('iPhone sem confiança: só a confiança falta e o resto fica não conferido; o que é do Mac nunca fica sob o iPhone', () => {
  const groups = iphoneGroups([{ id: 'C1', udid: 'U1', name: 'iPhone A', developerMode: 'disabled', connected: true, paired: false }], { U1: { automation: 'missing', at: 1 } });
  assert.deepEqual(groups[0].items.map(item => [item.id, item.state]), [['iphone-trust', 'missing'], ['iphone-developer-mode', 'unknown'], ['iphone-ui-automation', 'unknown']]);
  assert.match(groups[0].items[0].steps[0], /toque em Confiar/);
});

test('itens do Mac: Gravação de Tela só quando o Espelhamento é o caminho (iPhone físico, sem equipe), liberada ou faltando; a equipe nunca é item', () => {
  const ids = items => items.map(item => item.id);
  const none = macItems({ tools: 'Developer mode is currently disabled.', xcode: true, signingTeam: false, screenRecording: false });
  assert.deepEqual(ids(none), ['developer-tools', 'screen-recording']);
  assert.equal(none[1].title, 'Gravação de Tela');
  assert.equal(none[1].purpose, 'Sem equipe de assinatura, o Runner vê e toca no iPhone pelo Espelhamento do iPhone, que precisa desta permissão.');
  assert.equal(none[1].action, 'Abrir ajuste');
  assert.match(none[1].steps[0], /Gravação do Áudio do Sistema e da Tela.*remova-o da lista.*adicione de novo/);
  assert.match(macItems({ tools: '', xcode: false, signingTeam: false, screenRecording: false, mirroringGap: 'falta X' })[0].steps[1], /falta X/);
  assert.deepEqual(ids(macItems({ tools: 'enabled', xcode: true, signingTeam: true, screenRecording: false })), ['developer-tools'], 'com equipe o Espelhamento não é o caminho');
  assert.deepEqual(macItems({ tools: 'enabled', xcode: true, signingTeam: false, screenRecording: true }).map(item => [item.id, item.state, item.action]), [['developer-tools', 'ok', undefined], ['screen-recording', 'ok', undefined]], 'permissão dada: Liberado, sem ação');
  assert.deepEqual(ids(macItems({ tools: 'enabled', xcode: true, signingTeam: false, screenRecording: false, physicalIphone: false })), ['developer-tools'], 'sem iPhone físico a Gravação não aparece');
  assert.deepEqual(ids(macItems({ tools: 'enabled', xcode: true, signingTeam: undefined, screenRecording: undefined })), ['developer-tools'], 'leitura vazia não vira bloqueio');
  assert.equal(none.some(item => /equipe/i.test(item.title)), false);
  assert.match(mirroringGap('macOS 14.7', true), /macOS 15 ou mais novo; este Mac está no macOS 14/);
  assert.match(mirroringGap('macOS 26.1', false), /iPhone Mirroring não está/);
  assert.equal(mirroringGap('macOS 26.1', true), null);
});
