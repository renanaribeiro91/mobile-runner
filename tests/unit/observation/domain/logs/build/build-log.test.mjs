import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDiagnostics } from '../../../../../../src/shared/text/diagnostics/build-diagnostics.mjs';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createBuildPresenter } from '../../../../../../src/contexts/observation/domain/logs/build/build-log.mjs';
import { runStep } from '../../../../../../src/contexts/build/infrastructure/steps/run-step.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

const present = (lines, now) => { const p = createBuildPresenter({ now }); return [...lines.flatMap(line => p.push(line)), ...p.finish()]; };
const texts = items => items.map(item => item.text);

const GRADLE_OK = [
  'Starting a Gradle Daemon (subsequent builds will be faster)',
  '> Configure project :app',
  '> Task :app:preBuild UP-TO-DATE',
  '> Task :app:preDebugBuild UP-TO-DATE',
  '> Task :app:generateDebugResources NO-SOURCE',
  '> Task :app:compileDebugKotlin',
  'w: file:///work/app/src/Main.kt:12:5 Parameter \'a\' is never used',
  'w: file:///work/app/src/Other.kt:40:9 Parameter \'a\' is never used',
  'w: file:///work/app/src/Other.kt:41:9 Variable \'b\' is never used',
  '> Task :app:assembleDebug',
  'Deprecated Gradle features were used in this build, making it incompatible with Gradle 9.0.',
  'BUILD SUCCESSFUL in 1m 12s',
  '47 actionable tasks: 2 executed, 45 up-to-date',
];

test('Gradle com sucesso: tarefa que trabalhou aparece, o que estava em dia vira contagem, avisos agrupados e tempo total', () => {
  const out = texts(present(GRADLE_OK));
  assert.ok(out.includes('Tarefa :app:compileDebugKotlin') && out.includes('Tarefa :app:assembleDebug'));
  assert.equal(out.some(line => /preBuild|NO-SOURCE/.test(line)), false);
  assert.ok(out.includes('5 tarefas (3 já em dia, sem trabalho novo)'));
  assert.ok(out.includes('Avisos: 3 (2 diferentes)'));
  assert.ok(out.includes('  2x w: file:///work/app/src/Main.kt:12:5 Parameter \'a\' is never used'));
  assert.ok(out.includes('Concluído em 1m 12s'));
  assert.ok(out.includes('> Configure project :app') && out.some(line => /Deprecated Gradle/.test(line)), 'o que não é ruído conhecido passa como veio');
  assert.ok(out.indexOf('Avisos: 3 (2 diferentes)') < out.indexOf('Concluído em 1m 12s'));
});

test('Gradle com erro de compilação: o erro fica em destaque, inteiro, e o veredito diz que falhou', () => {
  const items = present([
    '> Task :app:compileDebugKotlin FAILED',
    "e: file:///work/app/src/Main.kt:7:13 Unresolved reference: nope",
    'FAILURE: Build failed with an exception.',
    '* What went wrong:',
    'Execution failed for task \':app:compileDebugKotlin\'.',
    'BUILD FAILED in 9s',
  ]);
  const error = items.filter(item => item.severity === 'error').map(item => item.text);
  assert.ok(error.includes('e: file:///work/app/src/Main.kt:7:13 Unresolved reference: nope'));
  assert.ok(error.includes('FAILURE: Build failed with an exception.'));
  assert.ok(error.includes('Falhou em 9s'));
  assert.ok(texts(items).includes('> Task :app:compileDebugKotlin FAILED'));
});

test('assinatura e configuração: a mensagem inteira do Gradle passa, sem virar aviso nem sumir', () => {
  const lines = ['* What went wrong:', "Execution failed for task ':app:validateSigningRelease'.", '> Keystore file \'/k/release.jks\' not found for signing config \'release\'.', "SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable."];
  assert.deepEqual(texts(present(lines)), lines);
});

