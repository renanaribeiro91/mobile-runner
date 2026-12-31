import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { allowHttp, trustRoots } from '../../../../../src/contexts/source/infrastructure/live-sync/android-network.mjs';

const MAIN = 'android/app/src/main/', MANIFEST = `${MAIN}AndroidManifest.xml`, OURS = `${MAIN}res/xml/mobile_runner_network.xml`;
const named = '<manifest xmlns:android="a"><application android:networkSecurityConfig="@xml/rede" android:label="x"/></manifest>';

async function project(t, files) {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-rede-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) { await mkdir(path.dirname(path.join(work, name)), { recursive: true }); await writeFile(path.join(work, name), text); }
  return { work, text: name => readFile(path.join(work, name), 'utf8') };
}

test('projeto sem configuração de rede: a cópia ganha uma, que vale também no app não depurável, e o http que o manifesto permitia continua', async t => {
  const { work, text } = await project(t, { [MANIFEST]: '<manifest xmlns:android="a"><application android:usesCleartextTraffic="true" android:label="x"/></manifest>' });
  assert.equal(await trustRoots(work, 'PEM\n'), true);
  await trustRoots(work, 'PEM\n');
  assert.equal(await text(`${MAIN}res/raw/mobile_runner_roots.pem`), 'PEM\n');
  assert.match(await text(OURS), /<base-config cleartextTrafficPermitted="true"><trust-anchors><certificates src="system" \/><certificates src="@raw\/mobile_runner_roots" overridePins="true" \/><\/trust-anchors><\/base-config>\n<\/network-security-config>/);
  const manifest = await text(MANIFEST);
  assert.equal(manifest.match(/android:networkSecurityConfig="/g).length, 1);
  assert.match(manifest, /xmlns:tools=.*tools:replace="android:networkSecurityConfig"/);
});

test('sem http permitido no manifesto, a cópia não passa a permitir; e o replace que o projeto já tem é mantido', async t => {
  const { work, text } = await project(t, { [MANIFEST]: '<manifest xmlns:tools="t"><application tools:replace="android:label" android:label="x"></application></manifest>' });
  await trustRoots(work, 'PEM\n');
  assert.doesNotMatch(await text(OURS), /cleartext/);
  assert.match(await text(MANIFEST), /tools:replace="android:label,android:networkSecurityConfig"/);
  await allowHttp(work);
  assert.match(await text(OURS), /<base-config cleartextTrafficPermitted="true"><trust-anchors>/);
});

test('configuração de rede do projeto, de cada marca: ganha a confiança e o http sem perder nada do que tinha', async t => {
  const { work, text } = await project(t, { [MANIFEST]: named,
    [`${MAIN}res/xml/rede.xml`]: '<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/></trust-anchors></base-config><domain-config><domain>a.test</domain><trust-anchors><certificates src="@raw/minha"/></trust-anchors></domain-config></network-security-config>',
    'android/app/src/marca/res/xml/rede.xml': '<network-security-config><debug-overrides><trust-anchors><certificates src="user"/></trust-anchors></debug-overrides></network-security-config>',
    'android/app/src/outra/res/xml-v28/rede.xml': '<network-security-config />' });
  await trustRoots(work, 'PEM\n');
  await allowHttp(work);
  const [main, brand, other] = await Promise.all([text(`${MAIN}res/xml/rede.xml`), text('android/app/src/marca/res/xml/rede.xml'), text('android/app/src/outra/res/xml-v28/rede.xml')]);
  assert.match(main, /<base-config cleartextTrafficPermitted="true"><trust-anchors><certificates src="@raw\/mobile_runner_roots" overridePins="true" \/><certificates src="system"\/>/);
  assert.match(main, /<\/domain><trust-anchors><certificates src="@raw\/mobile_runner_roots" overridePins="true" \/><certificates src="@raw\/minha"\/>/);
  assert.match(brand, /<debug-overrides><trust-anchors><certificates src="@raw\/mobile_runner_roots" overridePins="true" \/><certificates src="user"\/>/);
  for (const each of [main, brand, other]) { assert.match(each, /<base-config [^>]*><trust-anchors>.*@raw\/mobile_runner_roots.*<\/base-config>/); assert.equal(each.match(/<base-config/g).length, 1); assert.match(each, /cleartextTrafficPermitted="true"/); assert.match(each, /<\/network-security-config>\s*$/); }
  assert.equal(await text(MANIFEST), named.replace('<application', '<application android:usesCleartextTraffic="true"'));
});

test('arquivo que é um atalho para fora da cópia não é escrito, e projeto sem app Android fica como está', async t => {
  const outside = await project(t, { 'rede.xml': '<network-security-config />' }), { work } = await project(t, { [MANIFEST]: named });
  await mkdir(path.join(work, MAIN, 'res/xml'), { recursive: true });
  await symlink(path.join(outside.work, 'rede.xml'), path.join(work, MAIN, 'res/xml/rede.xml'));
  await trustRoots(work, 'PEM\n');
  assert.equal(await outside.text('rede.xml'), '<network-security-config />');
  assert.equal(await trustRoots((await project(t, { 'package.json': '{}' })).work, 'PEM\n'), false);
});
