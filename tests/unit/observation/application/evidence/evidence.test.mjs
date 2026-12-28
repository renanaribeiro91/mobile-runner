import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, readdir, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-evidence-')));
process.env.MR_DATA_DIR = root;
const { validators } = await import('../../../../../electron/ipc/validation/ipc-schemas.mjs');
const { createEvidence } = await import('../../../../../src/contexts/observation/application/evidence/evidence.mjs');

const sessionId = '12345678-1234-1234-1234-123456789abc';
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(40, 1)]);
const state = { repositoryId: 'fed', stage: 'dsv', platform: 'android', commitSha: 'a'.repeat(40), createdAt: '2026-11-20T10:00:00.000Z', state: 'RUNNING', device: { id: 'emulator-5554', name: 'emulator-5554' }, intent: { sourceMode: 'ref', ref: 'feature/x' } };
let tick = 0;
const make = (overrides = {}) => {
  const recorded = [];
  const deps = {
    dataDir: root, live: () => ({ state: 'RUNNING', platform: 'android', device: { id: 'emulator-5554' } }), read: async () => ({ root, state }),
    logs: async () => [{ ts: '2026-11-20T10:00:01.000Z', severity: 'info', channel: 'runner', message: 'subiu com password=hunter2' }],
    captureScreen: async () => png,
    startRecording: async (platform, device, file) => { recorded.push([platform, device, file]); return { stop: async () => { await writeFile(file, 'mp4'); return [file]; } }; },
    freeBytes: async () => 100 * 1024 ** 3, now: () => new Date(Date.parse('2026-11-20T12:00:00.000Z') + (tick += 1)), ...overrides };
  return { evidence: createEvidence(deps), recorded };
};

test('captura salva o PNG em artifacts/<sessão>/captures com 0600 e devolve a imagem', async () => {
  const { file, dataUrl } = await make().evidence.capture(sessionId);
  assert.equal(path.dirname(file), path.join(root, 'artifacts', sessionId, 'captures'));
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(await readFile(file), png);
  assert.equal(dataUrl, `data:image/png;base64,${png.toString('base64')}`);
});

test('olhar a tela agora não salva arquivo e não liga o controle; capturar liga', async () => {
  const asked = [];
  const viewed = '22345678-1234-1234-1234-123456789abc';
  const physical = createEvidence({ dataDir: root, live: () => ({ state: 'RUNNING', platform: 'ios', device: { id: 'iphone:ABC' } }), read: async () => ({ root, state }), logs: async () => [],
    captureScreen: async () => png, controlScreen: async (_id, options) => { asked.push(options); return png.toString('base64'); }, startRecording: async () => ({}), freeBytes: async () => 100 * 1024 ** 3 });
  assert.equal((await physical.view(viewed)).dataUrl, `data:image/png;base64,${png.toString('base64')}`);
  assert.deepEqual(asked, [{ start: false }]);
  await assert.rejects(stat(path.join(root, 'artifacts', viewed, 'captures')), { code: 'ENOENT' });
  await physical.capture(viewed);
  assert.deepEqual(asked.at(-1), { start: true });
});

test('iPhone físico: a captura vem do controle do aparelho e é salva igual às outras', async () => {
  const physical = make({ live: () => ({ state: 'RUNNING', platform: 'ios', device: { id: 'iphone:ABC' } }), controlScreen: async id => { assert.equal(id, sessionId); return png.toString('base64'); } }).evidence;
  const { file } = await physical.capture(sessionId);
  assert.deepEqual(await readFile(file), png);
  await assert.rejects(physical.recordStart(sessionId), { code: 'CAPTURE_UNSUPPORTED' });
});

test('navegador: a captura vem do controle da tela, a mesma de device_observe, e é salva igual às outras', async () => {
  const web = make({ live: () => ({ state: 'APP_READY', platform: 'web' }), controlScreen: async id => { assert.equal(id, sessionId); return png.toString('base64'); } }).evidence;
  const { file } = await web.capture(sessionId);
  assert.match(file, new RegExp(`artifacts/${sessionId}/captures/`));
  assert.deepEqual(await readFile(file), png);
  await assert.rejects(web.recordStart(sessionId), { code: 'CAPTURE_UNSUPPORTED' }, 'sem quem grave a janela, diz que não grava');
});