test('xcodebuild formatado: avisos iguais em arquivos diferentes viram uma linha contada; o tempo vem do relógio', () => {
  let at = 0;
  const lines = ['[App] Compiling Foo.swift', '⚠️  /a/Foo.swift:10:5: variable \'x\' was never used', '⚠️  /a/Bar.swift:3:1: variable \'x\' was never used', '❌ /a/Foo.swift:12:1: cannot find \'y\' in scope', '** BUILD FAILED **'];
  const p = createBuildPresenter({ now: () => at });
  const out = lines.flatMap(line => { at += 31000; return p.push(line); });
  assert.ok(texts(out).includes('Avisos: 2 (1 diferente)'));
  assert.ok(out.some(item => item.severity === 'error' && /cannot find/.test(item.text)));
  assert.equal(out.at(-1).text, 'Falhou em 2m 35s');
  assert.deepEqual(p.finish(), [], 'nada fica para depois do veredito');
});

test('avisos que o formatador do Xcode marca com [!] são avisos; o que o CocoaPods diz que falhou e o [x] continuam erro', () => {
  const warned = ["[!] /a/Foo.m:10:5: 'x' is deprecated [-Wdeprecated-declarations]", "[!] Run script build phase 'Copy' will be run during every build", '[!]  /a/Pods.xcodeproj: The iOS deployment target is set to 9.0'];
  const failed = ['[!] Unable to find a specification for `Pagamentos`', '[!] CocoaPods could not find compatible versions for pod "Loja"', '[x] /a/App.xcodeproj: Signing for "App" requires a development team'];
  for (const line of warned) assert.equal(buildDiagnostics(line).lines[0]?.severity, 'warn', line);
  for (const line of failed) assert.equal(buildDiagnostics(line).lines[0]?.severity, 'error', line);
  const out = present([...warned, ...failed]);
  assert.ok(texts(out).includes('Avisos: 3 (3 diferentes)'));
  for (const line of failed) assert.ok(texts(out).includes(line), line);
});

test('sem linha de veredito (processo morto) a contagem ainda sai ao terminar', () => {
  const out = texts(present(['> Task :a UP-TO-DATE', 'w: x.kt:1:1 velho']));
  assert.deepEqual(out, ['1 tarefas (1 já em dia, sem trabalho novo)', 'Avisos: 1 (1 diferente)', '  1x w: x.kt:1:1 velho']);
});

async function runFake(t, { body, beautifier, secret = [] }) {
  const root = await fixture(t), file = path.join(root, 'tool.sh'), rawPath = path.join(root, 'raw.log');
  await writeFile(file, `#!/bin/sh\n${body}\n`); await chmod(file, 0o755);
  const events = [];
  const logStore = { append: async event => { events.push(event); } };
  const result = await runStep({ file, args: [], cwd: root, env: process.env, logStore, secretValues: secret, workspaceRoot: root, rawPath, beautifier });
  return { result, events, raw: await readFile(rawPath, 'utf8'), root };
}
const shown = events => events.flatMap(event => event.lines ?? []);

test('com formatador: o log mostrado é o do formatador; a causa e o arquivo cru seguem a saída original', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t), formatter = path.join(root, 'fmt.sh');
  await writeFile(formatter, '#!/bin/sh\nwhile IFS= read -r l; do echo "BONITO $l"; done\n'); await chmod(formatter, 0o755);
  const { result, events, raw } = await runFake(t, { body: 'echo "Compile Foo"; echo "error: no such module X"; echo "token=SEGREDO123"; exit 65', beautifier: { file: formatter, args: [] }, secret: ['SEGREDO123'] });
  assert.equal(result.code, 65);
  assert.match(result.output, /error: no such module X/, 'a detecção de causa lê a saída crua');
  assert.deepEqual(shown(events).filter(line => /BONITO/.test(line)).length, 3);
  assert.doesNotMatch(raw, /SEGREDO123/);
  assert.match(raw, /^Compile Foo\nerror: no such module X\ntoken=.*\n$/);
});

test('formatador que não existe ou morre: o log aparece como a ferramenta imprimiu, sem travar nem atrasar', { skip: process.platform === 'win32' }, async t => {
  for (const beautifier of [{ file: '/nao/existe/xcbeautify', args: [] }, { file: '/usr/bin/false', args: [] }]) {
    const started = Date.now();
    const { result, events } = await runFake(t, { body: 'echo uma; sleep 0.2; echo duas; echo três', beautifier });
    assert.equal(result.code, 0);
    assert.ok(Date.now() - started < 4000);
    const out = shown(events).join('\n');
    assert.match(out, /três/);
    assert.match(result.output, /uma[\s\S]*duas[\s\S]*três/);
  }
});
