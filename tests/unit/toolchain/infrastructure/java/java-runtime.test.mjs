import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { javaHomeOf, javaMajorOf, resolveJava } from '../../../../../src/contexts/toolchain/infrastructure/java/java-runtime.mjs';
import { javaItem } from '../../../../../src/contexts/prerequisites/application/tools/check-java.mjs';
import { javaBinary } from '../../../../../src/contexts/toolchain/infrastructure/environment/tools/toolchains.mjs';
import { windowsToolDirs } from '../../../../../src/contexts/toolchain/infrastructure/environment/tools/tool-search.mjs';

const home = async (t, name) => { const dir = path.join(await fixture(t), name); await mkdir(path.join(dir, 'bin'), { recursive: true }); await writeFile(javaBinary(dir), ''); return dir; };

test('a versão e a pasta vêm do texto do próprio java, no formato novo e no antigo', () => {
  assert.equal(javaMajorOf('openjdk version "17.0.9" 2023-10-17'), 17);
  assert.equal(javaMajorOf('java version "1.8.0_392"'), 8);
  assert.equal(javaMajorOf('Unable to locate a Java Runtime.'), null);
  assert.equal(javaHomeOf('Property settings:\n    java.home = /Library/Java/JavaVirtualMachines/x/Contents/Home\n    java.vendor = Eclipse'), '/Library/Java/JavaVirtualMachines/x/Contents/Home');
});

test('o Java é perguntado de verdade: a pasta que ele diz (java.home) vale, mesmo atrás de um atalho como o /usr/bin/java do macOS', { skip: process.platform === 'win32' }, async t => {
  const shortcut = await home(t, 'atalho');
  await writeFile(javaBinary(shortcut), '#!/bin/sh\necho \'openjdk version "21.0.2"\' >&2\necho "    java.home = /onde/o/jvm/mora" >&2\n');
  await chmod(javaBinary(shortcut), 0o755);
  const found = await resolveJava({ env: { JAVA_HOME: shortcut }, onPath: async () => { throw new Error('sem PATH'); }, installed: async () => null });
  assert.deepEqual([found?.home, found?.major, found?.source], ['/onde/o/jvm/mora', 21, 'JAVA_HOME']);
});

test('todos os candidatos entram: vale o major que o projeto pede, senão o mais novo que atende o mínimo', async t => {
  const fromEnv = await home(t, 'env'), fromPath = await home(t, 'path'), managed17 = await home(t, 'm17'), managed21 = await home(t, 'm21');
  const info = { [javaBinary(fromEnv)]: { major: 11, home: fromEnv }, [javaBinary(fromPath)]: { major: 17, home: fromPath }, [javaBinary(managed17)]: { major: 17, home: managed17 }, [javaBinary(managed21)]: { major: 21, home: managed21 } };
  const read = async binary => info[binary] ?? null;
  const onPath = async () => javaBinary(fromPath);
  const installed = async major => ({ 17: managed17, 21: managed21 })[major] ?? null;
  const base = { env: { JAVA_HOME: fromEnv }, read, onPath, installed };
  assert.equal((await resolveJava(base))?.major, 11, 'sem major pedido, o JAVA_HOME que atende o mínimo');
  assert.equal((await resolveJava({ ...base, prefer: 17 }))?.home, fromPath, 'o major pedido; no empate vale a ordem JAVA_HOME, PATH, instalados');
  assert.equal((await resolveJava({ ...base, prefer: 11 }))?.home, fromEnv);
  assert.equal((await resolveJava({ ...base, minMajor: 17 }))?.major, 21, 'o JAVA_HOME não atende o mínimo: o mais novo');
  assert.equal((await resolveJava({ ...base, minMajor: 17, prefer: 11 }))?.major, 21, 'o 11 não atende o mínimo');
  assert.equal(await resolveJava({ ...base, read: async () => null }), null);
});

test('Java abaixo de 17 é aviso, não falta: projetos antigos ainda rodam, e a instalação de um Java novo é oferecida', () => {
  const item = javaItem({ installed: [], onPath: true, tooOld: 11 });
  assert.equal(item.status, 'warn');
  assert.match(item.message, /versão 11.*17 ou mais.*projetos antigos/);
});

test('Java que demora para responder tem estado próprio: nunca vira "não encontrado"', async t => {
  const slow = await home(t, 'lento');
  const read = async () => ({ timedOut: true });
  assert.deepEqual(await resolveJava({ env: { JAVA_HOME: slow }, read, onPath: async () => { throw new Error('sem PATH'); }, installed: async () => null }), { slow: true });
  assert.equal(await resolveJava({ env: {}, read, onPath: async () => { throw new Error('sem PATH'); }, installed: async () => null }), null);
  assert.equal(javaItem({ installed: [], onPath: false, slow: true }).status, 'warn');
  assert.match(javaItem({ installed: [], onPath: false, slow: true }).message, /demorou para responder/);
});

test('Windows: os JDKs da pasta Adoptium são ordenados pelo número, não pelo texto (jdk-21 antes de jdk-8)', () => {
  const list = folder => folder.endsWith('Eclipse Adoptium') ? ['jdk-8.0.392.8-hotspot', 'jdk-21.0.2.13-hotspot', 'jdk-17.0.9.9-hotspot'] : [];
  const jdks = windowsToolDirs({ ProgramFiles: 'C:\\Program Files' }, 'win32', list).filter(dir => /jdk-/.test(dir));
  assert.deepEqual(jdks.map(dir => /jdk-(\d+)/.exec(dir)[1]), ['21', '17', '8']);
});

test('o resultado segue regras fixas, não a ordem de resposta: JAVA_HOME rápido decide sem esperar um java lento, e o major pedido espera quem vem antes dele', async t => {
  const env = await home(t, 'env'), slow = await home(t, 'lento'), path17 = await home(t, 'path');
  const later = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));
  const read = binary => binary === javaBinary(env) ? Promise.resolve({ major: 17, home: env }) : binary === javaBinary(slow) ? new Promise(() => {}) : later(30, { major: 17, home: path17 });
  const base = { env: { JAVA_HOME: env }, read, onPath: async () => javaBinary(path17), installed: async major => major === 21 ? slow : null };
  for (let round = 0; round < 3; round++) {
    assert.equal((await resolveJava(base))?.home, env, 'o JAVA_HOME decide, o 21 pendurado não segura');
    assert.equal((await resolveJava({ ...base, prefer: 17 }))?.home, env);
  }
  // sem JAVA_HOME, o 17 do PATH só vale depois que quem vem antes respondeu; o instalado pendurado vem depois e não precisa ser esperado
  const noEnv = { ...base, env: {} };
  const started = Date.now();
  assert.equal((await resolveJava({ ...noEnv, prefer: 17 }))?.home, path17);
  assert.ok(Date.now() - started < 3000);
});