test('navegador: o vídeo vem da janela da sessão, gravada no processo principal, com uma gravação por vez', async () => {
  const asked = [];
  const webRecord = async (id, action, params) => { asked.push([id, action, params]); return action === 'start' ? { file: `${params.file}.mp4` } : { files: [`${asked[0][2].file}.mp4`] }; };
  const web = make({ live: () => ({ state: 'APP_READY', platform: 'web' }), webRecord }).evidence;
  assert.deepEqual(await web.recordStart(sessionId), { recording: true });
  assert.match(asked[0][2].file, new RegExp(`artifacts/${sessionId}/videos/[^/.]+$`), 'sem extensão: ela segue o codificador');
  await assert.rejects(web.recordStart(sessionId), { code: 'RECORDING_ALREADY_RUNNING' });
  await writeFile(`${asked[0][2].file}.mp4`, 'mp4');
  const stopped = await web.recordStop(sessionId);
  assert.equal(stopped.file, `${asked[0][2].file}.mp4`);
  assert.deepEqual(asked.map(([, action]) => action), ['start', 'stop']);
  await assert.rejects(web.recordStop(sessionId), { code: 'RECORDING_NOT_RUNNING' });
});

test('iPhone físico, web sem captura e sessão parada têm resposta clara', async () => {
  const physical = make({ live: () => ({ state: 'RUNNING', platform: 'ios', device: { id: 'iphone:ABC' } }) }).evidence;
  await assert.rejects(physical.capture(sessionId), { code: 'CAPTURE_UNSUPPORTED' });
  await assert.rejects(physical.recordStart(sessionId), { code: 'CAPTURE_UNSUPPORTED' });
  await assert.rejects(make({ live: () => ({ state: 'RUNNING', platform: 'web' }) }).evidence.capture(sessionId), { code: 'CAPTURE_UNSUPPORTED' });
  await mkdir(path.join(root, 'artifacts', sessionId), { recursive: true });
  await writeFile(path.join(root, 'artifacts', sessionId, 'screen.png'), png);
  await assert.rejects(physical.capture(sessionId), { code: 'CAPTURE_UNSUPPORTED' });
  await assert.rejects(make({ live: () => ({ state: 'STOPPED' }) }).evidence.capture(sessionId), { code: 'SESSION_NOT_LIVE' });
});

test('gravação: uma por sessão, para e devolve o mp4, recusa disco cheio', async () => {
  const { evidence, recorded } = make();
  await evidence.recordStart(sessionId);
  await assert.rejects(evidence.recordStart(sessionId), { code: 'RECORDING_ALREADY_RUNNING' });
  const stopped = await evidence.recordStop(sessionId);
  assert.equal(stopped.file, recorded[0][2]);
  assert.match(stopped.file, /videos\/.*\.mp4$/);
  await assert.rejects(evidence.recordStop(sessionId), { code: 'RECORDING_NOT_RUNNING' });
  await assert.rejects(make({ freeBytes: async () => 1024 }).evidence.recordStart(sessionId), { code: 'DISK_SPACE_CRITICAL' });
});

