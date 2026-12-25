import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMessage } from '../../../../src/mcp.mjs';

const WEB = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', MOB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', PAG = 'cccccccc-cccc-cccc-cccc-cccccccccccc', OLD = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const IPHONE = '11111111-1111-1111-1111-111111111111';
const PIXEL = 'avd:Pixel_8_API_35';
const CODE = '11111111-2222-3333-4444-555555555555';

const stages = { dev: {}, hml: {} };
const catalog = [
  { id: 'acme-web-loja', checkoutPath: '/w/acme-web-loja', manifest: { displayName: 'Loja Web', platforms: { web: {} }, stages } },
  { id: 'acme-mob-loja', checkoutPath: '/w/acme-mob-loja', manifest: { displayName: 'Loja Mobile', platforms: { android: {}, ios: {} }, stages } },
  { id: 'pagamentos', checkoutPath: '/w/pagamentos', manifest: { displayName: 'Pagamentos', platforms: { web: {} }, stages } },
];
const platformsOf = { 'acme-web-loja': { web: {} }, 'acme-mob-loja': { android: {}, ios: {} }, pagamentos: { web: {} } };
const devices = {
  android: [{ id: PIXEL, name: 'Pixel 8 (API 35)', state: 'BOOTABLE' }, { id: 'R58M123', name: 'Galaxy de Ana', state: 'ATTACHED', physical: true }],
  ios: [{ id: IPHONE, name: 'iPhone 15', state: 'BOOTABLE' }, { id: 'ios-physical:AAAA', name: 'iPhone de Ana', state: 'ATTACHED', physical: true }],
};
const live = (id, repositoryId, platform) => ({ id, repositoryId, platform, state: 'APP_READY', readiness: 'HTTP_READY', serverUrl: 'http://localhost:4200' });
const web = live(WEB, 'acme-web-loja', 'web'), mob = live(MOB, 'acme-mob-loja', 'android'), pag = live(PAG, 'pagamentos', 'web');
const old = { id: OLD, repositoryId: 'acme-mob-loja', platform: 'android', state: 'STOPPED' };

function runner(sessions) {
  const seen = [];
  const table = {
    'catalog.list': () => catalog, 'session.list': () => sessions, 'devices.list': ({ platform }) => devices[platform] ?? [], 'devices.boot': ({ device }) => ({ id: device, state: 'ATTACHED' }),
    'session.options': ({ repositoryId }) => ({ platforms: platformsOf[repositoryId], stages, variants: [], contract: { names: { environments: {}, variants: {} } } }),
    'session.plan': () => ({ status: 'READY', planDigest: 'd'.repeat(64), items: [] }), 'session.start': () => ({ id: MOB, state: 'STARTING' }),
    'git.branches': () => [], 'session.linkable': () => [], 'session.stop': () => ({ state: 'STOPPING' }), 'session.rerun': () => ({ started: { id: OLD } }),
    'logs.query': () => [], 'device.wait': () => ({ ok: true }), 'logs.summary': () => ({ total: 0, byChannel: {}, bySeverity: {}, byLevel: {}, navigations: { count: 0 }, consoleErrors: [], failedRequests: [] }), 'device.operate': () => ({ resumo: 'ok' }),
    'device.observe': () => ({ obs: 4, nodes: [{ ref: 'e12', role: 'button', name: 'Entrar' }, { ref: 'e13', role: 'textbox', name: 'Email' }] }), 'device.act': () => ({ resumo: 'ok', mudou: true, obs: 5 }),
    'inspector.storage': () => ({ items: [] }), 'inspector.sources': () => ({ ok: true }), 'inspector.store': () => ({ actions: [] }), 'inspector.dom': () => ({ nodes: [] }),
    'session.capture': () => ({ file: '/x.png', dataUrl: 'data:image/png;base64,AA==' }), 'session.record': () => ({ ok: true }), 'session.evidence': () => ({ folder: '/e' }),
    'install.run': () => ({ operation: { id: 'op1', state: 'running', phase: 'build' } }), 'secrets.status': () => ({ fields: [] }),
  };
  const call = async (channel, payload) => { seen.push([channel, payload]); if (!table[channel]) throw Object.assign(new Error(), { code: 'RUNNER_IO_FAILURE' }); return table[channel](payload); };
  return { call, seen };
}

