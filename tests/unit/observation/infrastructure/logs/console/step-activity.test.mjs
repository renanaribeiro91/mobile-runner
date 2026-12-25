import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadOf, programOf, stepActivity } from '../../../../../../src/contexts/observation/infrastructure/logs/console/step-activity.mjs';
import { runStep } from '../../../../../../src/contexts/build/infrastructure/steps/run-step.mjs';

const MB = 1024 ** 2;
const curl = '/usr/bin/curl -f -L -o /tmp/d1/file.zip https://cdn.example.com/sdk/release/2.1/VideoSDK-2.1.zip?token=segredo --retry 2';

test('download de curl: arquivo, servidor e destino, sem a query do endereço', () => {
  assert.deepEqual(downloadOf(curl), { url: 'https://cdn.example.com/sdk/release/2.1/VideoSDK-2.1.zip', file: 'VideoSDK-2.1.zip', host: 'cdn.example.com', output: '/tmp/d1/file.zip' });
  assert.equal(downloadOf('ruby /usr/local/bin/pod install'), null);
});

test('programa e subcomando, nunca os outros argumentos', () => {
  assert.equal(programOf('/usr/local/opt/ruby/bin/ruby /usr/local/Cellar/cocoapods/libexec/bin/pod install'), 'pod install');
  assert.equal(programOf('xcodebuild -workspace App.xcworkspace -scheme App PASSWORD=x'), 'xcodebuild');
  assert.equal(programOf('/usr/bin/java -Dsenha=x -jar gradle.jar'), 'java');
});

test('atividade de um passo calado: download com quanto chegou e a porcentagem; sem tamanho, só o que chegou; senão o programa', async () => {
  const list = async () => ['ruby /usr/local/bin/pod install', curl];
  const sized = await stepActivity(1, { list, ask: async () => 160 * MB, size: async () => 80 * MB });
  assert.equal(sized, 'baixando VideoSDK-2.1.zip de cdn.example.com (80 MB de 160 MB, 50%)');
  const unsized = await stepActivity(2, { list: async () => [curl.replace('2.1.zip', '2.2.zip')], ask: async () => { throw new Error('offline'); }, size: async () => 3.5 * MB });
  assert.equal(unsized, 'baixando VideoSDK-2.2.zip de cdn.example.com (3,5 MB até agora)');
  assert.equal(await stepActivity(3, { list: async () => ['ruby /usr/local/bin/pod install'] }), 'rodando pod install');
  assert.equal(await stepActivity(4, { list: async () => { throw new Error('ps'); } }), '');
});

test('passo que fica calado diz o que está fazendo; o aviso para quando o passo termina', async () => {
  const events = [];
  const logStore = { append: async event => { events.push(event); } };
  const result = await runStep({ file: process.execPath, args: ['-e', 'setTimeout(() => {}, 900)'], cwd: process.cwd(), env: process.env, logStore, secretValues: [], workspaceRoot: process.cwd(),
    quietMs: 200, activity: async () => 'baixando VideoSDK-2.1.zip de cdn.example.com (80 MB de 160 MB, 50%)' });
  assert.equal(result.code, 0);
  const working = events.filter(event => event.code === 'NATIVE_STEP_WORKING');
  assert.ok(working.length >= 1);
  assert.match(working[0].message, /^Ainda em andamento: baixando VideoSDK-2\.1\.zip de cdn\.example\.com \(80 MB de 160 MB, 50%\)\. Sem novas linhas há \d+ s\.$/);
  const after = events.length;
  await new Promise(done => setTimeout(done, 500));
  assert.equal(events.length, after);
});