test('pasta de evidências: resumo sem segredo, logs, capturas e vídeos', async () => {
  const other = '87654321-4321-4321-4321-cba987654321';
  const { evidence } = make();
  await evidence.capture(other);
  await evidence.recordStart(other);
  await evidence.recordStop(other);
  const { dir, files } = await evidence.evidence(other, { title: 'Bug do login', notes: 'passos: abrir; token=abc123XYZ' });
  assert.equal(dir, path.join(root, 'evidence', `2026-11-20-${other.slice(0, 8)}`));
  assert.ok(files.includes('resumo.md') && files.includes('logs.md'));
  assert.equal(files.filter(name => name.startsWith('capturas/')).length, 1);
  assert.equal((await readdir(dir)).sort().join(), ['capturas', 'logs.md', 'resumo.md', 'ticket.md', ...(files.some(name => name.startsWith('videos/')) ? ['videos'] : [])].sort().join());
  const resumo = await readFile(path.join(dir, 'resumo.md'), 'utf8');
  assert.match(resumo, /^# Bug do login/);
  for (const expected of ['Projeto: fed', 'Branch: feature/x', `Commit: ${'a'.repeat(40)}`, 'Ambiente: dsv', 'Plataforma: Android', 'Aparelho: emulator-5554', 'Estado: Em execução']) assert.ok(resumo.includes(expected), expected);
  assert.doesNotMatch(resumo, /abc123XYZ/);
  const logs = await readFile(path.join(dir, 'logs.md'), 'utf8');
  assert.doesNotMatch(logs, /hunter2/);
  assert.match(logs, /password=\[redigido\]/);
  assert.match(logs, /^# Bug do login\n[\s\S]*## Resumo[\s\S]*## Console[\s\S]*## Arquivos[\s\S]*- logs\.md\n- resumo\.md\n- ticket\.md/);
  assert.doesNotMatch(resumo, /## Console/);
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
});

test('evidências: o texto do ticket vem pronto, sem dado pessoal, e separa o que anexar do que é de uso interno', async () => {
  const at = second => `2026-11-20T10:00:0${second}.000Z`;
  const failed = { ts: at(2), severity: 'error', channel: 'http', message: 'POST 500 /pedidos/12345678900?token=segredo · 40 ms', detail: { host: 'api.loja.com' } };
  const { evidence } = make({ logs: async () => [
    { ts: at(1), severity: 'error', channel: 'console', message: 'Falha ao pagar para ana@loja.com\n    em pagar.ts' }, { ts: at(2), severity: 'error', channel: 'console', message: 'Falha ao pagar para ana@loja.com\n    em pagar.ts' },
    failed, { ts: at(3), severity: 'info', channel: 'http', message: 'GET 200 /itens · 5 ms' }] });
  await evidence.capture(sessionId);
  const result = await evidence.evidence(sessionId, { title: 'Pagamento não confirma', notes: 'Tocar em Pagar.' });
  assert.equal(await readFile(path.join(result.dir, 'ticket.md'), 'utf8'), result.ticket);
  assert.match(result.ticket, /^Pagamento não confirma\n\nOnde foi testado\n- Projeto: fed\n- Branch: feature\/x\n/);
  assert.match(result.ticket, /O que foi feito\nTocar em Pagar\./);
  assert.match(result.ticket, /Falha ao pagar para ••• \(2 vezes\)/);
  assert.match(result.ticket, /POST api\.loja\.com\/pedidos\/•••: resposta 500/);
  assert.doesNotMatch(result.ticket, /segredo|ana@|12345678900|\/itens|logs\.md|requisicoes/);
  assert.ok(result.attach.includes('resumo.md') && result.attach.some(name => name.startsWith('capturas/')) && !result.attach.includes('ticket.md'));
  assert.deepEqual(result.internal, ['logs.md']);
});

test('evidências: sem erro nem falha, o texto do ticket diz isso', async () => {
  const { ticket } = await make().evidence.evidence(sessionId);
  assert.match(ticket, /Nenhum erro e nenhuma chamada com falha durante a sessão\./);
  assert.doesNotMatch(ticket, /O que foi feito/);
});

test('pedidos de captura, gravação e evidências são conferidos', () => {
  assert.ok(validators['session.capture']({ sessionId }));
  assert.ok(!validators['session.capture']({ sessionId: '../x' }));
  assert.ok(validators['session.record']({ sessionId, action: 'stop' }));
  assert.ok(!validators['session.record']({ sessionId, action: 'pause' }));
  assert.ok(!validators['session.evidence']({ sessionId, title: 'x'.repeat(121) }));
});

test('resumo das evidências: nome do projeto, branch da pasta, ambiente pelo nome e fim só quando a sessão acabou', async () => {
  const local = { ...state, state: 'RUNNING', stage: 'dsv', stageName: 'Desenvolvimento', intent: { sourceMode: 'local' }, commit: { branch: 'feature/login' } };
  const running = make({ read: async () => ({ root, state: local }), projectName: async id => `Nome de ${id}` }).evidence;
  const aberto = await readFile(path.join((await running.evidence(sessionId, {})).dir, 'resumo.md'), 'utf8');
  for (const expected of [`Projeto: Nome de ${state.repositoryId}`, 'Branch: feature/login (pasta do projeto)', 'Ambiente: Desenvolvimento (dsv)', 'Fim: em andamento']) assert.ok(aberto.includes(expected), expected);
  const stopped = make({ read: async () => ({ root, state: { ...local, state: 'STOPPED', updatedAt: '2026-11-20T10:00:01.000Z' } }) }).evidence;
  assert.match(await readFile(path.join((await stopped.evidence(sessionId, {})).dir, 'resumo.md'), 'utf8'), /Fim: 20 de novembro de 2026 às \d\d:00:01\n/);
});

test('iPhone físico: o vídeo é gravado pela janela, com o passo a passo, uma gravação por vez', async () => {
  const asked = [];
  const windowRecord = async (id, action, options) => { asked.push([id, action, options]); return action === 'start' ? { recording: true } : { file: '/dados/recordings/video.mp4', folder: '/dados/recordings', steps: 'video.md' }; };
  const phone = make({ live: () => ({ state: 'RUNNING', platform: 'ios', device: { id: 'iphone:ABC' } }), windowRecord });
  assert.deepEqual(await phone.evidence.recordStart(sessionId, { withSteps: true }), { recording: true });
  await assert.rejects(phone.evidence.recordStart(sessionId), { code: 'RECORDING_ALREADY_RUNNING' });
  assert.deepEqual(await phone.evidence.recordStop(sessionId), { file: '/dados/recordings/video.mp4', files: ['/dados/recordings/video.mp4'], steps: path.join('/dados/recordings', 'video.md') });
  assert.deepEqual(asked, [[sessionId, 'start', { steps: true }], [sessionId, 'stop', undefined]]);
  assert.deepEqual(phone.recorded, [], 'nenhum gravador de linha de comando é aberto');
  await assert.rejects(phone.evidence.recordStop(sessionId), { code: 'RECORDING_NOT_RUNNING' });
});

test('iPhone físico: a janela que não começou a gravar não deixa a gravação presa, e a que está fechando não segura o encerramento', async () => {
  let ready = false;
  const windowRecord = async (_id, action) => { if (action === 'stop') return new Promise(() => {}); if (!ready) throw Object.assign(new Error(), { code: 'SCREEN_STREAM_FAILED' }); };
  const { evidence } = make({ live: () => ({ state: 'RUNNING', platform: 'ios', device: { id: 'iphone:ABC' } }), windowRecord });
  await assert.rejects(evidence.recordStart(sessionId), { code: 'SCREEN_STREAM_FAILED' });
  ready = true;
  assert.deepEqual(await evidence.recordStart(sessionId), { recording: true });
  await evidence.stopAll();
});

test('dois pedidos juntos abrem uma gravação só, no aparelho e pela janela', async () => {
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const android = make({ startRecording: async () => { await slow; return { stop: async () => ['x'] }; } }).evidence;
  const first = android.recordStart(sessionId);
  assert.equal(android.recordingNow(sessionId), true);
  await assert.rejects(android.recordStart(sessionId), { code: 'RECORDING_ALREADY_RUNNING' });
  release();
  assert.deepEqual(await first, { recording: true });
  let asked = 0;
  const phone = make({ live: () => ({ state: 'RUNNING', platform: 'ios', device: { id: 'iphone:ABC' } }), windowRecord: async () => { asked += 1; } }).evidence;
  const results = await Promise.allSettled([phone.recordStart(sessionId), phone.recordStart(sessionId)]);
  assert.deepEqual([results.map(item => item.status), asked], [['fulfilled', 'rejected'], 1]);
  assert.equal(phone.recordingNow(sessionId), false, 'quem grava é a janela');
});

test('o vídeo que o agente pediu e a pessoa parou é entregue ao agente, e a próxima gravação começa', async () => {
  const id = '42345678-1234-1234-1234-123456789abc', file = path.join(root, 'parado.mp4'), asked = [];
  await writeFile(file, 'mp4');
  const { evidence } = make({ live: () => ({ state: 'RUNNING', platform: 'ios', device: { id: 'iphone:ABC' } }), windowRecord: async (_id, action) => { asked.push(action); } });
  await evidence.recordStart(id);
  await evidence.keep(id, [file]);
  assert.deepEqual(await evidence.recordStop(id), { file, files: [file] });
  await evidence.recordStart(id);
  await evidence.keep(id, [file]).catch(() => {});
  assert.deepEqual(await evidence.recordStart(id), { recording: true });
  evidence.windowEnded(id);
  await assert.rejects(evidence.recordStop(id), { code: 'RECORDING_NOT_RUNNING' });
  assert.deepEqual(asked, ['start', 'start', 'start'], 'a janela não é chamada para parar o que já parou');
});

test('o que a janela salvou (Capturar e Gravar) entra na pasta de evidências da sessão', async () => {
  const id = '32345678-1234-1234-1234-123456789abc', saved = path.join(root, 'recordings');
  await mkdir(saved, { recursive: true });
  for (const name of ['loja.mp4', 'loja.md', 'tela.png']) await writeFile(path.join(saved, name), name);
  const { evidence } = make();
  await evidence.keep(id, [path.join(saved, 'loja.mp4'), path.join(saved, 'loja.md')]);
  await evidence.keep(id, [path.join(saved, 'tela.png')]);
  const { dir, files } = await evidence.evidence(id);
  assert.deepEqual(files.filter(name => name.includes('/')), ['capturas/tela.png', 'videos/loja.md', 'videos/loja.mp4']);
  assert.equal(await readFile(path.join(dir, 'videos/loja.mp4'), 'utf8'), 'loja.mp4');
  assert.equal(await readFile(path.join(saved, 'loja.mp4'), 'utf8'), 'loja.mp4', 'o arquivo da pasta de gravações continua lá');
});

test('a sessão que para enquanto a gravação ainda abre não deixa o gravador ligado no aparelho', async () => {
  let release, stopped = false;
  const gate = new Promise(resolve => { release = resolve; });
  const { evidence } = make({ startRecording: async (_platform, _device, file) => { await gate; return { stop: async () => { stopped = true; await writeFile(file, 'mp4'); return [file]; } }; } });
  const id = '32345678-1234-1234-1234-123456789abc';
  const starting = evidence.recordStart(id);
  const stopping = evidence.stopAll(id);
  release();
  await Promise.all([starting, stopping]);
  assert.equal(stopped, true);
});

test('um vídeo que demora a sair do celular não segura o Parar da sessão, e chega depois', async () => {
  let arrive, saved = false;
  const copying = new Promise(resolve => { arrive = resolve; });
  const { evidence } = make({ stopPatienceMs: 20, startRecording: async (_platform, _device, file) => ({ stop: async () => { await copying; await writeFile(file, 'mp4'); saved = true; return [file]; } }) });
  const id = '42345678-1234-1234-1234-123456789abc';
  await evidence.recordStart(id);
  const ended = await Promise.race([evidence.stopAll(id).then(() => 'parou'), new Promise(resolve => setTimeout(resolve, 2000, 'preso'))]);
  assert.equal(ended, 'parou');
  assert.equal(saved, false);
  arrive();
  for (let turn = 0; turn < 100 && !saved; turn += 1) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(saved, true);
});

test('o relatório abre com o que foi conferido na sessão, e o que ficou de fora não deixa aprovar', async () => {
  const { addCheck } = await import('../../../../../src/contexts/observation/infrastructure/checks/check-store.mjs');
  const checkedRoot = await mkdtemp(path.join(root, 'conferida-'));
  await addCheck(checkedRoot, { name: 'Entrar', expected: 'Início', got: 'Igual ao esperado', ok: true, ms: 900 });
  const { evidence } = make({ read: async () => ({ root: checkedRoot, state }) });
  const made = await evidence.evidence('32345678-1234-1234-1234-123456789abc', { notVerified: ['Sair'] });
  assert.equal(made.result, 'Incompleto: 1 de 2 passos conferidos com sucesso');
  assert.match(await readFile(path.join(made.dir, 'resumo.md'), 'utf8'), /\| Entrar \| Aprovado \| Início \| Igual ao esperado \| 0,9 s \| — \|/);
});