const subset = (actual, expected) => expected !== null && typeof expected === 'object' ? actual !== null && typeof actual === 'object' && Object.entries(expected).every(([key, value]) => subset(actual[key], value)) : actual === expected;
const SIDE_EFFECTS = ['session.stop', 'session.start', 'session.rerun', 'device.act', 'device.operate', 'session.record', 'devices.boot', 'install.run', 'session.capture', 'session.evidence', 'inspector.sources'];

/** @type {{ say: string, sessions?: any[], tool?: string, channel?: string, has?: object, ask?: RegExp }[]} */
const PHRASES = [
  { say: 'sobe a loja web no navegador', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'acme-web-loja', platform: 'web' } },
  { say: 'roda a loja no android', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'acme-mob-loja', platform: 'android' } },
  { say: 'abre o app da loja no iphone fisico', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'acme-mob-loja', platform: 'ios', device: 'ios-physical:AAAA' } },
  { say: 'sobe o pagamentos em hml no navegador', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'pagamentos', stage: 'hml', platform: 'web' } },
  { say: 'roda a loja mobile no android na branch feature/x', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'acme-mob-loja', platform: 'android', ref: 'feature/x' } },
  { say: 'quero testar a sessão da loja no iphone simulador por favor', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'acme-mob-loja', platform: 'ios', device: IPHONE } },
  { say: 'roda a loja web com pagamentos ligado', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'acme-web-loja', links: [{ repositoryId: 'pagamentos' }] } },
  { say: 'sobe a loja', tool: 'session_run', ask: /mais de um projeto|plataforma/ },

  { say: 'para a sessão da loja', sessions: [web, pag], tool: 'session_stop', channel: 'session.stop', has: { sessionId: WEB } },
  { say: 'para a sessao da loja', sessions: [web, mob, pag], tool: 'session_stop', ask: /mais de uma sessão|combina com mais de uma/ },
  { say: 'para a sessão do android', sessions: [web, mob, pag], tool: 'session_stop', channel: 'session.stop', has: { sessionId: MOB } },
  { say: 'para a sessão do navegador', sessions: [web, mob, pag], tool: 'session_stop', ask: /mais de uma sessão|combina com mais de uma/ },
  { say: 'para o app', sessions: [mob], tool: 'session_stop', channel: 'session.stop', has: { sessionId: MOB } },
  { say: 'para a sessão', sessions: [web, mob], tool: 'session_stop', ask: /mais de uma sessão/ },
  { say: 'roda a sessão da loja de novo', sessions: [old], tool: 'session_rerun', channel: 'session.rerun', has: { sessionId: OLD } },

  { say: 'mostra os erros do app', sessions: [mob], tool: 'session_logs', channel: 'logs.query', has: { sessionId: MOB } },
  { say: 'a última requisição que falhou', sessions: [web], tool: 'session_logs', channel: 'logs.query', has: { sessionId: WEB, channels: ['http'], statusMin: 400 } },
  { say: 'mostra os avisos do console da loja web', sessions: [web, mob], tool: 'session_logs', channel: 'logs.query', has: { sessionId: WEB } },
  { say: 'mostra os logs da loja', sessions: [web, mob], tool: 'session_logs', ask: /mais de uma sessão|combina com mais de uma/ },
  { say: 'um resumo da sessão do pagamentos', sessions: [web, pag], tool: 'session_summary', channel: 'logs.summary', has: { sessionId: PAG } },
  { say: 'what errors did the app log', sessions: [mob], tool: 'session_logs', channel: 'logs.query', has: { sessionId: MOB } },

  { say: 'toca em Entrar', sessions: [mob], tool: 'device_act', channel: 'device.act', has: { sessionId: MOB, action: 'tap', target: 'Entrar' } },
  { say: 'digita ana@x.com no campo Email', sessions: [mob], tool: 'device_act', channel: 'device.act', has: { sessionId: MOB, action: 'type', text: 'ana@x.com', target: 'Email' } },
  { say: 'clica no botão Entrar', sessions: [mob], tool: 'device_act', channel: 'device.act', has: { action: 'tap', target: 'Entrar' } },
  { say: 'rola pra baixo', sessions: [mob], tool: 'device_act', channel: 'device.act', has: { action: 'scroll', direction: 'down' } },
  { say: 'o que tem na tela do android', sessions: [web, mob], tool: 'device_observe', channel: 'device.observe', has: { sessionId: MOB } },
  { say: 'aperta voltar', sessions: [mob], tool: 'device_act', channel: 'device.act', has: { action: 'press', key: 'back' } },

  { say: 'deixa sem internet', sessions: [mob], tool: 'device_environment', channel: 'device.operate', has: { sessionId: MOB, kind: 'network', op: 'offline' } },
  { say: 'deixa o celular sem internet', sessions: [web, mob], tool: 'device_environment', channel: 'device.operate', has: { sessionId: MOB, kind: 'network' } },
  { say: 'volta a internet do app', sessions: [mob], tool: 'device_environment', channel: 'device.operate', has: { sessionId: MOB, kind: 'network' } },

  { say: 'o que tem no localStorage', sessions: [web], tool: 'inspector_storage', channel: 'inspector.storage', has: { sessionId: WEB, kind: 'local' } },
  { say: 'mostra os cookies da loja web', sessions: [web, pag], tool: 'inspector_storage', channel: 'inspector.storage', has: { sessionId: WEB, kind: 'cookies' } },
  { say: 'o estado do carrinho no store', sessions: [web], tool: 'inspector_store', channel: 'inspector.store', has: { sessionId: WEB } },
  { say: 'põe um breakpoint em main.js linha 10', sessions: [web], tool: 'inspector_sources', channel: 'inspector.sources', has: { sessionId: WEB, action: 'breakpoint_set', url: 'main.js', line: 10 } },
  { say: 'qual o css do elemento .botao', sessions: [web], tool: 'inspector_dom', channel: 'inspector.dom', has: { sessionId: WEB, selector: '.botao' } },

  { say: 'liga o emulador do pixel 8', tool: 'devices_boot', channel: 'devices.boot', has: { platform: 'android', device: PIXEL } },
  { say: 'liga o simulador do iphone 15', tool: 'devices_boot', channel: 'devices.boot', has: { platform: 'ios', device: IPHONE } },
  { say: 'quais aparelhos tem conectados no android', tool: 'devices_list', channel: 'devices.list', has: { platform: 'android' } },
  { say: 'lista os simuladores do iphone', tool: 'devices_list', channel: 'devices.list', has: { platform: 'ios' } },

  { say: 'instala o /tmp/app.apk no pixel 8', tool: 'app_install', channel: 'install.run', has: { path: '/tmp/app.apk', device: PIXEL } },
  { say: 'instala a branch feature/x da loja mobile no android', tool: 'app_install', channel: 'install.run', has: { intent: { repositoryId: 'acme-mob-loja', platform: 'android', ref: 'feature/x' } } },

  { say: 'quais variáveis faltam na loja mobile em hml no android', tool: 'project_variables', channel: 'secrets.status', has: { repositoryId: 'acme-mob-loja', stage: 'hml', platform: 'android' } },

  { say: 'tira um print', sessions: [mob], tool: 'session_capture', channel: 'session.capture', has: { sessionId: MOB } },
  { say: 'começa a gravar a tela da loja web', sessions: [web, mob], tool: 'session_record_start', channel: 'session.record', has: { sessionId: WEB, action: 'start' } },
  { say: 'para a gravação', sessions: [mob], tool: 'session_record_stop', channel: 'session.record', has: { sessionId: MOB, action: 'stop' } },
  { say: 'monta as evidências do pagamentos', sessions: [web, pag], tool: 'session_evidence', channel: 'session.evidence', has: { sessionId: PAG } },

  { say: 'mostra os erros', sessions: [old], tool: 'session_logs', channel: 'logs.query', has: { sessionId: OLD } },
  { say: 'para a sessao da loja mobile', sessions: [web, mob], tool: 'session_stop', channel: 'session.stop', has: { sessionId: MOB } },
  { say: 'para a sessão do celular', sessions: [web, mob, pag], tool: 'session_stop', channel: 'session.stop', has: { sessionId: MOB } },
  { say: 'tira um print do celular', sessions: [web, mob], tool: 'session_capture', channel: 'session.capture', has: { sessionId: MOB } },
  { say: 'grava a tela do celular', sessions: [web, mob], tool: 'session_record_start', channel: 'session.record', has: { sessionId: MOB, action: 'start' } },
  { say: 'mostra o log do navegador', sessions: [web, mob], tool: 'session_logs', channel: 'logs.query', has: { sessionId: WEB } },
  { say: 'qual a ultima chamada que deu erro no pagamentos', sessions: [web, pag], tool: 'session_logs', channel: 'logs.query', has: { sessionId: PAG } },
  { say: 'quais variaveis do pagamentos em hml', tool: 'project_variables', channel: 'secrets.status', has: { repositoryId: 'pagamentos', stage: 'hml', platform: 'web' } },
  { say: 'sobe o pagamentos', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'pagamentos', platform: 'web', stage: 'dev' } },
  { say: 'sobe a loja mobile', tool: 'session_run', ask: /plataforma/ },
  { say: 'liga o emulador', tool: 'devices_boot', ask: /platform/ },
  { say: 'liga um emulador android', tool: 'devices_boot', channel: 'devices.boot', has: { platform: 'android', device: PIXEL } },
  { say: 'instala o /tmp/app.apk', tool: 'app_install', channel: 'install.run', has: { path: '/tmp/app.apk', device: 'R58M123' } },
  { say: 'desinstala o app', sessions: [mob], tool: 'device_environment', channel: 'device.operate', has: { sessionId: MOB, kind: 'app', op: 'uninstall' } },
  { say: 'reinicia o app da loja web', sessions: [web, mob], tool: 'device_environment', channel: 'device.operate', has: { sessionId: WEB, kind: 'app' } },
  { say: 'a requisicao que falhou no android', sessions: [web, mob], tool: 'session_logs', channel: 'logs.query', has: { sessionId: MOB } },
  { say: 'roda isso no app: document.title', sessions: [web], tool: 'inspector_sources', channel: 'inspector.sources', has: { sessionId: WEB, action: 'evaluate', expression: 'document.title' } },
  { say: 'abre o link https://acme.dev/x no celular', sessions: [web, mob], tool: 'device_environment', channel: 'device.operate', has: { sessionId: MOB, kind: 'app', op: 'open_url' } },
  { say: 'espera o "Bem-vindo" aparecer', sessions: [mob], tool: 'device_wait' },
  { say: 'para a sessao', sessions: [mob, old], tool: 'session_stop', channel: 'session.stop', has: { sessionId: MOB } },
  { say: 'stop the web session', sessions: [web, mob], tool: 'session_stop', channel: 'session.stop', has: { sessionId: WEB } },
  { say: 'show me the console errors', sessions: [mob], tool: 'session_logs', channel: 'logs.query', has: { sessionId: MOB } },
  { say: 'sobe a lojaa mobile no android', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'acme-mob-loja', platform: 'android' } },
  { say: 'roda o pagamnetos no navegador', tool: 'session_run', channel: 'session.plan', has: { repositoryId: 'pagamentos', platform: 'web' } },
];

for (const { say, sessions = [web, mob, pag, old], tool, channel, has, ask } of PHRASES) {
  test(`informal: "${say}"`, async () => {
    const fake = runner(sessions);
    const response = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'runner_ask', arguments: { say, confirm: CODE } } }, fake.call, '1', {});
    const text = response.result.content.map(item => item.text ?? '').join('\n');
    assert.match(text, new RegExp(`\\(${tool}\\)`), text);
    if (ask) {
      assert.match(text, ask, text);
      assert.equal(fake.seen.filter(([name]) => SIDE_EFFECTS.includes(name)).length, 0, `agiu sem saber: ${JSON.stringify(fake.seen)}`);
      return;
    }
    if (!channel) return;
    const call = fake.seen.find(([name, payload]) => name === channel && subset(payload, has));
    assert.ok(call, `${channel} ${JSON.stringify(has)} não chamado.\nchamadas: ${JSON.stringify(fake.seen.filter(([name]) => name === channel))}\n${text}`);
  });
}
